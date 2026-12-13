/**
 * Artraw Studio Audio Engine
 * --------------------
 * A low-latency Web Audio graph driven by a beat-based transport clock.
 *
 * Live playback uses AudioBufferSourceNode. When the project tempo differs from
 * a clip's source tempo and pitch-lock is on, Tone.GrainPlayer performs the
 * time-stretch instead (pitch stays put). The offline exporter mirrors the same
 * routing and uses a granular stretcher so the bounce matches what you hear.
 *
 * The engine is store-agnostic: pass it tracks/clips/transport from anywhere.
 * `src/audio/bridge.js` wires it to the Zustand session and window API.
 */

import { AUTO_MIX_FX, createTrackChain, masterToGain } from './fx';
import { timeStretchBuffer } from './stretch';
import { encodeWav, wavBlob } from './wav';
import { clamp } from '../lib/format';

const LOOKAHEAD_SECONDS = 0.32;
const TICK_MS = 40;
const FADE_IN = 0.008;
const FADE_OUT = 0.014;

let tonePromise = null;

async function loadTone(context) {
  if (tonePromise) return tonePromise;
  tonePromise = import('tone')
    .then((Tone) => {
      const wrapped = new Tone.Context(context);
      Tone.setContext(wrapped);
      return Tone;
    })
    .catch((error) => {
      console.warn('[Artraw] Tone.js unavailable, using native sources:', error);
      return null;
    });
  return tonePromise;
}

const audibleIds = (tracks, soloedOnly = true) => {
  const soloed = tracks.filter((track) => track.solo);
  if (soloedOnly && soloed.length > 0) {
    return new Set(soloed.filter((track) => !track.muted).map((track) => track.id));
  }
  return new Set(tracks.filter((track) => !track.muted).map((track) => track.id));
};

export class ArtrawAudioEngine {
  constructor() {
    this.ctx = null;
    this.tone = null;
    this.ready = null;
    this.masterGain = null;
    this.limiter = null;
    this.masterAnalyser = null;
    this.masterSample = null;
    this.chains = new Map();
    this.buffers = new Map();
    this.clips = [];
    this.tracks = [];
    this.bpm = 118;
    this.loop = { enabled: true, start: 0, end: 16 };
    this.pitchLock = true;
    this.playing = false;
    this.position = 0;
    this.anchorBeat = 0;
    this.anchorTime = 0;
    this.cursorBeat = 0;
    this.cursorNeedsActive = true;
    this.timer = null;
    this.sources = new Set();
    this.sessionEnd = 0;
    this.onEnded = null;
    this.onStateChange = null;
  }

