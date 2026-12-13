/**
 * Connects the Zustand session to the audio engine and publishes a clean
 * programmatic API for the UI, tests, and future AI agents.
 *
 *   window.artraw.loadTrack(...)
 *   window.artraw.setTrackEffect(...)
 *   window.artraw.applyAutoMix(...)
 *   window.artraw.exportMix(...)
 */

import { audioEngine } from './engine';
import { AUTO_MIX_FX } from './fx';
import { audioBufferToPeaks, downloadBlob } from './wav';
import { useDawStore } from '../store/useDawStore';
import { startMicRecording, stopMicRecording } from './session';

let booted = false;

async function sourceToBuffer(source) {
  await audioEngine.init();
  const ctx = audioEngine.ctx;
  if (source instanceof AudioBuffer) return source;
  if (typeof source === 'string') {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Could not fetch ${source}`);
    return ctx.decodeAudioData(await response.arrayBuffer());
  }
  if (source instanceof ArrayBuffer) {
    return ctx.decodeAudioData(source.slice(0));
  }
  if (source && typeof source.arrayBuffer === 'function') {
    return ctx.decodeAudioData(await source.arrayBuffer());
  }
  throw new Error('loadTrack expects an AudioBuffer, File, ArrayBuffer, or URL.');
}

async function loadTrack(trackId, source, options = {}) {
  const buffer = await sourceToBuffer(source);
  const state = useDawStore.getState();
  const peaks = options.peaks || audioBufferToPeaks(buffer);
  const bpm = state.transport.bpm;

  let targetTrackId = trackId;
  if (!targetTrackId) {
    targetTrackId = state.addTrack('audio', options.name || 'Loaded audio');
  }

  const imported = state.importAudioClip({
    name: options.name || 'Loaded audio',
    peaks,
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    buffer,
    sourceBpm: options.sourceBpm || bpm,
    startBeat: options.startBeat,
    trackId: targetTrackId,
  });
  return { ...imported, buffer, peaks };
}

function setTrackEffect(trackId, effectKey, params = {}) {
  if (!trackId || !effectKey) return false;
  useDawStore.getState().updateFx(trackId, effectKey, params);
  return true;
}

function applyAutoMix(trackId) {
  const state = useDawStore.getState();
  const target =
    state.tracks.find((track) => track.id === trackId) ||
    state.tracks.find((track) => track.id === state.selectedTrackId) ||
    state.tracks.find((track) => /vox|vocal|harm/i.test(track.name)) ||
    state.tracks[0];
  if (!target) return null;

  const fx = {
    ...target.fx,
    ...AUTO_MIX_FX,
    eq: { ...target.fx.eq, ...AUTO_MIX_FX.eq, on: true },
    compressor: { ...target.fx.compressor, ...AUTO_MIX_FX.compressor, on: true },
    reverb: { ...target.fx.reverb, ...AUTO_MIX_FX.reverb, on: true },
    delay: { ...target.fx.delay, on: false },
  };
  state.updateTrack(target.id, { fx, volume: Math.max(target.volume, 82), pan: 0 });
  audioEngine.applyAutoMix(target.id);
  return target.id;
}

async function exportMix(options = {}) {
  const state = useDawStore.getState();
  const result = await audioEngine.exportMix(state, options);
  if (options.download) {
    const filename = options.filename || `artraw-mix-${state.transport.bpm}bpm.wav`;
    downloadBlob(result.blob, filename);
  }
  return result;
}

export function initAudioBridge() {
  if (booted || typeof window === 'undefined') return () => {};
  booted = true;

  let lastTracks = null;
  let lastClips = null;

  const sync = (state) => {
    audioEngine.setBpm(state.transport.bpm);
    audioEngine.setLoop({
      enabled: state.transport.loop,
      start: state.transport.loopStart,
      end: state.transport.loopEnd,
    });
    audioEngine.setMaster(state.transport.master);
    audioEngine.setMasterMono(state.transport.masterMono);
    audioEngine.setMasterDim(state.transport.masterDim);
    audioEngine.setLimiterOn(state.transport.limiterOn);
    audioEngine.setPitchLock(state.pitchLock);

    if (state.tracks !== lastTracks) {
      lastTracks = state.tracks;
      audioEngine.setTracks(state.tracks);
    }
    if (state.clips !== lastClips) {
      lastClips = state.clips;
      audioEngine.setClips(state.clips);
    }
  };

  const unsubscribe = useDawStore.subscribe(sync);

  audioEngine
    .init()
    .then(() => {
      sync(useDawStore.getState());
      const info = audioEngine.snapshot();
      useDawStore.getState().setEngineStatus(
        `Audio engine ready · ${Math.round(info.sampleRate / 1000)} kHz · ${Math.round(
          info.baseLatency * 1000,
        )} ms buffer`,
        'ok',
      );
    })
    .catch((error) => {
      useDawStore.getState().setEngineStatus(`Audio engine unavailable: ${error.message}`, 'error');
    });

  const api = {
    engine: audioEngine,
    store: useDawStore,
    loadTrack,
    setTrackEffect,
    applyAutoMix,
    exportMix,
    play: (beat) => audioEngine.play(beat),
    pause: () => audioEngine.pause(),
    stop: () => audioEngine.stop(),
    seek: (beat) => {
      useDawStore.getState().seek(beat);
    },
    setMaster: (value) => useDawStore.getState().setMaster(value),
    setMasterMono: (value) => useDawStore.getState().setMasterMono(value),
    setMasterDim: (value) => useDawStore.getState().setMasterDim(value),
    setLimiterOn: (value) => useDawStore.getState().setLimiterOn(value),
    setBpm: (value) => useDawStore.getState().setBpm(value),
    setPitchLock: (value) => useDawStore.getState().setPitchLock(value),
    startRecording: startMicRecording,
    stopRecording: stopMicRecording,
    getLevels: () => audioEngine.getLevels(),
    snapshot: () => audioEngine.snapshot(),
  };

  window.artraw = api;
  window.cadence = api; // deprecated alias (pre-rename), kept for existing scripts/tests
  window.audioEngine = audioEngine;

  return () => {
    unsubscribe();
    booted = false;
  };
}
