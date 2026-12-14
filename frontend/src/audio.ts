/**
 * Tone.js playback engine for the AI DAW client.
 *
 * Mirrors the server ProjectState: per-channel synth + FX strip
 * (filter → fader → pan, with reverb/delay sends), a 16th-note scheduler
 * that fires drum steps and piano-roll notes, and a step callback the UI
 * uses to animate the grid / playhead while MCP tools execute.
 */
import * as Tone from 'tone';
import type { Channel, ProjectState } from './types';
import { totalBars } from './types';
import { encodeWav } from './lib/wav';

interface Strip {
  input: Tone.Gain;
  filter: Tone.Filter;
  volGain: Tone.Gain;
  panner: Tone.Panner;
  reverbSend: Tone.Gain;
  delaySend: Tone.Gain;
  synth: any;
  kit?: { kick: Tone.MembraneSynth; snare: Tone.NoiseSynth; hat: Tone.MetalSynth; clap: Tone.NoiseSynth };
}

const faderToGain = (v: number) => Math.min(1.6, Math.pow(Math.max(0, v) / 76, 2));

export class DawEngine {
  onStep: ((sixteenth: number, beat: number) => void) | null = null;

  private state: ProjectState | null = null;
  private strips = new Map<string, Strip>();
  private signature = '';
  private audioUnlocked = false;
  private scheduled = false;
  private masterIn: Tone.Gain | null = null;
  private reverb: Tone.Reverb | null = null;
  private delay: Tone.FeedbackDelay | null = null;
  private lastAction = '';
  private anySolo = false;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;

  /** Must be called from a user gesture (browser autoplay rules). */
  async unlock() {
    await Tone.start();
    this.audioUnlocked = true;
    this.ensureMaster();
    this.ensureSchedule();
    if (this.state) this.setProject(this.state, true);
  }

  get unlocked() {
    return this.audioUnlocked;
  }

  setProject(state: ProjectState, forceStripCheck = false) {
    this.state = state;
    this.anySolo = state.channels.some((c) => c.mixer.solo);
    if (!this.audioUnlocked) return;
    this.ensureMaster();
    Tone.getTransport().bpm.rampTo(state.bpm, 0.1);

    const nextSignature = state.channels.map((c) => `${c.id}:${c.instrument}:${c.name}`).join('|');
    if (forceStripCheck || nextSignature !== this.signature) {
      this.signature = nextSignature;
      this.rebuildStrips(state);
    } else {
      for (const channel of state.channels) this.applyMixer(channel);
    }
    this.applyTransport();
  }

  private ensureMaster() {
    if (this.masterIn) return;
    const limiter = new Tone.Limiter(-1).toDestination();
    this.masterIn = new Tone.Gain(0.9).connect(limiter);
    this.reverb = new Tone.Reverb({ decay: 2.8, wet: 1 }).connect(this.masterIn);
    this.delay = new Tone.FeedbackDelay('8n.', 0.35);
    (this.delay as any).wet.value = 1;
    this.delay.connect(this.masterIn);
  }

