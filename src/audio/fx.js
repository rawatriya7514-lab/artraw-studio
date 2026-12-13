/**
 * Modular per-track FX chain built entirely from native Web Audio nodes.
 *
 *   input → EQ (low shelf → mid bell → high shelf) → compressor
 *         ├─ dry ───────────────────────────────┐
 *         ├─ reverb send → convolver ───────────┤
 *         └─ stereo delay (cross-feedback) ─────┤
 *                                               mix → pan → fader → audible → out
 *
 * Every node is created once; parameters are updated in place so the chain is
 * click-free while the transport runs. The same builder is used by the offline
 * export renderer, which keeps live playback and bounce identical.
 */

import { mulberry32 } from '../lib/peaks';
import { clamp } from '../lib/format';

export const faderToGain = (value) => {
  const safe = clamp(Number(value) || 0, 0, 100);
  if (safe <= 0) return 0;
  return Math.pow(safe / 76, 2);
};

export const panToStereo = (pan) => clamp((Number(pan) || 0) / 50, -1, 1);

/** Generates a stereo impulse response with early reflections and a soft tail. */
export function createImpulseResponse(context, decay = 2.4) {
  const seconds = clamp(Number(decay) || 2.4, 0.25, 6);
  const sampleRate = context.sampleRate;
  const length = Math.max(1, Math.floor(seconds * sampleRate));
  const buffer = context.createBuffer(2, length, sampleRate);
  const random = mulberry32(Math.round(seconds * 1000) + 7717);
  const preDelay = Math.floor(0.018 * sampleRate);

  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      if (i < preDelay) {
        data[i] = 0;
        continue;
      }
      const t = (i - preDelay) / (length - preDelay);
      const envelope = Math.pow(1 - t, 2.1);
      const noise = random() * 2 - 1;
      data[i] = noise * envelope * 0.62;
    }
    // A handful of early reflections make the space read as a room, not a hiss.
    [0.011, 0.023, 0.037, 0.053].forEach((time, index) => {
      const position = Math.floor((preDelay + time * sampleRate * (1 + channel * 0.07)) % length);
      if (position > 0 && position < length) {
        data[position] += (index % 2 === 0 ? 1 : -1) * (0.5 - index * 0.08);
      }
    });
  }

  return buffer;
}

function makeRamp(param, value, context, time = 0.02) {
  if (!param) return;
  const now = context.currentTime;
  try {
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, time);
  } catch {
    param.value = value;
  }
}

/**
 * Builds one complete track chain.
 * @returns {object} chain handle with setFx/setMix/level/dispose helpers
 */
