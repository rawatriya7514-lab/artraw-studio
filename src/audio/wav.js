/**
 * PCM WAV encoding and small buffer helpers.
 * Everything runs locally in the browser — nothing is uploaded.
 */

const writeAscii = (view, offset, text) => {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
};

/**
 * Encodes an AudioBuffer as a RIFF/WAVE PCM file.
 * @param {AudioBuffer} buffer
 * @param {{ bitDepth?: 16 | 24, dither?: boolean }} options
 * @returns {ArrayBuffer}
 */
export function encodeWav(buffer, { bitDepth = 24 } = {}) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const data = [];
  for (let channel = 0; channel < channels; channel += 1) {
    data.push(buffer.getChannelData(channel));
  }

  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, data[channel][frame] || 0));
      if (bitDepth === 16) {
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      } else {
        const value = Math.round((sample < 0 ? sample * 0x800000 : sample * 0x7fffff));
        view.setUint8(offset, value & 0xff);
        view.setUint8(offset + 1, (value >> 8) & 0xff);
        view.setUint8(offset + 2, (value >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return arrayBuffer;
}

/** Creates a browser Blob for a rendered mix. */
export function wavBlob(buffer, bitDepth = 24) {
  return new Blob([encodeWav(buffer, { bitDepth })], { type: 'audio/wav' });
}

/** Triggers a browser download without leaving the page. */
export function downloadBlob(blob, filename = 'cadence-mix.wav') {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadAudioBuffer(buffer, filename = 'cadence-mix.wav', bitDepth = 24) {
  downloadBlob(wavBlob(buffer, bitDepth), filename);
}

/**
 * Condenses any AudioBuffer into normalized waveform peaks.
 * Used for both imported stems and microphone takes.
 */
export function audioBufferToPeaks(buffer, buckets = 1600) {
  if (!buffer) return null;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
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

  return max > 0 ? peaks.map((peak) => peak / max) : peaks;
}

/** Concatenates AudioWorklet capture chunks into one AudioBuffer. */
export function joinChunks(context, chunks, sampleRate = context.sampleRate) {
  const frames = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const buffer = context.createBuffer(1, Math.max(1, frames), sampleRate);
  const target = buffer.getChannelData(0);
  let offset = 0;
  for (const chunk of chunks) {
    target.set(chunk, offset);
    offset += chunk.length;
  }
  return buffer;
}

export function formatLatency(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  return `${Math.round(seconds * 1000)} ms`;
}