  private ensureSchedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    Tone.getTransport().scheduleRepeat((time) => this.onSixteenth(time), '16n');
  }

  private applyTransport() {
    if (!this.state || !this.audioUnlocked) return;
    const transport = Tone.getTransport();
    transport.bpm.value = this.state.bpm;
    const action = this.state.transport.action;
    if (action === 'playing') {
      if (transport.state !== 'started') transport.start();
    } else if (action === 'paused') {
      if (transport.state === 'started') transport.pause();
    } else {
      if (transport.state !== 'stopped') transport.stop();
      this.onStep?.(-1, 0);
    }
    this.lastAction = action;
  }

  /** Local transport control (UI buttons) — server state follows via WS. */
  localTransport(action: 'playing' | 'paused' | 'stopped') {
    const transport = Tone.getTransport();
    if (action === 'playing') transport.start();
    else if (action === 'paused') transport.pause();
    else {
      transport.stop();
      this.onStep?.(-1, 0);
    }
    this.lastAction = action;
  }

  // ——— Strips & synths ———

  private rebuildStrips(state: ProjectState) {
    for (const strip of this.strips.values()) {
      try { strip.synth?.dispose?.(); } catch { /* noop */ }
      try { strip.kit?.kick.dispose(); strip.kit?.snare.dispose(); strip.kit?.hat.dispose(); strip.kit?.clap.dispose(); } catch { /* noop */ }
      try { strip.input.dispose(); strip.filter.dispose(); strip.volGain.dispose(); strip.panner.dispose(); strip.reverbSend.dispose(); strip.delaySend.dispose(); } catch { /* noop */ }
    }
    this.strips.clear();
    for (const channel of state.channels) {
      this.strips.set(channel.id, this.buildStrip(channel));
      this.applyMixer(channel);
    }
  }

  private buildStrip(channel: Channel): Strip {
    const input = new Tone.Gain(1);
    const filter = new Tone.Filter(channel.mixer.filterCutoff, 'lowpass');
    const volGain = new Tone.Gain(faderToGain(channel.mixer.volume));
    const panner = new Tone.Panner(channel.mixer.pan / 50);
    const reverbSend = new Tone.Gain((channel.mixer.reverbWet / 100) * 0.9);
    const delaySend = new Tone.Gain((channel.mixer.delayWet / 100) * 0.8);

    input.chain(filter, volGain, panner);
    panner.connect(this.masterIn!);
    volGain.connect(reverbSend);
    reverbSend.connect(this.reverb!);
    volGain.connect(delaySend);
    delaySend.connect(this.delay!);

    let synth: any = null;
    let kit: Strip['kit'];
    const lower = channel.name.toLowerCase();
    switch (channel.instrument) {
      case 'Drum': {
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.045, octaves: 7,
          envelope: { attack: 0.001, decay: 0.42, sustain: 0.01, release: 0.4 },
        }).connect(input);
        const snareFilter = new Tone.Filter(1800, 'bandpass');
        const snare = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
        }).connect(snareFilter);
        snareFilter.connect(input);
        const hat = new Tone.MetalSynth({
          envelope: { attack: 0.001, decay: 0.055, release: 0.02 },
          harmonicity: 5.1, modulationIndex: 32, resonance: 5200, octaves: 1.2,
        });
        hat.volume.value = -16;
        hat.connect(input);
        const clapFilter = new Tone.Filter(1200, 'bandpass');
        const clap = new Tone.NoiseSynth({
          noise: { type: 'pink' },
          envelope: { attack: 0.003, decay: 0.28, sustain: 0 },
        }).connect(clapFilter);
        clapFilter.connect(input);
        kit = { kick, snare, hat, clap };
        synth = kick;
        void lower;
        break;
      }
      case '808':
        synth = new Tone.MembraneSynth({
          pitchDecay: 0.02, octaves: 10,
          envelope: { attack: 0.001, decay: 0.85, sustain: 0.4, release: 1.1 },
        }).connect(input);
        break;
      case 'Pad':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.4, decay: 0.5, sustain: 0.6, release: 1.4 },
        }).connect(input);
        synth.volume.value = -13;
        break;
      case 'Pluck':
        // FMSynth pluck — bright FM bite with a short decay (built-in Tone synth, zero APIs).
        synth = new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 3.01,
          modulationIndex: 32,
          oscillator: { type: 'sine' },
          envelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.12 },
          modulation: { type: 'square' },
          modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.12 },
        }).connect(input);
        synth.volume.value = -12;
        break;
      case 'Lead':
        // FMSynth lead — detuned FM saw with sustain for melodies/counterlines.
        synth = new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 1.5,
          modulationIndex: 10,
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.35, release: 0.25 },
          modulation: { type: 'triangle' },
          modulationEnvelope: { attack: 0.01, decay: 0.25, sustain: 0.3, release: 0.3 },
        }).connect(input);
        synth.volume.value = -13;
        break;
      case 'Keys':
      default:
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle8' },
          envelope: { attack: 0.005, decay: 0.35, sustain: 0.25, release: 0.5 },
        }).connect(input);
        synth.volume.value = -11;
        break;
    }
    if (synth && 'maxPolyphony' in synth) synth.maxPolyphony = 64;
    return { input, filter, volGain, panner, reverbSend, delaySend, synth, kit };
  }

  private applyMixer(channel: Channel) {
    const strip = this.strips.get(channel.id);
    if (!strip) return;
    const t = Tone.now();
    const silenced = Boolean(channel.mixer.muted) || (this.anySolo && !channel.mixer.solo);
    strip.volGain.gain.setTargetAtTime(silenced ? 0 : faderToGain(channel.mixer.volume), t, 0.03);
    strip.panner.pan.setTargetAtTime(channel.mixer.pan / 50, t, 0.03);
    strip.filter.frequency.setTargetAtTime(Math.max(40, channel.mixer.filterCutoff), t, 0.03);
    strip.reverbSend.gain.setTargetAtTime((channel.mixer.reverbWet / 100) * 0.9, t, 0.03);
    strip.delaySend.gain.setTargetAtTime((channel.mixer.delayWet / 100) * 0.8, t, 0.03);
  }

  /**
   * WAV bounce: captures the live master bus for `bars` bars via a
   * MediaStreamDestination + MediaRecorder, then decodes and re-encodes as a
   * downloadable 16-bit PCM WAV (in-browser, no server, no paid APIs).
   * Transport state is restored afterwards.
   */
  async bounceWav(bars: number): Promise<Blob> {
    if (!this.state) throw new Error('No project loaded yet.');
    if (!this.audioUnlocked) await this.unlock();
    this.ensureMaster();
    if (!this.masterIn) throw new Error('Audio engine not ready — press ▶ first.');
    const rawCtx = Tone.getContext().rawContext as AudioContext;
    if (!this.mediaDest) {
      this.mediaDest = rawCtx.createMediaStreamDestination();
      (this.masterIn as any).connect(this.mediaDest);
    }
    const recorder = new MediaRecorder(this.mediaDest.stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

    const state = this.state;
    const bpb = state.beatsPerBar || 4;
    const secondsPerBeat = 60 / state.bpm;
    const recordSeconds = Math.max(2, bars * bpb * secondsPerBeat) + 1.2; // + tail for release/reverb
    const previousAction = state.transport.action;

    const done = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = async () => {
        try {
          const recorded = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const buffer = await rawCtx.decodeAudioData(await recorded.arrayBuffer());
          resolve(encodeWav(buffer));
        } catch (error) {
          reject(error);
        }
      };
      recorder.onerror = () => reject(new Error('MediaRecorder failed while bouncing WAV.'));
    });

    recorder.start(250);
    const transport = Tone.getTransport();
    if (transport.state !== 'started') transport.start();
    await new Promise((r) => setTimeout(r, recordSeconds * 1000));
    if (recorder.state !== 'inactive') recorder.stop();
    const blob = await done;
    // Restore transport to the server's declared state.
    if (previousAction === 'playing') {
      if (transport.state !== 'started') transport.start();
    } else if (previousAction === 'paused') {
      if (transport.state === 'started') transport.pause();
    } else if (transport.state !== 'stopped') {
      transport.stop();
      this.onStep?.(-1, 0);
    }
    return blob;
  }

  // ——— Scheduling ———

  private onSixteenth(time: number) {
    const state = this.state;
    if (!state) return;
    const transport = Tone.getTransport();
    const beatFloat = transport.getTicksAtTime(time) / transport.PPQ;
    const bpb = state.beatsPerBar || 4;
    const loopStartBeat = state.transport.loop.enabled ? state.transport.loop.startBar * bpb : 0;
    const loopEndBeat = state.transport.loop.enabled
      ? state.transport.loop.endBar * bpb
      : Math.max(bpb, totalBars(state) * bpb);
    const loopBeats = Math.max(bpb, loopEndBeat - loopStartBeat);
    let rel = (beatFloat - loopStartBeat) % loopBeats;
    if (rel < 0) rel += loopBeats;
    const effBeat = loopStartBeat + rel;
    const effSixteenth = Math.floor(effBeat * 4 + 1e-6);
    const localSixteenth = effSixteenth - loopStartBeat * 4;
    const loopSixteenths = Math.round(loopBeats * 4);
    const secondsPerBeat = 60 / state.bpm;

    for (const channel of state.channels) {
      const strip = this.strips.get(channel.id);
      if (!strip) continue;
      // Step grid (drums + 808).
      if (channel.instrument === 'Drum' || channel.instrument === '808') {
        const stepIndex = ((localSixteenth % channel.pattern.length) + channel.pattern.length) % channel.pattern.length;
        const velocity = channel.pattern.steps[stepIndex] ?? 0;
        if (velocity > 0) {
          const noteAtBeat = channel.notes.find((n) => Math.floor(n.startBeat * 4) === ((localSixteenth % loopSixteenths) + loopSixteenths) % loopSixteenths);
          this.triggerStep(channel, velocity / 127, time, noteAtBeat?.pitch);
        }
      }
      // Piano-roll notes.
      if (channel.instrument !== 'Drum') {
        for (const note of channel.notes) {
          const noteSixteenth = Math.floor(note.startBeat * 4);
          if (noteSixteenth !== localSixteenth % loopSixteenths) continue;
          try {
            strip.synth.triggerAttackRelease(
              Tone.Frequency(note.pitch, 'midi').toNote(),
              Math.max(0.05, note.durationBeats * secondsPerBeat * 0.95),
              time,
              Math.max(0.05, note.velocity / 127),
            );
          } catch { /* polyphony guard */ }
        }
      }
    }

    Tone.Draw.schedule(() => this.onStep?.(effSixteenth, effBeat), time);
  }

  private triggerStep(channel: Channel, velocity: number, time: number, midiPitch?: number) {
    const strip = this.strips.get(channel.id);
    if (!strip) return;
    try {
      if (channel.instrument === '808') {
        const note = midiPitch !== undefined ? Tone.Frequency(midiPitch, 'midi').toNote() : 'C1';
        strip.synth.triggerAttackRelease(note, '8n', time, Math.max(0.1, velocity));
        return;
      }
      if (!strip.kit) return;
      const name = channel.name.toLowerCase();
      if (name.includes('snare')) strip.kit.snare.triggerAttackRelease('16n', time, Math.max(0.1, velocity));
      else if (name.includes('hat')) strip.kit.hat.triggerAttackRelease('G6', '32n', time, Math.max(0.05, velocity * 0.55));
      else if (name.includes('clap')) strip.kit.clap.triggerAttackRelease('16n', time, Math.max(0.1, velocity));
      else if (name.includes('tom')) strip.kit.kick.triggerAttackRelease('G2', '8n', time, velocity);
      else strip.kit.kick.triggerAttackRelease('C1', '8n', time, Math.max(0.1, velocity));
    } catch { /* ignore trigger spam */ }
  }
}
