import { spawn } from 'node:child_process';
import { unavailable } from './errors.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Krumhansl–Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const CAMELOT_MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Decodes a bounded mono window to Float32 PCM with ffmpeg. */
export function decodeAudioWindow(filePath, config, { duration = 0, seconds, offset = 0 } = {}) {
  const sampleRate = config.analysisSampleRate;
  const window = Math.max(1, Math.min(seconds || config.analysisSeconds, duration || seconds || 30));
  const args = ['-v', 'error', '-nostdin'];
  if (offset > 0) args.push('-ss', offset.toFixed(3));
  args.push(
    '-i',
    filePath,
    '-t',
    window.toFixed(3),
    '-map',
    '0:a:0',
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(sampleRate),
    '-f',
    'f32le',
    '-acodec',
    'pcm_f32le',
    'pipe:1',
  );

  return new Promise((resolve, reject) => {
    const child = spawn(config.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    const errors = [];
    let errorBytes = 0;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(unavailable('Audio analysis timed out. Try a shorter file.'));
    }, 60000);

    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => {
      if (errorBytes > 4000) return;
      errorBytes += chunk.length;
      errors.push(chunk);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        unavailable(
          error.code === 'ENOENT'
            ? 'ffmpeg is not installed on the server.'
            : `ffmpeg could not start: ${error.message}`,
        ),
      );
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0 && chunks.length === 0) {
        reject(
          unavailable('ffmpeg could not decode this audio file.', {
            reason: Buffer.concat(errors).toString().slice(0, 300),
          }),
        );
        return;
      }
      const bytes = Buffer.concat(chunks);
      const usable = bytes.length - (bytes.length % 4);
      if (usable === 0) {
        resolve({ samples: new Float32Array(0), sampleRate, offset, window });
        return;
      }
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + usable);
      resolve({ samples: new Float32Array(copy), sampleRate, offset, window });
    });
  });
}

function createFft(n) {
  const levels = Math.log2(n);
  if (!Number.isInteger(levels)) throw new Error('FFT size must be a power of two');
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }

  return (re, im) => {
    for (let i = 1, j = 0; i < n; i += 1) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k += 1) {
          const wr = cos[k * step];
          const wi = -sin[k * step];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  };
}

function localMean(values, radius) {
  const prefix = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i += 1) prefix[i + 1] = prefix[i] + values[i];
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const from = Math.max(0, i - radius);
    const to = Math.min(values.length, i + radius + 1);
    out[i] = (prefix[to] - prefix[from]) / (to - from);
  }
  return out;
}

function pearson(a, b) {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i += 1) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return num / Math.sqrt(da * db || 1);
}

function detectKey(chroma) {
  const total = chroma.reduce((sum, value) => sum + value, 0);
  if (total <= 1e-9) return null;
  const normalized = chroma.map((value) => value / total);

  const scores = [];
  for (const mode of ['major', 'minor']) {
    const profile = mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
    for (let tonic = 0; tonic < 12; tonic += 1) {
      const candidate = Array.from({ length: 12 }, (_, pc) => profile[(pc - tonic + 12) % 12]);
      scores.push({ tonic, mode, correlation: pearson(normalized, candidate) });
    }
  }

  scores.sort((a, b) => b.correlation - a.correlation);
  const best = scores[0];
  const second = scores[1];
  const mean = scores.reduce((sum, item) => sum + item.correlation, 0) / scores.length;
  const variance = scores.reduce((sum, item) => sum + (item.correlation - mean) ** 2, 0) / scores.length;
  const z = (best.correlation - mean) / Math.sqrt(variance || 1);
  const margin = best.correlation - second.correlation;
  const confidence = clamp(0.18 + z * 0.17 + margin * 1.8, 0, 0.99);

  const camelot =
    best.mode === 'major' ? CAMELOT_MAJOR[best.tonic] : CAMELOT_MINOR[best.tonic];

  return {
    key: `${NOTE_NAMES[best.tonic]} ${best.mode}`,
    tonic: NOTE_NAMES[best.tonic],
    mode: best.mode,
    camelot,
    confidence: Math.round(confidence * 100) / 100,
    correlation: Math.round(best.correlation * 1000) / 1000,
  };
}

