/**
 * Offline granular time-stretch (pitch preserving).
 *
 * Used by the bounce renderer so a project tempo change does not chipmunk the
 * mix. Live playback uses Tone.GrainPlayer for the same job.
 */
export function timeStretchBuffer(context, buffer, ratio) {
  const speed = Number(ratio);
  if (!Number.isFinite(speed) || Math.abs(speed - 1) < 0.002) return buffer;

  const inputLength = buffer.length;
  const outputLength = Math.max(1, Math.floor(inputLength / speed));
  const channels = Math.min(2, buffer.numberOfChannels);
  const output = context.createBuffer(channels, outputLength, buffer.sampleRate);

  const grain = 2048;
  const hop = grain / 2;
  const analysisHop = hop * speed;
  const window = new Float32Array(grain);
  for (let i = 0; i < grain; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (grain - 1));
  }

  for (let channel = 0; channel < channels; channel += 1) {
    const source = buffer.getChannelData(channel);
    const target = output.getChannelData(channel);
    let grainIndex = 0;

    for (let out = 0; out < outputLength; out += hop) {
      const readStart = Math.floor(grainIndex * analysisHop);
      for (let i = 0; i < grain; i += 1) {
        const write = out + i;
        if (write >= outputLength) break;
        const read = readStart + i;
        if (read >= inputLength) break;
        target[write] += source[read] * window[i];
      }
      grainIndex += 1;
    }
  }

  return output;
}