export function createTrackChain(context, { fx, volume = 76, pan = 0, muted = false } = {}) {
  const input = context.createGain();
  input.gain.value = 1;

  const eqLow = context.createBiquadFilter();
  eqLow.type = 'lowshelf';
  eqLow.frequency.value = 140;

  const eqMid = context.createBiquadFilter();
  eqMid.type = 'peaking';
  eqMid.frequency.value = 1150;
  eqMid.Q.value = 1.05;

  const eqHigh = context.createBiquadFilter();
  eqHigh.type = 'highshelf';
  eqHigh.frequency.value = 6800;

  const compressor = context.createDynamicsCompressor();
  compressor.knee.value = 8;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.18;

  const dry = context.createGain();
  dry.gain.value = 1;

  const mix = context.createGain();
  mix.gain.value = 1;

  // Reverb send/return
  const reverbSend = context.createGain();
  reverbSend.gain.value = 0;
  const convolver = context.createConvolver();
  convolver.normalize = true;
  const reverbReturn = context.createGain();
  reverbReturn.gain.value = 1;

  // Stereo cross-feedback delay
  const delaySend = context.createGain();
  delaySend.gain.value = 0;
  const delayL = context.createDelay(2);
  const delayR = context.createDelay(2);
  const feedbackL = context.createGain();
  const feedbackR = context.createGain();
  feedbackL.gain.value = 0.28;
  feedbackR.gain.value = 0.28;
  const delayWet = context.createGain();
  delayWet.gain.value = 0;
  const delayPanL = context.createStereoPanner();
  const delayPanR = context.createStereoPanner();
  delayPanL.pan.value = -0.8;
  delayPanR.pan.value = 0.8;

  const panner = context.createStereoPanner();
  const fader = context.createGain();
  const audible = context.createGain();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.55;

  input.connect(eqLow);
  eqLow.connect(eqMid);
  eqMid.connect(eqHigh);
  eqHigh.connect(compressor);
  compressor.connect(dry);
  dry.connect(mix);

  compressor.connect(reverbSend);
  reverbSend.connect(convolver);
  convolver.connect(reverbReturn);
  reverbReturn.connect(mix);

  compressor.connect(delaySend);
  delaySend.connect(delayL);
  delaySend.connect(delayR);
  delayL.connect(delayPanL);
  delayR.connect(delayPanR);
  delayPanL.connect(delayWet);
  delayPanR.connect(delayWet);
  delayWet.connect(mix);
  delayL.connect(feedbackL);
  feedbackL.connect(delayR);
  delayR.connect(feedbackR);
  feedbackR.connect(delayL);

  mix.connect(panner);
  panner.connect(fader);
  fader.connect(audible);
  audible.connect(analyser);

  const chain = {
    input,
    output: audible,
    analyser,
    nodes: {
      eqLow,
      eqMid,
      eqHigh,
      compressor,
      reverbSend,
      convolver,
      delayL,
      delayR,
      feedbackL,
      feedbackR,
      delayWet,
      panner,
      fader,
      audible,
    },
    impulseDecay: null,
    fxState: null,
    sample: new Float32Array(analyser.fftSize),
  };

  const setMix = ({ volume: nextVolume = volume, pan: nextPan = pan, muted: nextMuted = muted } = {}) => {
    volume = nextVolume;
    pan = nextPan;
    muted = nextMuted;
    makeRamp(fader.gain, faderToGain(volume), context, 0.03);
    makeRamp(panner.pan, panToStereo(pan), context, 0.03);
    makeRamp(audible.gain, muted ? 0 : 1, context, 0.02);
  };

  const setFx = (nextFx = {}, { forceImpulse = false } = {}) => {
    const eq = nextFx.eq || {};
    const reverb = nextFx.reverb || {};
    const delay = nextFx.delay || {};
    const comp = nextFx.compressor || {};

    makeRamp(eqLow.gain, eq.on === false ? 0 : clamp(eq.low || 0, -12, 12), context);
    makeRamp(eqMid.gain, eq.on === false ? 0 : clamp(eq.mid || 0, -12, 12), context);
    makeRamp(eqHigh.gain, eq.on === false ? 0 : clamp(eq.high || 0, -12, 12), context);

    if (comp.on === false) {
      makeRamp(compressor.threshold, 0, context);
      makeRamp(compressor.ratio, 1, context);
    } else {
      makeRamp(compressor.threshold, clamp(comp.threshold ?? -20, -60, 0), context);
      makeRamp(compressor.ratio, clamp(comp.ratio ?? 3, 1, 20), context);
    }

    const decay = clamp(reverb.decay ?? 2.4, 0.25, 6);
    if (forceImpulse || chain.impulseDecay === null || Math.abs(chain.impulseDecay - decay) > 0.02) {
      chain.impulseDecay = decay;
      convolver.buffer = createImpulseResponse(context, decay);
    }
    const reverbMix = reverb.on ? clamp((reverb.mix ?? 18) / 100, 0, 0.75) : 0;
    makeRamp(reverbSend.gain, reverbMix, context, 0.05);

    const delayTime = clamp((delay.time ?? 280) / 1000, 0.02, 1.8);
    makeRamp(delayL.delayTime, delayTime, context, 0.04);
    makeRamp(delayR.delayTime, clamp(delayTime * 1.18 + 0.012, 0.02, 1.9), context, 0.04);
    const feedback = delay.on ? clamp((delay.feedback ?? 28) / 100, 0, 0.82) : 0;
    makeRamp(feedbackL.gain, feedback, context, 0.04);
    makeRamp(feedbackR.gain, feedback, context, 0.04);
    makeRamp(delayWet.gain, delay.on ? clamp((delay.mix ?? 30) / 100, 0, 0.6) : 0, context, 0.05);

    chain.fxState = JSON.parse(JSON.stringify(nextFx));
  };

  const getLevel = () => {
    analyser.getFloatTimeDomainData(chain.sample);
    let sum = 0;
    for (let i = 0; i < chain.sample.length; i += 1) sum += chain.sample[i] * chain.sample[i];
    const rms = Math.sqrt(sum / chain.sample.length);
    return clamp(Math.pow(rms * 2.6, 0.55), 0, 1);
  };

  const dispose = () => {
    Object.values(chain.nodes).forEach((node) => {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    });
    input.disconnect();
    try {
      analyser.disconnect();
    } catch {
      /* noop */
    }
  };

  chain.setMix = setMix;
  chain.setFx = setFx;
  chain.getLevel = getLevel;
  chain.dispose = dispose;

  setMix({ volume, pan, muted });
  setFx(fx || {}, { forceImpulse: true });

  return chain;
}

export const AUTO_MIX_FX = {
  eq: { on: true, low: -1.5, mid: 2, high: 1.5 },
  compressor: { on: true, threshold: -22, ratio: 3.5 },
  reverb: { on: true, mix: 16, decay: 2.7 },
};

/** Maps a master fader value to the master gain stage. */
export function masterToGain(value) {
  const safe = clamp(Number(value) || 0, 0, 100);
  if (safe <= 0) return 0;
  return Math.pow(safe / 82, 1.6);
}