function detectTempo(onset, frameRate, minBpm, maxBpm) {
  const frames = onset.length;
  const scores = [];
  let best = null;

  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.25) {
    const period = (60 * frameRate) / bpm;
    if (period < 3 || period > frames / 3) continue;
    const phaseCount = clamp(Math.round(period * 3), 8, 32);
    let localBest = null;

    for (let p = 0; p < phaseCount; p += 1) {
      const phase = (p / phaseCount) * period;
      let on = 0;
      let off = 0;
      let beats = 0;
      let strong = 0;
      for (let t = phase; t < frames - 2; t += period) {
        const index = Math.round(t);
        const value = Math.max(onset[index - 1] || 0, onset[index] || 0, onset[index + 1] || 0);
        on += value;
        if (value > 0.14) strong += 1;
        const offIndex = Math.round(t + period / 2);
        if (offIndex < frames) off += onset[offIndex] || 0;
        beats += 1;
      }
      if (beats < 4) continue;
      const meanOn = on / beats;
      const consistency = strong / beats;
      const score = (meanOn - 0.32 * (off / beats)) * (0.62 + 0.38 * consistency);
      if (!localBest || score > localBest.score) {
        localBest = { score, phase: phase / frameRate, beats, consistency };
      }
    }

    if (!localBest) continue;
    // Mild preference for musical tempos without forcing 120 on everything.
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.55) ** 2);
    localBest.score *= 0.86 + 0.14 * prior;
    localBest.bpm = bpm;
    scores.push(localBest);
    if (!best || localBest.score > best.score) best = localBest;
  }

  if (!best) return null;

  const snap = (value) =>
    Math.abs(value - Math.round(value)) < 0.35
      ? Math.round(value)
      : Math.round(value * 10) / 10;

  const bestNear = (target) => {
    let found = null;
    for (const item of scores) {
      if (Math.abs(item.bpm - target) > 0.8) continue;
      if (!found || item.score > found.score) found = item;
    }
    return found;
  };

  // Resolve the octave ambiguity. Every beat tracker faces this: a 174 BPM
  // breakbeat and an 87 BPM half-time grid can explain the same onsets.
  // Fold very slow detections up, keep fast genres fast, and expose the
  // runner-up so clients can offer a ×2 / ÷2 toggle.
  let chosen = best;
  const double = bestNear(best.bpm * 2);
  const half = bestNear(best.bpm / 2);
  if (best.bpm < 80 && double && double.score >= best.score * 0.7) {
    chosen = double;
  } else if (best.bpm < 100 && double && double.score >= best.score * 0.96) {
    chosen = double;
  } else if (best.bpm > 180 && half && half.score >= best.score * 0.9) {
    chosen = half;
  }

  const family = [chosen.bpm, chosen.bpm * 2, chosen.bpm / 2];
  const inFamily = (bpm) => family.some((member) => Math.abs(bpm - member) < 2.5);
  const sorted = [...scores].sort((a, b) => b.score - a.score);
  const familyScore = sorted.find((item) => inFamily(item.bpm))?.score || chosen.score;
  const outsider = sorted.find((item) => !inFamily(item.bpm)) || sorted[0];
  const dominance = familyScore > 0 ? (familyScore - (outsider?.score || 0)) / familyScore : 0;
  const agreement = familyScore > 0 ? chosen.score / familyScore : 0;
  const confidence = clamp(0.2 + dominance * 2.2 + agreement * 0.3, 0, 0.99);

  const alternatives = [];
  for (const [relation, target] of [
    ['double', chosen.bpm * 2],
    ['half', chosen.bpm / 2],
  ]) {
    const item = bestNear(target);
    if (!item || item.bpm < minBpm || item.bpm > maxBpm) continue;
    if (Math.abs(item.bpm - chosen.bpm) < 1) continue;
    if (item.score < chosen.score * 0.6) continue;
    const bpm = snap(item.bpm);
    if (alternatives.some((entry) => Math.abs(entry.bpm - bpm) < 1)) continue;
    alternatives.push({
      bpm,
      relation,
      confidence: Math.round(clamp(item.score / chosen.score, 0, 0.99) * 100) / 100,
    });
  }

  return {
    bpm: snap(chosen.bpm),
    confidence: Math.round(confidence * 100) / 100,
    phase: chosen.phase,
    consistency: Math.round(chosen.consistency * 100) / 100,
    alternatives: alternatives.slice(0, 2),
  };
}

function buildPeaks(samples, buckets = 800) {
  const peaks = [];
  const size = Math.max(1, Math.ceil(samples.length / buckets));
  let maximum = 0;
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = bucket * size;
    if (start >= samples.length) break;
    const end = Math.min(samples.length, start + size);
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
    }
    peaks.push(peak);
    if (peak > maximum) maximum = peak;
  }
  return maximum > 0 ? peaks.map((value) => Math.round((value / maximum) * 1000) / 1000) : peaks;
}

/**
 * BPM + key + peaks from PCM. Pure JS so the backend stays lightweight and
 * installs cleanly on free tiers without numpy/librosa.
 */
