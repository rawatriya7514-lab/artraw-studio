/**
 * Standard MIDI File (.mid) export — pure TypeScript, no dependencies.
 *
 * Writes a format-1 SMF: conductor track (tempo + time signature) plus one
 * track per DAW channel (MIDI channels 0–15). Piano-roll notes become
 * note on/off events; Drum/808 step patterns become hits (GM drum pitches:
 * kick 36, snare 38, closed hat 42, perc 39, tom 47) so the file opens in
 * any DAW (FL Studio, BandLab, Ableton, Logic…) exactly as heard here.
 */

export interface MidiNoteLike {
  pitch: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

export interface MidiChannelLike {
  name: string;
  instrument: string;
  pattern: { length: number; steps: number[] };
  notes: MidiNoteLike[];
}

export interface MidiProjectLike {
  bpm: number;
  timeSignature: string;
  channels: MidiChannelLike[];
}

const PPQ = 480;

function encodeVlq(value: number): number[] {
  let remaining = Math.max(0, Math.floor(value));
  const bytes: number[] = [remaining & 0x7f];
  remaining >>= 7;
  while (remaining > 0) {
    bytes.unshift((remaining & 0x7f) | 0x80);
    remaining >>= 7;
  }
  return bytes;
}

interface MidiEvent {
  tick: number;
  order: number; // note-off (0) before note-on (1) at the same tick
  bytes: number[];
}

function buildTrack(events: MidiEvent[], endTick: number): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order);
  const out: number[] = [];
  let lastTick = 0;
  for (const event of sorted) {
    out.push(...encodeVlq(event.tick - lastTick), ...event.bytes);
    lastTick = event.tick;
  }
  out.push(...encodeVlq(Math.max(0, endTick - lastTick)), 0xff, 0x2f, 0x00); // end of track
  return out;
}

function trackChunk(events: MidiEvent[], endTick: number): number[] {
  const body = buildTrack(events, endTick);
  const header = [0x4d, 0x54, 0x72, 0x6b]; // MTrk
  const size = body.length;
  header.push((size >> 24) & 0xff, (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff);
  return [...header, ...body];
}

function drumPitch(channelName: string, instrument: string): number {
  if (instrument === '808') return 36;
  const name = channelName.toLowerCase();
  if (name.includes('snare')) return 38;
  if (name.includes('hat') || name.includes('hihat')) return 42;
  if (name.includes('perc')) return 39;
  if (name.includes('tom')) return 47;
  return 36; // kick
}

export function buildMidi(project: MidiProjectLike): Uint8Array<ArrayBuffer> {
  const channels = project.channels.slice(0, 16);
  const trackCount = 1 + channels.length;

  // Header: MThd, format 1, track count, division PPQ.
  const out: number[] = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header size
    0x00, 0x01, // format 1
    (trackCount >> 8) & 0xff, trackCount & 0xff,
    (PPQ >> 8) & 0xff, PPQ & 0xff,
  ];

  // Conductor track: tempo + time signature.
  const tempoUs = Math.round(60_000_000 / Math.max(20, project.bpm || 120));
  const [numStr = '4', denStr = '4'] = String(project.timeSignature || '4/4').split('/');
  const numerator = Math.min(255, Math.max(1, Number(numStr) || 4));
  const denominatorPow = Math.max(0, Math.min(7, Math.round(Math.log2(Math.max(1, Number(denStr) || 4)))));
  const conductor: MidiEvent[] = [
    {
      tick: 0, order: 2,
      bytes: [0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff],
    },
    {
      tick: 0, order: 2,
      bytes: [0xff, 0x58, 0x04, numerator, denominatorPow, 24, 8],
    },
  ];
  out.push(...trackChunk(conductor, PPQ * 4));

  channels.forEach((channel, index) => {
    const midiChannel = index & 0x0f;
    const events: MidiEvent[] = [];
    let maxTick = 0;
    const pushNote = (pitch: number, startTick: number, durationTicks: number, velocity: number) => {
      const p = Math.max(0, Math.min(127, Math.round(pitch)));
      const v = Math.max(1, Math.min(127, Math.round(velocity)));
      const dur = Math.max(1, Math.round(durationTicks));
      events.push({ tick: startTick, order: 1, bytes: [0x90 | midiChannel, p, v] });
      events.push({ tick: startTick + dur, order: 0, bytes: [0x80 | midiChannel, p, 0] });
      maxTick = Math.max(maxTick, startTick + dur);
    };

    // Step-sequencer hits (drums + 808 grid).
    if (channel.instrument === 'Drum' || channel.instrument === '808') {
      const pitch = drumPitch(channel.name, channel.instrument);
      channel.pattern.steps.forEach((velocity, step) => {
        if (velocity > 0) pushNote(pitch, step * (PPQ / 4), PPQ / 4, velocity);
      });
    }
    // Piano-roll notes.
    for (const note of channel.notes) {
      pushNote(note.pitch, note.startBeat * PPQ, Math.max(PPQ / 8, note.durationBeats * PPQ), note.velocity);
    }

    // Track name meta event at tick 0.
    const nameBytes = Array.from(channel.name).map((c) => c.charCodeAt(0) & 0x7f);
    events.push({ tick: 0, order: 2, bytes: [0xff, 0x03, ...encodeVlq(nameBytes.length), ...nameBytes] });
    out.push(...trackChunk(events, Math.max(PPQ * 4, maxTick + PPQ / 4)));
  });

  return new Uint8Array(out);
}
