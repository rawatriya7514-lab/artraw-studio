import fs from 'node:fs';

const SR = 44100;

/** Writes a small mono 16-bit WAV with a 120 BPM arpeggio in A minor. */
export function writeTestWav(filePath, { seconds = 12, bpm = 120 } = {}) {
  const samples = Math.floor(seconds * SR);
  const data = new Float32Array(samples);
  const beat = 60 / bpm;
  const eighth = beat / 2;
  const notes = [220.0, 261.63, 329.63, 440.0];

  for (let i = 0; i < samples; i += 1) {
    const time = i / SR;

    // Kick on every beat.
    const beatPhase = time % beat;
    if (beatPhase < 0.16) {
      const env = Math.exp(-beatPhase * 26);
      data[i] += Math.sin(2 * Math.PI * 58 * beatPhase) * env * 0.55;
    }

    // Eighth-note arpeggio with a plucked envelope.
    const step = Math.floor(time / eighth);
    const noteTime = time - step * eighth;
    if (noteTime < 0.42) {
      const freq = notes[step % notes.length];
      const env = Math.exp(-noteTime * 7) * Math.min(1, noteTime / 0.006);
      data[i] +=
        (Math.sin(2 * Math.PI * freq * noteTime) * 0.3 +
          Math.sin(2 * Math.PI * freq * 2 * noteTime) * 0.07) *
        env;
    }
  }

  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.max(-1, Math.min(1, data[i]));
    pcm.writeInt16LE(Math.round(value * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  fs.writeFileSync(filePath, Buffer.concat([header, pcm]));
  return filePath;
}