export function analyzeSamples(samples, sampleRate, { minBpm = 60, maxBpm = 200, beatOffset = 0 } = {}) {
  const frameSize = 2048;
  const hop = 512;
  if (samples.length < frameSize * 3) {
    return { bpm: null, key: null, peaks: buildPeaks(samples), reason: 'Audio is too short to analyse.' };
  }

  const fft = createFft(frameSize);
  const window = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frameSize - 1));
  }

  const frames = 1 + Math.floor((samples.length - frameSize) / hop);
  const bins = frameSize / 2;
  const re = new Float32Array(frameSize);
  const im = new Float32Array(frameSize);
  const magnitudes = new Float32Array(bins);
  const previous = new Float32Array(bins);
  const flux = new Float32Array(frames);
  const chroma = new Float64Array(12);
  let peak = 0;
  let silentFrames = 0;

  for (let frame = 0; frame < frames; frame += 1) {
    const start = frame * hop;
    let energy = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const value = samples[start + i];
      const abs = Math.abs(value);
      if (abs > peak) peak = abs;
      energy += value * value;
      re[i] = value * window[i];
      im[i] = 0;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.0005) silentFrames += 1;

    fft(re, im);

    let frameFlux = 0;
    for (let k = 1; k < bins; k += 1) {
      const magnitude = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      magnitudes[k] = magnitude;
      const compressed = Math.log1p(magnitude * 12);
      const diff = compressed - previous[k];
      if (diff > 0) frameFlux += diff;
      previous[k] = compressed;
    }
    flux[frame] = frameFlux;

    if (rms > 0.002) {
      for (let k = 2; k < bins; k += 1) {
        const frequency = (k * sampleRate) / frameSize;
        if (frequency < 55 || frequency > 2200) continue;
        const midi = 69 + 12 * Math.log2(frequency / 440);
        const pcFloat = ((midi % 12) + 12) % 12;
        const low = Math.floor(pcFloat);
        const high = (low + 1) % 12;
        const fraction = pcFloat - low;
        const weight = magnitudes[k];
        chroma[low] += weight * (1 - fraction);
        chroma[high] += weight * fraction;
      }
    }
  }

  const peaks = buildPeaks(samples);
  if (peak < 0.0008 || silentFrames > frames * 0.9) {
    return { bpm: null, key: null, peaks, reason: 'Audio is silent or too quiet to analyse.' };
  }

  // Onset envelope: remove the local average, keep positive accents.
  let fluxMax = 0;
  for (let i = 0; i < frames; i += 1) if (flux[i] > fluxMax) fluxMax = flux[i];
  const onset = new Float32Array(frames);
  if (fluxMax > 0) {
    for (let i = 0; i < frames; i += 1) onset[i] = flux[i] / fluxMax;
    const baseline = localMean(onset, Math.round((0.35 * sampleRate) / hop));
    let max = 0;
    for (let i = 0; i < frames; i += 1) {
      const value = Math.max(0, onset[i] - baseline[i]);
      onset[i] = value;
      if (value > max) max = value;
    }
    if (max > 0) for (let i = 0; i < frames; i += 1) onset[i] /= max;
  }

  const frameRate = sampleRate / hop;
  const tempo = detectTempo(onset, frameRate, minBpm, maxBpm);
  const key = detectKey(chroma);

  const beatGrid = [];
  if (tempo) {
    const period = 60 / tempo.bpm;
    let time = beatOffset + tempo.phase;
    while (time < beatOffset + samples.length / sampleRate && beatGrid.length < 64) {
      if (time >= beatOffset) beatGrid.push(Math.round(time * 1000) / 1000);
      time += period;
    }
  }

  return {
    bpm: tempo?.bpm ?? null,
    bpmConfidence: tempo?.confidence ?? 0,
    bpmAlternatives: tempo?.alternatives ?? [],
    beatOffset: tempo ? Math.round((beatOffset + tempo.phase) * 1000) / 1000 : null,
    beats: beatGrid,
    key: key?.key ?? null,
    mode: key?.mode ?? null,
    tonic: key?.tonic ?? null,
    camelot: key?.camelot ?? null,
    keyConfidence: key?.confidence ?? 0,
    peaks,
    analyzedSeconds: Math.round((samples.length / sampleRate) * 10) / 10,
  };
}

export async function analyzeAudioFile(filePath, config, metadata) {
  const started = Date.now();
  const duration = metadata.duration;
  const window = Math.min(config.analysisSeconds, Math.max(1, duration));
  let offset = 0;
  if (duration > window + 1) {
    offset = clamp(duration * 0.08, 0, 15);
    offset = Math.min(offset, duration - window);
  }

  const { samples, sampleRate } = await decodeAudioWindow(filePath, config, {
    duration,
    seconds: window,
    offset,
  });

  const result = analyzeSamples(samples, sampleRate, {
    minBpm: config.bpmMin,
    maxBpm: config.bpmMax,
    beatOffset: offset,
  });

  return {
    ...result,
    analysisMs: Date.now() - started,
    windowStart: Math.round(offset * 10) / 10,
  };
}