  async init() {
    if (this.ready) return this.ready;
    if (typeof window === 'undefined') return null;

    this.ready = (async () => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = masterToGain(82);

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.4;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.12;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 512;
      this.masterAnalyser.smoothingTimeConstant = 0.6;
      this.masterSample = new Float32Array(this.masterAnalyser.fftSize);

      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);

      this.tone = await loadTone(this.ctx);
      this.emit();
      return this.ctx;
    })();

    return this.ready;
  }

  async resume() {
    await this.init();
    if (!this.ctx) return false;
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* browser may still hold the context */
      }
    }
    if (this.tone) {
      try {
        await this.tone.start();
      } catch {
        /* already started */
      }
    }
    this.emit();
    return this.ctx.state === 'running';
  }

  emit() {
    if (this.onStateChange) this.onStateChange(this.snapshot());
  }

  snapshot() {
    return {
      ready: Boolean(this.ctx),
      contextState: this.ctx?.state || 'uninitialized',
      sampleRate: this.ctx?.sampleRate || 0,
      baseLatency: this.ctx?.baseLatency || 0,
      outputLatency: this.ctx?.outputLatency || 0,
      bpm: this.bpm,
      playing: this.playing,
      pitchLock: this.pitchLock,
      buffers: this.buffers.size,
      chains: this.chains.size,
      clipsWithAudio: this.clips.filter((clip) => clip.bufferId && this.buffers.has(clip.bufferId)).length,
    };
  }

  /** Associates a decoded AudioBuffer with clips that reference its id. */
  registerBuffer(bufferId, buffer, meta = {}) {
    if (!bufferId || !buffer) return;
    this.buffers.set(bufferId, {
      buffer,
      sourceBpm: clamp(Number(meta.sourceBpm) || this.bpm, 30, 300),
      loop: Boolean(meta.loop),
    });
    this.emit();
  }

  unregisterBuffer(bufferId) {
    this.buffers.delete(bufferId);
  }

  /** Replaces the arrangement. Only changes while playing trigger a reschedule. */
  setClips(clips = []) {
    if (clips === this.clips) return;
    this.clips = clips;
    this.sessionEnd = clips.reduce((max, clip) => Math.max(max, clip.start + clip.length), 0);
    if (this.playing) this.restartAt(this.getPosition());
  }

  /** Adds/removes chains and pushes mixer + FX values into them. */
  setTracks(tracks = []) {
    if (!this.ctx) return;
    const audible = audibleIds(tracks);
    const seen = new Set();

    tracks.forEach((track) => {
      seen.add(track.id);
      let chain = this.chains.get(track.id);
      if (!chain) {
        chain = createTrackChain(this.ctx, {
          fx: track.fx,
          volume: track.volume,
          pan: track.pan,
          muted: !audible.has(track.id),
        });
        chain.output.connect(this.masterGain);
        this.chains.set(track.id, chain);
      } else {
        chain.setMix({
          volume: track.volume,
          pan: track.pan,
          muted: !audible.has(track.id),
        });
        chain.setFx(track.fx);
      }
    });

    [...this.chains.keys()].forEach((id) => {
      if (seen.has(id)) return;
      const chain = this.chains.get(id);
      chain.dispose();
      this.chains.delete(id);
    });

    this.tracks = tracks;
  }

  setMaster(value) {
    if (!this.masterGain || !this.ctx) return;
    const safe = clamp(Number(value) || 0, 0, 100);
    if (this.masterValue === safe) return;
    this.masterValue = safe;
    const gain = masterToGain(safe);
    this.masterGain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
  }

  setPitchLock(enabled) {
    const next = Boolean(enabled);
    if (next === this.pitchLock) return;
    this.pitchLock = next;
    if (this.playing) this.restartAt(this.getPosition());
    this.emit();
  }

  setBpm(bpm) {
    const next = clamp(Number(bpm) || 118, 40, 240);
    if (next === this.bpm) return;
    const current = this.playing ? this.getPosition() : this.position;
    this.bpm = next;
    if (this.playing) this.restartAt(current);
    this.emit();
  }

  setLoop({ enabled, start, end }) {
    const nextStart = Math.max(0, Number(start) || 0);
    const nextEnd = Math.max(nextStart + 0.25, Number(end) || 0);
    const nextEnabled = enabled !== false;
    if (
      nextEnabled === this.loop.enabled &&
      Math.abs(nextStart - this.loop.start) < 0.0001 &&
      Math.abs(nextEnd - this.loop.end) < 0.0001
    ) {
      return;
    }
    this.loop = { enabled: nextEnabled, start: nextStart, end: nextEnd };
    if (this.playing) this.restartAt(this.getPosition());
  }

  async play(beat = this.position) {
    const ok = await this.resume();
    if (!ok) return false;
    const startBeat = Math.max(0, Number(beat) || 0);
    this.playing = true;
    this.restartAt(startBeat);
    this.emit();
    return true;
  }

  pause() {
    if (!this.playing) {
      this.stopSources();
      return;
    }
    this.position = this.getPosition();
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    this.stopSources();
    this.emit();
  }

  stop() {
    this.pause();
    this.position = 0;
    this.emit();
  }

  seek(beat) {
    const target = Math.max(0, Number(beat) || 0);
    if (this.playing) {
      this.restartAt(target);
    } else {
      this.position = target;
    }
  }

  restartAt(beat) {
    if (!this.ctx) return;
    const target = Math.max(0, beat);
    clearInterval(this.timer);
    this.stopSources();
    this.position = target;
    this.anchorBeat = target;
    this.anchorTime = this.ctx.currentTime + 0.06;
    this.cursorBeat = target;
    this.cursorNeedsActive = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  timeAt(beat) {
    return this.anchorTime + ((beat - this.anchorBeat) * 60) / this.bpm;
  }

  getPosition() {
    if (!this.ctx || !this.playing) return this.position;
    const elapsed = Math.max(0, this.ctx.currentTime - this.anchorTime);
    let pos = this.anchorBeat + (elapsed * this.bpm) / 60;
    const { enabled, start, end } = this.loop;
    if (enabled && end > start) {
      if (pos >= end) {
        pos = start + ((pos - start) % (end - start));
      }
    }
    return Math.max(0, pos);
  }

  tick() {
    if (!this.playing || !this.ctx) return;
    const position = this.getPosition();
    this.position = position;

    if (!this.loop.enabled && this.sessionEnd > 0 && position >= this.sessionEnd) {
      this.finish();
      return;
    }

    const horizon = position + (LOOKAHEAD_SECONDS * this.bpm) / 60;
    let guard = 0;

    while (this.cursorBeat < horizon - 0.0001 && guard < 64) {
      guard += 1;
      const loopEnd = this.loop.enabled ? this.loop.end : Infinity;
      let windowEnd = horizon;
      let wraps = false;

      if (this.cursorBeat < loopEnd && windowEnd >= loopEnd) {
        windowEnd = loopEnd;
        wraps = true;
      }

      this.scheduleWindow(this.cursorBeat, windowEnd, this.cursorNeedsActive);
      this.cursorNeedsActive = false;

      if (wraps) {
        const wrapTime = this.timeAt(loopEnd);
        this.anchorBeat = this.loop.start;
        this.anchorTime = wrapTime;
        this.cursorBeat = this.loop.start;
        this.cursorNeedsActive = true;
      } else {
        this.cursorBeat = windowEnd;
      }
    }
  }

  scheduleWindow(fromBeat, toBeat, includeActive) {
    if (toBeat <= fromBeat) return;
    const now = this.ctx.currentTime;

    this.clips.forEach((clip) => {
      const meta = clip.bufferId ? this.buffers.get(clip.bufferId) : null;
      if (!meta || !clip.length) return;

      const clipEnd = clip.start + clip.length;
      let onset = null;
      let extra = 0;

      if (includeActive && clip.start < fromBeat - 0.0001 && clipEnd > fromBeat + 0.0001) {
        onset = fromBeat;
        extra = fromBeat - clip.start;
      } else if (clip.start >= fromBeat - 0.0001 && clip.start < toBeat - 0.0001) {
        onset = clip.start;
      }

      if (onset === null) return;

      let beats = clip.length - extra;
      if (this.loop.enabled) {
        beats = Math.min(beats, this.loop.end - onset);
      }
      if (beats <= 0.01) return;

      const when = this.timeAt(onset);
      if (when < now - 0.2) return;
      this.startSource(clip, meta, Math.max(when, now), extra, beats);
    });
  }

  startSource(clip, meta, when, extraBeats, durationBeats) {
    const sourceBpm = meta.sourceBpm || this.bpm;
    const ratio = this.bpm / sourceBpm;
    const clipOffsetSeconds = (clip.offset + extraBeats) * (60 / sourceBpm);
    const sourceDuration = durationBeats * (60 / sourceBpm);
    const realDuration = durationBeats * (60 / this.bpm);
    const end = when + realDuration;
    const buffer = meta.buffer;
    if (!buffer) return;

    let offset = clipOffsetSeconds;
    if (meta.loop && buffer.duration > 0) {
      offset %= buffer.duration;
    } else if (offset >= buffer.duration - 0.001) {
      return;
    }

    const clipGain = this.ctx.createGain();
    const startTime = Math.max(when, this.ctx.currentTime + 0.005);
    clipGain.gain.setValueAtTime(0, startTime);
    clipGain.gain.linearRampToValueAtTime(1, startTime + FADE_IN);
    clipGain.gain.setValueAtTime(1, Math.max(startTime + FADE_IN, end - FADE_OUT));
    clipGain.gain.linearRampToValueAtTime(0, end);
    clipGain.connect(this.chains.get(clip.trackId)?.input || this.masterGain);

    const useGrain = this.pitchLock && Math.abs(ratio - 1) > 0.002 && this.tone;
    const entry = { gain: clipGain, node: null, grain: false };

    if (useGrain) {
      try {
        const grain = new this.tone.GrainPlayer({
          buffer: new this.tone.ToneAudioBuffer(buffer),
          loop: Boolean(meta.loop),
          grainSize: 0.12,
          overlap: 0.05,
        });
        grain.playbackRate = ratio;
        grain.connect(clipGain);
        grain.onstop = () => this.releaseSource(entry);
        grain.start(startTime, offset, realDuration);
        entry.node = grain;
        entry.grain = true;
        this.sources.add(entry);
        return;
      } catch (error) {
        console.warn('[Artraw] GrainPlayer failed, falling back to resampling:', error);
      }
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = ratio;
    source.loop = Boolean(meta.loop);
    source.connect(clipGain);
    source.onended = () => this.releaseSource(entry);

    if (meta.loop) {
      source.start(startTime, offset);
      source.stop(end + 0.01);
    } else {
      const available = Math.max(0, buffer.duration - offset);
      const playable = Math.min(sourceDuration, available);
      if (playable < 0.01) {
        this.releaseSource(entry);
        return;
      }
      source.start(startTime, offset, playable);
      source.stop(startTime + playable / ratio + 0.02);
    }

    entry.node = source;
    this.sources.add(entry);
  }

  releaseSource(entry) {
    if (!entry) return;
    this.sources.delete(entry);
    try {
      entry.node?.disconnect();
    } catch {
      /* already gone */
    }
    try {
      entry.gain?.disconnect();
    } catch {
      /* already gone */
    }
  }

  stopSources() {
    const now = this.ctx?.currentTime || 0;
    [...this.sources].forEach((entry) => {
      try {
        if (entry.grain) {
          entry.node.stop(now + 0.01);
          entry.node.dispose();
        } else {
          entry.node.stop(now + 0.01);
        }
      } catch {
        /* node already stopped */
      }
      setTimeout(() => this.releaseSource(entry), 120);
    });
    this.sources.clear();
  }

  finish() {
    this.playing = false;
    this.position = this.sessionEnd;
    clearInterval(this.timer);
    this.timer = null;
    this.stopSources();
    this.emit();
    if (this.onEnded) this.onEnded(this.sessionEnd);
  }

  setMasterFromTracksReady() {
    this.setMaster(82);
  }

  getLevels() {
    const levels = {};
    this.chains.forEach((chain, id) => {
      levels[id] = chain.getLevel();
    });
    let master = 0;
    if (this.masterAnalyser) {
      this.masterAnalyser.getFloatTimeDomainData(this.masterSample);
      let sum = 0;
      for (let i = 0; i < this.masterSample.length; i += 1) sum += this.masterSample[i] ** 2;
      const rms = Math.sqrt(sum / this.masterSample.length);
      master = clamp(Math.pow(rms * 2.6, 0.55), 0, 1);
    }
    return { master, tracks: levels };
  }

  applyAutoMix(trackId) {
    const chain = this.chains.get(trackId);
    if (!chain) return false;
    chain.setFx({ ...AUTO_MIX_FX, delay: { on: false, time: 280, feedback: 28 }, eq: { ...AUTO_MIX_FX.eq } });
    return true;
  }

  async exportMix(session, options = {}) {
    await this.init();
    const { tracks = [], clips = [], transport = {} } = session || {};
    const bpm = clamp(Number(transport.bpm) || 118, 40, 240);
    const endBeat = clips.reduce((max, clip) => Math.max(max, clip.start + clip.length), 0);
    if (!clips.length) {
      throw new Error('Nothing to bounce yet — import or record a clip first.');
    }

    const sampleRate = options.sampleRate || 48000;
    const bitDepth = options.bitDepth || 24;
    const maxReverb = tracks.reduce((max, track) => Math.max(max, track.fx?.reverb?.decay || 0), 0);
    const tail = options.tailSeconds ?? Math.min(6, Math.max(1.5, maxReverb));
    const seconds = (endBeat * 60) / bpm + tail;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const offline = new OfflineCtx(2, Math.ceil(seconds * sampleRate), sampleRate);

    const masterGain = offline.createGain();
    masterGain.gain.value = masterToGain(transport.master ?? 82);
    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    masterGain.connect(limiter);
    limiter.connect(offline.destination);

    const audible = audibleIds(tracks);
    const chains = new Map();
    tracks.forEach((track) => {
      const chain = createTrackChain(offline, {
        fx: track.fx,
        volume: track.volume,
        pan: track.pan,
        muted: !audible.has(track.id),
      });
      chain.output.connect(masterGain);
      chains.set(track.id, chain);
    });

    const stretchCache = new Map();
    let rendered = 0;

    clips.forEach((clip) => {
      const meta = clip.bufferId ? this.buffers.get(clip.bufferId) : null;
      const chain = chains.get(clip.trackId);
      if (!meta || !chain || !clip.length) return;

      const sourceBpm = meta.sourceBpm || bpm;
      const ratio = bpm / sourceBpm;
      let buffer = meta.buffer;
      let offset = (clip.offset * 60) / sourceBpm;
      let sourceDuration = (clip.length * 60) / sourceBpm;

      if (options.pitchLock !== false && Math.abs(ratio - 1) > 0.002) {
        const key = `${clip.bufferId}:${ratio.toFixed(4)}`;
        if (!stretchCache.has(key)) {
          stretchCache.set(key, timeStretchBuffer(offline, buffer, ratio));
        }
        buffer = stretchCache.get(key);
        offset /= ratio;
        sourceDuration /= ratio;
      }

      const when = (clip.start * 60) / bpm;
      if (when >= seconds) return;

      const gain = offline.createGain();
      const end = Math.min(seconds, when + (clip.length * 60) / bpm);
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(1, when + FADE_IN);
      gain.gain.setValueAtTime(1, Math.max(when + FADE_IN, end - FADE_OUT));
      gain.gain.linearRampToValueAtTime(0, end);
      gain.connect(chain.input);

      const source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);

      const stretched = options.pitchLock !== false && Math.abs(ratio - 1) > 0.002;
      let startOffset = offset;
      if (meta.loop) {
        source.loop = true;
        startOffset %= buffer.duration;
      }
      source.playbackRate.value = stretched ? 1 : ratio;

      if (buffer.duration - startOffset < 0.005 && !meta.loop) {
        gain.disconnect();
        return;
      }

      if (meta.loop) {
        source.start(when, startOffset);
        source.stop(end + 0.02);
      } else {
        const playable = Math.max(0.005, Math.min(sourceDuration, buffer.duration - startOffset));
        source.start(when, startOffset, playable);
      }
      rendered += 1;
    });

    if (options.onProgress) options.onProgress(0.15);
    const renderedBuffer = await offline.startRendering();
    if (options.onProgress) options.onProgress(0.92);

    let peak = 0;
    for (let channel = 0; channel < renderedBuffer.numberOfChannels; channel += 1) {
      const data = renderedBuffer.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) {
        const value = Math.abs(data[i]);
        if (value > peak) peak = value;
      }
    }

    const wav = encodeWav(renderedBuffer, { bitDepth });
    const blob = wavBlob(renderedBuffer, bitDepth);
    if (options.onProgress) options.onProgress(1);

    return {
      buffer: renderedBuffer,
      wav,
      blob,
      duration: seconds,
      sampleRate,
      bitDepth,
      channels: 2,
      clipsRendered: rendered,
      peak,
    };
  }
}

export const audioEngine = new ArtrawAudioEngine();
