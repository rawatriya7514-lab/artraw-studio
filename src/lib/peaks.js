import { clamp } from './format';

/** Small deterministic PRNG so every waveform stays stable across renders. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(text = '') {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) || 1;
}

/** Generates an organic-looking, audio-ish envelope for demo clips. */
export function synthPeaks(seed, count = 1600) {
  const random = mulberry32(seed);
  const values = new Array(count);
  const phaseA = random() * Math.PI * 2;
  const phaseB = random() * Math.PI * 2;
  let drift = 0.5;

  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    drift = clamp(drift + (random() - 0.5) * 0.06, 0.28, 0.9);
    const phrase = 0.34 + 0.66 * Math.abs(Math.sin(t * Math.PI * 6.5 + phaseA));
    const movement = 0.4 + 0.6 * Math.abs(Math.sin(t * Math.PI * 2.3 + phaseB));
    const breath = Math.pow(Math.max(0.02, Math.sin(t * Math.PI * 12 + phaseA)), 1.4);
    const noise = 0.35 + random() * 0.65;
    let value = phrase * movement * (0.5 + 0.5 * breath) * noise * drift * 1.9;

    // Sparse micro-pauses keep it from looking like a solid block.
    if (random() > 0.995) value *= 0.18;
    values[i] = clamp(value, 0.02, 1);
  }

  const peak = values.reduce((max, value) => Math.max(max, value), 0) || 1;
  return values.map((value) => value / peak);
}

/** Generates note blocks for the synthetic MIDI clips. */
export function synthNotes(seed, sourceLength = 32, density = 0.52) {
  const random = mulberry32(seed);
  const notes = [];
  const step = 0.5;
  const total = Math.max(1, Math.floor(sourceLength / step));
  for (let i = 0; i < total; i += 1) {
    if (random() > density) continue;
    const start = i * step + (random() > 0.85 ? 0.125 : 0);
    const length = step * (1 + Math.floor(random() * 3));
    const pitch = Math.floor(random() * 12);
    notes.push({ start, length, pitch, velocity: 0.35 + random() * 0.65 });
    // Occasionally add a chord / harmony note.
    if (random() > 0.87) {
      notes.push({
        start,
        length: length * 0.75,
        pitch: clamp(pitch + 2 + Math.floor(random() * 4), 0, 15),
        velocity: 0.25 + random() * 0.5,
      });
    }
  }
  return notes;
}

/**
 * Decodes a real audio file and condenses it into normalized peak buckets.
 * Falls back to null when the browser cannot decode the format.
 */
export async function decodeAudioFile(file) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  const context = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const buffer = await context.decodeAudioData(arrayBuffer.slice(0));
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const buckets = 1600;
    const block = Math.max(1, Math.floor(left.length / buckets));
    const stride = Math.max(1, Math.floor(block / 48));
    const peaks = new Array(buckets).fill(0);
    let max = 0;

    for (let bucket = 0; bucket < buckets; bucket += 1) {
      const start = bucket * block;
      const end = Math.min(left.length, start + block);
      let peak = 0;
      for (let i = start; i < end; i += stride) {
        const value = Math.abs(left[i]);
        if (value > peak) peak = value;
        if (right) {
          const other = Math.abs(right[i]);
          if (other > peak) peak = other;
        }
      }
      peaks[bucket] = peak;
      if (peak > max) max = peak;
    }

    return {
      peaks: max > 0 ? peaks.map((peak) => peak / max) : peaks,
      duration: buffer.duration,
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      buffer,
    };
  } catch (error) {
    console.warn('Could not decode audio file:', error);
    return null;
  } finally {
    if (typeof context.close === 'function') context.close().catch(() => {});
  }
}
