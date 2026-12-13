/**
 * Tiny built-in synthesizer for the Channel Rack, drum pads and Piano Roll.
 *
 * Everything is generated with the Web Audio API — no samples to ship, so
 * the standalone APK stays offline-first. One shared AudioContext is lazily
 * created on the first user gesture (browser autoplay rules).
 */

let ctx = null;
let master = null;
let noiseBuffer = null;

function ensureContext() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.9;
    // Gentle limiter so stacked steps don't clip harshly.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 8;
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function getNoise() {
  if (noiseBuffer) return noiseBuffer;
  const length = ctx.sampleRate;
  noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return noiseBuffer;
}

function noiseSource() {
  const source = ctx.createBufferSource();
  source.buffer = getNoise();
  source.loop = true;
  return source;
}

function env(gain, start, peak, decay) {
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
}

const midiToFreq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export function playKick(at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
  env(gain, t, 0.95, 0.26);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + 0.3);
  // Click transient
  const click = noiseSource();
  const clickGain = ctx.createGain();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1200;
  env(clickGain, t, 0.22, 0.03);
  click.connect(hp).connect(clickGain).connect(master);
  click.start(t);
  click.stop(t + 0.05);
}

export function playSnare(at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const noise = noiseSource();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.8;
  const gain = ctx.createGain();
  env(gain, t, 0.55, 0.16);
  noise.connect(bp).connect(gain).connect(master);
  noise.start(t);
  noise.stop(t + 0.2);
  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.value = 185;
  const bodyGain = ctx.createGain();
  env(bodyGain, t, 0.35, 0.09);
  body.connect(bodyGain).connect(master);
  body.start(t);
  body.stop(t + 0.12);
}

export function playClap(at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const noise = noiseSource();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1400;
  bp.Q.value = 1.6;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  [0, 0.012, 0.024].forEach((offset) => {
    gain.gain.exponentialRampToValueAtTime(0.5, t + offset + 0.002);
  });
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  noise.connect(bp).connect(gain).connect(master);
  noise.start(t);
  noise.stop(t + 0.32);
}

export function playHat(open = false, at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const noise = noiseSource();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7500;
  const gain = ctx.createGain();
  env(gain, t, open ? 0.3 : 0.22, open ? 0.4 : 0.055);
  noise.connect(hp).connect(gain).connect(master);
  noise.start(t);
  noise.stop(t + (open ? 0.45 : 0.08));
}

export function playCrash(at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const noise = noiseSource();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4500;
  const gain = ctx.createGain();
  env(gain, t, 0.32, 1.4);
  noise.connect(hp).connect(gain).connect(master);
  noise.start(t);
  noise.stop(t + 1.5);
}

export function playTom(midiNote = 45, at = 0) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(midiToFreq(midiNote) * 1.4, t);
  osc.frequency.exponentialRampToValueAtTime(midiToFreq(midiNote), t + 0.08);
  const gain = ctx.createGain();
  env(gain, t, 0.5, 0.3);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + 0.35);
}

export function playBass(midiNote = 36, at = 0, duration = 0.22) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = midiToFreq(midiNote);
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = midiToFreq(midiNote);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(700, t);
  lp.frequency.exponentialRampToValueAtTime(180, t + duration);
  const gain = ctx.createGain();
  env(gain, t, 0.5, duration);
  osc.connect(lp);
  sub.connect(lp);
  lp.connect(gain).connect(master);
  osc.start(t);
  sub.start(t);
  osc.stop(t + duration + 0.03);
  sub.stop(t + duration + 0.03);
}

/** Poly synth voice used by keys/pluck/piano-roll previews. */
export function playNote(midiNote = 60, { wave = 'triangle', duration = 0.5, volume = 0.3, at = 0 } = {}) {
  if (!ensureContext()) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.value = midiToFreq(midiNote);
  const osc2 = ctx.createOscillator();
  osc2.type = wave;
  osc2.frequency.value = midiToFreq(midiNote) * 1.003;
  const gain = ctx.createGain();
  env(gain, t, volume, duration);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = wave === 'sawtooth' ? 3200 : 5200;
  osc.connect(lp);
  osc2.connect(lp);
  lp.connect(gain).connect(master);
  osc.start(t);
  osc2.start(t);
  osc.stop(t + duration + 0.03);
  osc2.stop(t + duration + 0.03);
}

export function playChord(midiNotes = [60, 64, 67], options = {}) {
  midiNotes.forEach((note) => playNote(note, options));
}

/** One-shot per channel id — used by the step sequencer scheduler. */
export function playChannelStep(channelId, stepIndex = 0) {
  switch (channelId) {
    case 'kick':
      playKick();
      break;
    case 'snare':
      playSnare();
      break;
    case 'clap':
      playClap();
      break;
    case 'hat':
      playHat(false);
      break;
    case 'ohat':
      playHat(true);
      break;
    case 'crash':
      playCrash();
      break;
    case 'bass':
      playBass(stepIndex % 4 === 0 ? 36 : 36 + [0, 0, 3, 5][stepIndex % 4]);
      break;
    case 'keys':
      playChord([60, 64, 67]);
      break;
    case 'pluck':
      playNote([72, 74, 76, 79][stepIndex % 4], { wave: 'sawtooth', duration: 0.18, volume: 0.14 });
      break;
    default:
      playNote(60);
  }
}

export function playClick(accent = false) {
  if (!ensureContext()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = accent ? 1560 : 1040;
  const gain = ctx.createGain();
  env(gain, t, accent ? 0.22 : 0.15, 0.045);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + 0.06);
}

/** Drum pad voices (MPC-style 4×4 grid). */
export const PAD_SOUNDS = {
  kick: () => playKick(),
  snare: () => playSnare(),
  clap: () => playClap(),
  hat: () => playHat(false),
  ohat: () => playHat(true),
  crash: () => playCrash(),
  tom1: () => playTom(50),
  tom2: () => playTom(45),
  rim: () => playNote(1800, { wave: 'square', duration: 0.05, volume: 0.12 }),
  perc: () => playNote(880, { wave: 'sine', duration: 0.12, volume: 0.2 }),
  bass: () => playBass(36, 0, 0.35),
  sub: () => playBass(31, 0, 0.5),
  keys: () => playChord([60, 64, 67]),
  pluck: () => playNote(76, { wave: 'sawtooth', duration: 0.25, volume: 0.16 }),
  lead: () => playNote(72, { wave: 'square', duration: 0.35, volume: 0.14 }),
  fx: () => playNote(1200, { wave: 'sawtooth', duration: 0.4, volume: 0.1 }),
};

export function playPad(padId) {
  const fn = PAD_SOUNDS[padId];
  if (fn) fn();
}
