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

/** WaveShaper curves for the distortion-family plugins (1024-point, click-free). */
const CURVE_POINTS = 1024;
function shapedCurve(fn) {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i += 1) {
    const x = (i / (CURVE_POINTS - 1)) * 2 - 1;
    curve[i] = clamp(fn(x), -1, 1);
  }
  return curve;
}
/** Hard-ish tanh drive: k grows with the Drive knob. */
const driveCurve = (drive) => {
  const k = 1 + (clamp(drive, 0, 100) / 100) * 14;
  const norm = Math.tanh(k);
  return shapedCurve((x) => Math.tanh(k * x) / norm);
};
/** Gentle tape-style soft saturation (algebraic soft clip). */
const saturationCurve = (drive) => {
  const a = 0.4 + (clamp(drive, 0, 100) / 100) * 3.2;
  return shapedCurve((x) => (x * (1 + a * 0.55)) / (1 + a * Math.abs(x)));
};
/** Memoryless expander gate: smoothstep gain below the threshold (dBFS). */
const gateCurve = (thresholdDb) => {
  const g = Math.pow(10, clamp(thresholdDb, -60, -6) / 20);
  return shapedCurve((x) => {
    const a = Math.abs(x);
    const t = clamp(a / g, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return x * (0.03 + 0.97 * smooth);
  });
};
/** Bit-depth quantizer for the lo-fi crusher. */
const crushCurve = (bits) => {
  const steps = Math.pow(2, clamp(Math.round(bits) || 8, 2, 12));
  return shapedCurve((x) => Math.round(x * steps) / steps);
};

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
export const dbToGain = (db) => Math.pow(10, clamp(Number(db) || 0, -24, 24) / 20);

export function createTrackChain(context, { fx, volume = 76, pan = 0, muted = false, preGainDb = 0, phaseInvert = false, width = 100 } = {}) {
  const input = context.createGain();
  input.gain.value = 1;

  // Input trim (pre-gain) + phase invert, before the EQ — like a real console input stage.
  const preGain = context.createGain();
  const phase = context.createGain();
  input.connect(preGain);
  preGain.connect(phase);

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

  // 5-band Studio EQ extras: presence bell + air shelf.
  const eqPresence = context.createBiquadFilter();
  eqPresence.type = 'peaking';
  eqPresence.frequency.value = 3400;
  eqPresence.Q.value = 0.9;
  const eqAir = context.createBiquadFilter();
  eqAir.type = 'highshelf';
  eqAir.frequency.value = 11500;

  // Noise gate (memoryless expander waveshaper; linear curve = bypass).
  const gateShaper = context.createWaveShaper();
  gateShaper.oversample = '2x';

  // Saturation + distortion: parallel dry/wet waveshaper blocks with tone LP on the wet path.
  const makeDriveBlock = (withTone) => {
    const dry = context.createGain();
    const pre = context.createGain();
    const shaper = context.createWaveShaper();
    shaper.oversample = '2x';
    const wet = context.createGain();
    let tone = null;
    if (withTone) {
      tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 5200;
      shaper.connect(tone);
      tone.connect(wet);
    } else {
      shaper.connect(wet);
    }
    pre.connect(shaper);
    const sum = context.createGain();
    return { dry, pre, shaper, wet, sum, tone };
  };
  const satBlock = makeDriveBlock(true);
  const distBlock = makeDriveBlock(true);

  // Multiband compressor: 3 filtered parallel comp branches summed (bypass gain when off).
  const mbIn = context.createGain();
  const mbSum = context.createGain();
  const mbBypass = context.createGain();
  mbIn.connect(mbBypass);
  mbBypass.connect(mbSum);
  const makeMbBranch = (filters) => {
    let node = mbIn;
    filters.forEach((filter) => { node.connect(filter); node = filter; });
    const comp = context.createDynamicsCompressor();
    comp.knee.value = 12;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    node.connect(comp);
    const wet = context.createGain();
    wet.gain.value = 0;
    comp.connect(wet);
    wet.connect(mbSum);
    return { comp, wet };
  };
  const mbLowpass = context.createBiquadFilter(); mbLowpass.type = 'lowpass'; mbLowpass.frequency.value = 200;
  const mbMidHighpass = context.createBiquadFilter(); mbMidHighpass.type = 'highpass'; mbMidHighpass.frequency.value = 200;
  const mbMidLowpass = context.createBiquadFilter(); mbMidLowpass.type = 'lowpass'; mbMidLowpass.frequency.value = 2000;
  const mbHighpass = context.createBiquadFilter(); mbHighpass.type = 'highpass'; mbHighpass.frequency.value = 2000;
  const mbBranchLow = makeMbBranch([mbLowpass]);
  const mbBranchMid = makeMbBranch([mbMidHighpass, mbMidLowpass]);
  const mbBranchHigh = makeMbBranch([mbHighpass]);

  const compressor = context.createDynamicsCompressor();
  compressor.knee.value = 8;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.18;

  // Brickwall limiter (off = transparent threshold/ratio).
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = 0;
  limiter.knee.value = 0;
  limiter.ratio.value = 1;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;

  // Post-limiter hub feeding dry, modulation block and the space sends.
  const compOut = context.createGain();

  // --- Modulation block (parallel voices summed into the mix bus) ---
  const modSum = context.createGain();
  const oscillators = [];
  const makeOsc = (type, freq) => {
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.start();
    oscillators.push(osc);
    return osc;
  };
  const lfoGain = (osc, gainValue) => {
    const gain = context.createGain();
    gain.gain.value = gainValue;
    osc.connect(gain);
    return gain;
  };

  // Chorus: two pitch-wobbling delay voices.
  const chorusDelayL = context.createDelay(0.1); chorusDelayL.delayTime.value = 0.018;
  const chorusDelayR = context.createDelay(0.1); chorusDelayR.delayTime.value = 0.022;
  const chorusOscL = makeOsc('sine', 1.2);
  const chorusOscR = makeOsc('sine', 1.2);
  const chorusDepthL = lfoGain(chorusOscL, 0.0027);
  const chorusDepthR = lfoGain(chorusOscR, -0.0027);
  chorusDepthL.connect(chorusDelayL.delayTime);
  chorusDepthR.connect(chorusDelayR.delayTime);
  const chorusWetL = context.createGain(); chorusWetL.gain.value = 0;
  const chorusWetR = context.createGain(); chorusWetR.gain.value = 0;
  chorusDelayL.connect(chorusWetL); chorusWetL.connect(modSum);
  chorusDelayR.connect(chorusWetR); chorusWetR.connect(modSum);

  // Flanger: very short modulated delay with feedback.
  const flangerDelay = context.createDelay(0.05); flangerDelay.delayTime.value = 0.003;
  const flangerOsc = makeOsc('sine', 0.35);
  const flangerDepth = lfoGain(flangerOsc, 0.0014);
  flangerDepth.connect(flangerDelay.delayTime);
  const flangerFb = context.createGain(); flangerFb.gain.value = 0;
  flangerDelay.connect(flangerFb); flangerFb.connect(flangerDelay);
  const flangerWet = context.createGain(); flangerWet.gain.value = 0;
  flangerDelay.connect(flangerWet); flangerWet.connect(modSum);

  // Phaser: 4 cascaded all-pass filters swept by one LFO.
  const phaserFilters = [380, 620, 980, 1500].map((freq) => {
    const filter = context.createBiquadFilter();
    filter.type = 'allpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.4;
    return filter;
  });
  for (let i = 1; i < phaserFilters.length; i += 1) phaserFilters[i - 1].connect(phaserFilters[i]);
  const phaserOsc = makeOsc('sine', 0.6);
  const phaserLfoGains = phaserFilters.map((filter, i) => {
    const gain = lfoGain(phaserOsc, [380, 620, 980, 1500][i] * 0.39);
    gain.connect(filter.frequency);
    return gain;
  });
  // Dry copy lives in the main compOut->dry path; phaserDry stays 0 so the
  // processor never doubles the signal when bypassed.
  const phaserDry = context.createGain(); phaserDry.gain.value = 0;
  const phaserWet = context.createGain(); phaserWet.gain.value = 0;
  const phaserSum = context.createGain();
  phaserDry.connect(phaserSum); phaserFilters[3].connect(phaserWet); phaserWet.connect(phaserSum);
  phaserSum.connect(modSum);

  // Pitch shifter: sawtooth-swept delay window (classic granular harmonizer).
  const pitchDelay = context.createDelay(0.3); pitchDelay.delayTime.value = 0.05;
  const pitchOsc = makeOsc('sawtooth', 20);
  const pitchDepth = lfoGain(pitchOsc, 0);
  pitchDepth.connect(pitchDelay.delayTime);
  const pitchWet = context.createGain(); pitchWet.gain.value = 0;
  pitchDelay.connect(pitchWet); pitchWet.connect(modSum);

  // Ring modulator: audio-rate AM with a carrier oscillator.
  const ringOsc = makeOsc('sine', 120);
  const ringDepth = lfoGain(ringOsc, 0);
  const ringAmp = context.createGain(); ringAmp.gain.value = 0;
  ringDepth.connect(ringAmp.gain);
  const ringWet = context.createGain(); ringWet.gain.value = 0;
  ringAmp.connect(ringWet); ringWet.connect(modSum);

  const dry = context.createGain();
  dry.gain.value = 1;

  const mix = context.createGain();
  mix.gain.value = 1;

  // Tremolo: LFO-driven gain on the summed mix bus.
  const tremGain = context.createGain();
  const tremOsc = makeOsc('sine', 5);
  const tremDepth = lfoGain(tremOsc, 0);
  tremDepth.connect(tremGain.gain);

  // Bit crusher: parallel dry / quantized wet.
  const crushDry = context.createGain();
  const crushShaper = context.createWaveShaper(); crushShaper.oversample = '1x';
  const crushWet = context.createGain(); crushWet.gain.value = 0;
  const crushSum = context.createGain();
  crushDry.connect(crushSum);
  crushShaper.connect(crushWet); crushWet.connect(crushSum);

  // Auto-wah: band-pass filter swept by an LFO, wet/dry summed.
  const wahFilter = context.createBiquadFilter();
  wahFilter.type = 'bandpass';
  wahFilter.frequency.value = 900;
  wahFilter.Q.value = 2.2;
  const wahOsc = makeOsc('sine', 1.2);
  const wahDepth = lfoGain(wahOsc, 0);
  wahDepth.connect(wahFilter.frequency);
  const wahDry = context.createGain();
  const wahWet = context.createGain(); wahWet.gain.value = 0;
  const wahSum = context.createGain();
  wahDry.connect(wahSum);
  wahFilter.connect(wahWet); wahWet.connect(wahSum);

  // Auto-pan: LFO on a stereo panner before the imager/width network.
  const autopan = context.createStereoPanner();
  const autopanOsc = makeOsc('sine', 1.5);
  const autopanDepth = lfoGain(autopanOsc, 0);
  autopanDepth.connect(autopan.pan);

  // Stereo imager plugin (mid/side width network, same law as the track Width knob).
  const imagerSplitter = context.createChannelSplitter(2);
  const imagerMerger = context.createChannelMerger(2);
  const imagerLL = context.createGain();
  const imagerLR = context.createGain();
  const imagerRL = context.createGain();
  const imagerRR = context.createGain();
  imagerSplitter.connect(imagerLL, 0);
  imagerSplitter.connect(imagerLR, 0);
  imagerSplitter.connect(imagerRL, 1);
  imagerSplitter.connect(imagerRR, 1);
  imagerLL.connect(imagerMerger, 0, 0);
  imagerLR.connect(imagerMerger, 0, 1);
  imagerRL.connect(imagerMerger, 0, 1);
  imagerRR.connect(imagerMerger, 0, 0);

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

  // Stereo width (mid/side): L'/R' blends of L/R, 100% = untouched stereo.
  const widthSplitter = context.createChannelSplitter(2);
  const widthMerger = context.createChannelMerger(2);
  const widthLL = context.createGain();
  const widthLR = context.createGain();
  const widthRL = context.createGain();
  const widthRR = context.createGain();

  const panner = context.createStereoPanner();
  const fader = context.createGain();
  const audible = context.createGain();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.55;

  // True-stereo metering taps (post-fader, post-pan).
  const meterSplitter = context.createChannelSplitter(2);
  const analyserL = context.createAnalyser();
  const analyserR = context.createAnalyser();
  analyserL.fftSize = 512;
  analyserR.fftSize = 512;
  analyserL.smoothingTimeConstant = 0.45;
  analyserR.smoothingTimeConstant = 0.45;

  phase.connect(gateShaper);
  gateShaper.connect(eqLow);
  eqLow.connect(eqMid);
  eqMid.connect(eqPresence);
  eqPresence.connect(eqHigh);
  eqHigh.connect(eqAir);

  // Saturation → distortion drive blocks → multiband → compressor → limiter hub.
  eqAir.connect(satBlock.dry); satBlock.dry.connect(satBlock.sum);
  eqAir.connect(satBlock.pre); satBlock.pre.connect(satBlock.shaper); // (tone+wet wired in block)
  satBlock.wet.connect(satBlock.sum);
  satBlock.sum.connect(distBlock.dry); distBlock.dry.connect(distBlock.sum);
  satBlock.sum.connect(distBlock.pre);
  distBlock.wet.connect(distBlock.sum);
  distBlock.sum.connect(mbIn);
  mbBypass.connect(mbSum);
  mbSum.connect(compressor);
  compressor.connect(limiter);
  limiter.connect(compOut);

  compOut.connect(dry);
  dry.connect(mix);

  // Modulation voices tap the post-limiter hub and sum into the mix bus.
  compOut.connect(chorusDelayL);
  compOut.connect(chorusDelayR);
  compOut.connect(flangerDelay);
  compOut.connect(phaserDry);
  compOut.connect(phaserFilters[0]);
  compOut.connect(pitchDelay);
  compOut.connect(ringAmp);
  modSum.connect(mix);

  compOut.connect(reverbSend);
  reverbSend.connect(convolver);
  convolver.connect(reverbReturn);
  reverbReturn.connect(mix);

  compOut.connect(delaySend);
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

  mix.connect(tremGain);
  tremGain.connect(crushDry);
  tremGain.connect(crushShaper);
  crushSum.connect(wahDry);
  crushSum.connect(wahFilter);
  wahSum.connect(autopan);
  autopan.connect(imagerSplitter);
  imagerMerger.connect(widthSplitter);
  widthSplitter.connect(widthLL, 0);
  widthSplitter.connect(widthLR, 0);
  widthSplitter.connect(widthRL, 1);
  widthSplitter.connect(widthRR, 1);
  widthLL.connect(widthMerger, 0, 0);
  widthLR.connect(widthMerger, 0, 1);
  widthRL.connect(widthMerger, 0, 1);
  widthRR.connect(widthMerger, 0, 0);
  widthMerger.connect(panner);
  panner.connect(fader);
  fader.connect(audible);
  audible.connect(analyser);
  audible.connect(meterSplitter);
  meterSplitter.connect(analyserL, 0);
  meterSplitter.connect(analyserR, 1);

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
      preGain,
      phase,
      widthLL,
      widthLR,
      widthRL,
      widthRR,
      gateShaper,
      eqPresence,
      eqAir,
      satBlockDry: satBlock.dry, satBlockPre: satBlock.pre, satBlockShaper: satBlock.shaper,
      satBlockWet: satBlock.wet, satBlockSum: satBlock.sum, satBlockTone: satBlock.tone,
      distBlockDry: distBlock.dry, distBlockPre: distBlock.pre, distBlockShaper: distBlock.shaper,
      distBlockWet: distBlock.wet, distBlockSum: distBlock.sum, distBlockTone: distBlock.tone,
      mbIn, mbSum, mbBypass,
      mbLowpass, mbMidHighpass, mbMidLowpass, mbHighpass,
      mbCompLow: mbBranchLow.comp, mbWetLow: mbBranchLow.wet,
      mbCompMid: mbBranchMid.comp, mbWetMid: mbBranchMid.wet,
      mbCompHigh: mbBranchHigh.comp, mbWetHigh: mbBranchHigh.wet,
      limiter,
      compOut,
      modSum,
      chorusDelayL, chorusDelayR, chorusWetL, chorusWetR, chorusDepthL, chorusDepthR,
      flangerDelay, flangerFb, flangerWet, flangerDepth,
      phaserDry, phaserWet, phaserSum,
      ...Object.fromEntries(phaserLfoGains.map((gain, i) => [`phaserLfo${i}`, gain])),
      pitchDelay, pitchDepth, pitchWet,
      ringAmp, ringDepth, ringWet,
      tremGain, tremDepth,
      crushDry, crushShaper, crushWet, crushSum,
      wahFilter, wahDepth, wahDry, wahWet, wahSum,
      autopan, autopanDepth,
      imagerSplitter, imagerMerger, imagerLL, imagerLR, imagerRL, imagerRR,
    },
    curveState: { gateThreshold: null, satDrive: null, distDrive: null, crushBits: null },
    impulseDecay: null,
    fxState: null,
    sample: new Float32Array(analyser.fftSize),
    sampleL: new Float32Array(analyserL.fftSize),
    sampleR: new Float32Array(analyserR.fftSize),
  };

  const setMix = ({
    volume: nextVolume = volume,
    pan: nextPan = pan,
    muted: nextMuted = muted,
    preGainDb: nextPreGainDb = preGainDb,
    phaseInvert: nextPhaseInvert = phaseInvert,
    width: nextWidth = width,
  } = {}) => {
    volume = nextVolume;
    pan = nextPan;
    muted = nextMuted;
    preGainDb = nextPreGainDb;
    phaseInvert = nextPhaseInvert;
    width = nextWidth;
    makeRamp(fader.gain, faderToGain(volume), context, 0.03);
    makeRamp(panner.pan, panToStereo(pan), context, 0.03);
    makeRamp(audible.gain, muted ? 0 : 1, context, 0.02);
    makeRamp(preGain.gain, dbToGain(preGainDb), context, 0.03);
    makeRamp(phase.gain, phaseInvert ? -1 : 1, context, 0.015);
    const w = clamp((Number(width) || 100) / 100, 0, 1.5);
    makeRamp(widthLL.gain, 0.5 * (1 + w), context, 0.03);
    makeRamp(widthRR.gain, 0.5 * (1 + w), context, 0.03);
    makeRamp(widthLR.gain, 0.5 * (1 - w), context, 0.03);
    makeRamp(widthRL.gain, 0.5 * (1 - w), context, 0.03);
  };

  /** Automation playback writes the fader directly (volume is a 0-100 fader value). */
  const setAutomationGain = (nextVolume) => {
    makeRamp(fader.gain, faderToGain(nextVolume), context, 0.05);
  };

  const setFx = (nextFx = {}, { forceImpulse = false } = {}) => {
    const eq = nextFx.eq || {};
    const reverb = nextFx.reverb || {};
    const delay = nextFx.delay || {};
    const comp = nextFx.compressor || {};
    const gate = nextFx.gate || {};
    const saturation = nextFx.saturation || {};
    const distortion = nextFx.distortion || {};
    const multiband = nextFx.multiband || {};
    const limiterFx = nextFx.limiter || {};
    const chorus = nextFx.chorus || {};
    const flanger = nextFx.flanger || {};
    const phaser = nextFx.phaser || {};
    const tremolo = nextFx.tremolo || {};
    const autopanFx = nextFx.autopan || {};
    const ringmod = nextFx.ringmod || {};
    const wah = nextFx.wah || {};
    const pitch = nextFx.pitch || {};
    const bitcrush = nextFx.bitcrush || {};
    const imager = nextFx.imager || {};
    const curves = chain.curveState;

    makeRamp(eqLow.gain, eq.on === false ? 0 : clamp(eq.low || 0, -12, 12), context);
    makeRamp(eqMid.gain, eq.on === false ? 0 : clamp(eq.mid || 0, -12, 12), context);
    makeRamp(eqPresence.gain, eq.on === false ? 0 : clamp(eq.presence || 0, -12, 12), context);
    makeRamp(eqHigh.gain, eq.on === false ? 0 : clamp(eq.high || 0, -12, 12), context);
    makeRamp(eqAir.gain, eq.on === false ? 0 : clamp(eq.air || 0, -12, 12), context);

    // Gate (expander shaper; null curve passes audio unchanged when off).
    if (!gate.on) {
      if (curves.gateThreshold !== null) { curves.gateThreshold = null; gateShaper.curve = null; }
    } else {
      const thr = clamp(gate.threshold ?? -42, -60, -6);
      if (curves.gateThreshold === null || Math.abs(curves.gateThreshold - thr) > 0.5) {
        curves.gateThreshold = thr;
        gateShaper.curve = gateCurve(thr);
      }
    }

    // Saturation / distortion drive blocks (parallel dry/wet).
    const applyDriveBlock = (block, fx, curveKind, stateKey) => {
      const on = Boolean(fx.on);
      const mix = on ? clamp((fx.mix ?? 50) / 100, 0, 1) : 0;
      makeRamp(block.dry.gain, 1 - mix * 0.5, context, 0.04);
      makeRamp(block.wet.gain, mix * 0.75, context, 0.04);
      if (block.tone) makeRamp(block.tone.frequency, clamp(fx.tone ?? 5200, 800, 16000), context, 0.04);
      if (on) {
        const drv = clamp(fx.drive ?? 30, 0, 100);
        if (curves[stateKey] === null || Math.abs(curves[stateKey] - drv) > 0.5) {
          curves[stateKey] = drv;
          block.shaper.curve = curveKind === 'sat' ? saturationCurve(drv) : driveCurve(drv);
        }
      }
    };
    applyDriveBlock(satBlock, saturation, 'sat', 'satDrive');
    applyDriveBlock(distBlock, distortion, 'dist', 'distDrive');

    // Multiband compressor branches.
    const mbOn = Boolean(multiband.on);
    makeRamp(mbBypass.gain, mbOn ? 0 : 1, context, 0.04);
    [mbBranchLow, mbBranchMid, mbBranchHigh].forEach((branch) => {
      makeRamp(branch.wet.gain, mbOn ? 1 : 0, context, 0.04);
      makeRamp(branch.comp.threshold, clamp(multiband.threshold ?? -20, -60, 0), context, 0.04);
      makeRamp(branch.comp.ratio, clamp(multiband.ratio ?? 3, 1, 20), context, 0.04);
    });

    if (comp.on === false) {
      makeRamp(compressor.threshold, 0, context);
      makeRamp(compressor.ratio, 1, context);
    } else {
      makeRamp(compressor.threshold, clamp(comp.threshold ?? -20, -60, 0), context);
      makeRamp(compressor.ratio, clamp(comp.ratio ?? 3, 1, 20), context);
    }

    // Limiter.
    if (limiterFx.on) {
      makeRamp(limiter.threshold, clamp(limiterFx.ceiling ?? -1, -12, 0), context, 0.03);
      makeRamp(limiter.ratio, 20, context, 0.03);
    } else {
      makeRamp(limiter.threshold, 0, context, 0.03);
      makeRamp(limiter.ratio, 1, context, 0.03);
    }

    // Chorus voices.
    if (chorus.on) {
      makeRamp(chorusOscL.frequency, clamp(chorus.rate ?? 1.2, 0.05, 8), context, 0.05);
      makeRamp(chorusOscR.frequency, clamp(chorus.rate ?? 1.2, 0.05, 8), context, 0.05);
      const depthAmt = clamp(chorus.depth ?? 45, 0, 100) / 100 * 0.006;
      makeRamp(chorusDepthL.gain, depthAmt, context, 0.04);
      makeRamp(chorusDepthR.gain, -depthAmt, context, 0.04);
      const wet = clamp((chorus.mix ?? 40) / 100, 0, 1) * 0.4;
      makeRamp(chorusWetL.gain, wet, context, 0.04);
      makeRamp(chorusWetR.gain, wet, context, 0.04);
    } else {
      makeRamp(chorusWetL.gain, 0, context, 0.04);
      makeRamp(chorusWetR.gain, 0, context, 0.04);
    }

    // Flanger.
    makeRamp(flangerOsc.frequency, clamp(flanger.rate ?? 0.35, 0.05, 4), context, 0.05);
    makeRamp(flangerDepth.gain, clamp(flanger.depth ?? 55, 0, 100) / 100 * 0.0025, context, 0.04);
    makeRamp(flangerFb.gain, flanger.on ? clamp((flanger.feedback ?? 35) / 100, 0, 0.85) : 0, context, 0.04);
    makeRamp(flangerWet.gain, flanger.on ? clamp((flanger.mix ?? 45) / 100, 0, 1) * 0.55 : 0, context, 0.04);

    // Phaser: Depth controls how far each all-pass stage sweeps around its center.
    if (phaser.on) {
      makeRamp(phaserOsc.frequency, clamp(phaser.rate ?? 0.6, 0.05, 4), context, 0.05);
      const depthScale = clamp(phaser.depth ?? 65, 0, 100) / 100;
      phaserFilters.forEach((filter, i) => {
        const base = [380, 620, 980, 1500][i];
        makeRamp(filter.frequency, base, context, 0.04);
        makeRamp(phaserLfoGains[i].gain, base * 0.6 * depthScale, context, 0.04);
      });
      const mix = clamp((phaser.mix ?? 50) / 100, 0, 1);
      makeRamp(phaserDry.gain, 0, context, 0.04);
      makeRamp(phaserWet.gain, mix, context, 0.04);
    } else {
      makeRamp(phaserDry.gain, 0, context, 0.04);
      makeRamp(phaserWet.gain, 0, context, 0.04);
    }

    // Pitch shifter window slope from semitones.
    if (pitch.on) {
      const ratio = Math.pow(2, clamp(pitch.semitones ?? 3, -12, 12) / 12);
      const slope = ratio === 1 ? 0 : 1 - 1 / ratio;
      makeRamp(pitchDepth.gain, clamp(-slope / (2 * 20), -0.04, 0.04), context, 0.05);
      makeRamp(pitchWet.gain, clamp((pitch.mix ?? 50) / 100, 0, 1) * 0.7, context, 0.04);
    } else {
      makeRamp(pitchWet.gain, 0, context, 0.04);
    }

    // Ring modulator carrier.
    makeRamp(ringOsc.frequency, clamp(ringmod.freq ?? 120, 5, 1200), context, 0.05);
    if (ringmod.on) {
      makeRamp(ringDepth.gain, 1, context, 0.04);
      makeRamp(ringAmp.gain, 0, context, 0.01);
      makeRamp(ringWet.gain, clamp((ringmod.mix ?? 45) / 100, 0, 1) * 0.8, context, 0.04);
    } else {
      makeRamp(ringWet.gain, 0, context, 0.04);
    }

    // Tremolo base + LFO depth.
    const tremDepthAmt = tremolo.on ? clamp((tremolo.depth ?? 45) / 100, 0, 1) * 0.5 : 0;
    makeRamp(tremOsc.frequency, clamp(tremolo.rate ?? 5, 0.1, 20), context, 0.05);
    makeRamp(tremGain.gain, 1 - tremDepthAmt, context, 0.04);
    makeRamp(tremDepth.gain, tremDepthAmt, context, 0.04);

    // Bit crusher.
    if (bitcrush.on) {
      const bits = clamp(Math.round(bitcrush.bits ?? 8), 2, 12);
      if (curves.crushBits === null || curves.crushBits !== bits) {
        curves.crushBits = bits;
        crushShaper.curve = crushCurve(bits);
      }
      const mix = clamp((bitcrush.mix ?? 70) / 100, 0, 1);
      makeRamp(crushDry.gain, 1 - mix, context, 0.04);
      makeRamp(crushWet.gain, mix, context, 0.04);
    } else {
      makeRamp(crushDry.gain, 1, context, 0.04);
      makeRamp(crushWet.gain, 0, context, 0.04);
    }

    // Auto-wah sweep.
    if (wah.on) {
      const base = clamp(wah.freq ?? 900, 150, 3500);
      makeRamp(wahFilter.frequency, base, context, 0.04);
      makeRamp(wahOsc.frequency, clamp(wah.rate ?? 1.2, 0.05, 8), context, 0.05);
      makeRamp(wahDepth.gain, base * clamp((wah.depth ?? 55) / 100, 0, 1), context, 0.04);
      const mix = clamp((wah.mix ?? 60) / 100, 0, 1);
      makeRamp(wahDry.gain, 1 - mix * 0.6, context, 0.04);
      makeRamp(wahWet.gain, mix * 0.9, context, 0.04);
    } else {
      makeRamp(wahDepth.gain, 0, context, 0.04);
      makeRamp(wahDry.gain, 1, context, 0.04);
      makeRamp(wahWet.gain, 0, context, 0.04);
    }

    // Auto-pan.
    const apDepthAmt = autopanFx.on ? clamp((autopanFx.depth ?? 60) / 100, 0, 1) : 0;
    makeRamp(autopanOsc.frequency, clamp(autopanFx.rate ?? 1.5, 0.05, 12), context, 0.05);
    makeRamp(autopanDepth.gain, apDepthAmt, context, 0.04);

    // Stereo imager plugin (off = unity width gains).
    const iw = imager.on ? clamp((imager.width ?? 100) / 100, 0, 1.5) : 1;
    makeRamp(imagerLL.gain, 0.5 * (1 + iw), context, 0.04);
    makeRamp(imagerRR.gain, 0.5 * (1 + iw), context, 0.04);
    makeRamp(imagerLR.gain, 0.5 * (1 - iw), context, 0.04);
    makeRamp(imagerRL.gain, 0.5 * (1 - iw), context, 0.04);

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

  const channelStats = (node, buffer) => {
    node.getFloatTimeDomainData(buffer);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const v = buffer[i];
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    return { rms: Math.sqrt(sum / buffer.length), peak };
  };

  /** True L/R RMS + peak metering for the console meters. */
  const getMeters = () => {
    const l = channelStats(analyserL, chain.sampleL);
    const r = channelStats(analyserR, chain.sampleR);
    const map = (rms) => clamp(Math.pow(rms * 2.6, 0.55), 0, 1);
    const peak = Math.max(l.peak, r.peak);
    return {
      level: getLevel(),
      left: map(l.rms),
      right: map(r.rms),
      peak,
      peakLeft: l.peak,
      peakRight: r.peak,
      clip: peak >= 0.99,
    };
  };

  const dispose = () => {
    oscillators.forEach((osc) => {
      try { osc.stop(); } catch { /* already stopped */ }
      try { osc.disconnect(); } catch { /* noop */ }
    });
    phaserFilters.forEach((filter) => { try { filter.disconnect(); } catch { /* noop */ } });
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
  chain.getMeters = getMeters;
  chain.setAutomationGain = setAutomationGain;
  chain.dispose = dispose;

  setMix({ volume, pan, muted, preGainDb, phaseInvert, width });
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
