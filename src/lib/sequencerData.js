/**
 * FL Studio-style Channel Rack data: channels, preset step patterns,
 * drum-pad layout, piano-roll scales and the BandLab-style loop library.
 * Patterns are 16 steps (1 bar of 16ths) per channel.
 */

export const STEP_COUNT = 16;

export const SEQ_CHANNELS = [
  { id: 'kick', name: 'Kick', short: 'KIK', color: '#ff6b4a', instrument: '808 Kick' },
  { id: 'snare', name: 'Snare', short: 'SNR', color: '#38bdf8', instrument: 'Studio Snare' },
  { id: 'clap', name: 'Clap', short: 'CLP', color: '#f472b6', instrument: 'Trap Clap' },
  { id: 'hat', name: 'Closed Hat', short: 'HAT', color: '#fbbf24', instrument: 'Hat Closed' },
  { id: 'ohat', name: 'Open Hat', short: 'OHT', color: '#fb923c', instrument: 'Hat Open' },
  { id: 'crash', name: 'Crash', short: 'CRS', color: '#a78bfa', instrument: 'Crash 16' },
  { id: 'bass', name: 'Bass', short: 'BAS', color: '#34d399', instrument: 'Sub Bass' },
  { id: 'keys', name: 'Keys', short: 'KEY', color: '#2dd4bf', instrument: 'Warm Keys' },
  { id: 'pluck', name: 'Pluck', short: 'PLK', color: '#818cf8', instrument: 'Pluck Lead' },
];

export const CHANNEL_IDS = SEQ_CHANNELS.map((channel) => channel.id);

const steps = (indices) => Array.from({ length: STEP_COUNT }, (_, i) => indices.includes(i));

export const emptyPattern = () =>
  Object.fromEntries(CHANNEL_IDS.map((id) => [id, Array(STEP_COUNT).fill(false)]));

export const PATTERN_PRESETS = {
  trap: {
    label: 'Trap 140',
    bpm: 140,
    pattern: {
      kick: steps([0, 3, 6, 10]),
      snare: steps([4, 12]),
      clap: steps([12]),
      hat: steps([0, 2, 3, 4, 6, 8, 10, 11, 12, 14]),
      ohat: steps([14]),
      crash: steps([0]),
      bass: steps([0, 3, 10]),
      keys: steps([]),
      pluck: steps([0, 6, 10, 14]),
    },
  },
  house: {
    label: 'House 124',
    bpm: 124,
    pattern: {
      kick: steps([0, 4, 8, 12]),
      snare: steps([]),
      clap: steps([4, 12]),
      hat: steps([2, 6, 10, 14]),
      ohat: steps([14]),
      crash: steps([0]),
      bass: steps([3, 7, 11, 15]),
      keys: steps([0, 8]),
      pluck: steps([]),
    },
  },
  boombap: {
    label: 'Boom Bap 92',
    bpm: 92,
    pattern: {
      kick: steps([0, 7, 10]),
      snare: steps([4, 12]),
      clap: steps([]),
      hat: steps([0, 2, 4, 6, 8, 10, 12, 14]),
      ohat: steps([]),
      crash: steps([0]),
      bass: steps([0, 10]),
      keys: steps([8]),
      pluck: steps([]),
    },
  },
  edm: {
    label: 'EDM 128',
    bpm: 128,
    pattern: {
      kick: steps([0, 4, 8, 12]),
      snare: steps([]),
      clap: steps([4, 12]),
      hat: steps([0, 4, 8, 12]),
      ohat: steps([2, 6, 10, 14]),
      crash: steps([0]),
      bass: steps([0, 2, 4, 6, 8, 10, 12, 14]),
      keys: steps([0, 4, 8, 12]),
      pluck: steps([2, 6, 10, 14]),
    },
  },
  lofi: {
    label: 'Lo-Fi 82',
    bpm: 82,
    pattern: {
      kick: steps([0, 6, 10]),
      snare: steps([4, 12]),
      clap: steps([]),
      hat: steps([0, 3, 6, 8, 11, 14]),
      ohat: steps([]),
      crash: steps([]),
      bass: steps([0, 8]),
      keys: steps([0, 4, 8, 12]),
      pluck: steps([]),
    },
  },
};

export const DRUM_PADS = [
  { id: 'kick', label: 'Kick', key: '1', color: '#ff6b4a' },
  { id: 'snare', label: 'Snare', key: '2', color: '#38bdf8' },
  { id: 'clap', label: 'Clap', key: '3', color: '#f472b6' },
  { id: 'hat', label: 'Hat', key: '4', color: '#fbbf24' },
  { id: 'ohat', label: 'Open Hat', key: '5', color: '#fb923c' },
  { id: 'crash', label: 'Crash', key: '6', color: '#a78bfa' },
  { id: 'tom1', label: 'Tom Hi', key: '7', color: '#2dd4bf' },
  { id: 'tom2', label: 'Tom Lo', key: '8', color: '#34d399' },
  { id: 'rim', label: 'Rim', key: '9', color: '#94a3b8' },
  { id: 'perc', label: 'Perc', key: '0', color: '#e879f9' },
  { id: 'bass', label: 'Bass', key: 'Q', color: '#4ade80' },
  { id: 'sub', label: 'Sub', key: 'W', color: '#22c55e' },
  { id: 'keys', label: 'Keys', key: 'E', color: '#2dd4bf' },
  { id: 'pluck', label: 'Pluck', key: 'R', color: '#818cf8' },
  { id: 'lead', label: 'Lead', key: 'T', color: '#facc15' },
  { id: 'fx', label: 'FX Hit', key: 'Y', color: '#fb7185' },
];

/** Piano roll pitches: C5 (72) down to C3 (48). */
export const PIANO_PITCHES = Array.from({ length: 25 }, (_, i) => 72 - i);
export const PIANO_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi) => `${PIANO_NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
export const isBlackKey = (midi) => [1, 3, 6, 8, 10].includes(midi % 12);

/** Scale presets for the Piano Roll (root, steps). */
export const SCALE_PRESETS = {
  minorArp: {
    label: 'Minor Arp',
    notes: [
      { step: 0, pitch: 69 }, { step: 1, pitch: 72 }, { step: 2, pitch: 76 },
      { step: 3, pitch: 79 }, { step: 4, pitch: 76 }, { step: 5, pitch: 72 },
      { step: 6, pitch: 69 }, { step: 8, pitch: 67 }, { step: 9, pitch: 71 },
      { step: 10, pitch: 74 }, { step: 12, pitch: 72 }, { step: 14, pitch: 69 },
    ],
  },
  chordStab: {
    label: 'Chord Stab',
    notes: [
      { step: 0, pitch: 60 }, { step: 0, pitch: 64 }, { step: 0, pitch: 67 },
      { step: 4, pitch: 60 }, { step: 4, pitch: 64 }, { step: 4, pitch: 67 },
      { step: 8, pitch: 57 }, { step: 8, pitch: 60 }, { step: 8, pitch: 64 },
      { step: 12, pitch: 59 }, { step: 12, pitch: 62 }, { step: 12, pitch: 65 },
    ],
  },
  pentatonic: {
    label: 'Penta Riff',
    notes: [
      { step: 0, pitch: 69 }, { step: 2, pitch: 72 }, { step: 4, pitch: 74 },
      { step: 6, pitch: 76 }, { step: 8, pitch: 79 }, { step: 10, pitch: 76 },
      { step: 12, pitch: 74 }, { step: 14, pitch: 72 },
    ],
  },
};

/** BandLab-style loop library (built-in, offline). */
export const LOOP_LIBRARY = [
  { id: 'loop-trap-hihat', name: 'Trap Hi-Hat Roll', genre: 'Trap', bpm: 140, musicalKey: 'F# min', bars: 1, color: '#fbbf24', preset: 'trap' },
  { id: 'loop-house-bass', name: 'House Bassline', genre: 'House', bpm: 124, musicalKey: 'G min', bars: 2, color: '#34d399', preset: 'house' },
  { id: 'loop-boombap', name: 'Boom Bap Drums', genre: 'Hip-Hop', bpm: 92, musicalKey: 'C min', bars: 2, color: '#38bdf8', preset: 'boombap' },
  { id: 'loop-edm-pluck', name: 'EDM Festival Pluck', genre: 'EDM', bpm: 128, musicalKey: 'A min', bars: 1, color: '#a78bfa', preset: 'edm' },
  { id: 'loop-lofi-keys', name: 'Lo-Fi Dusty Keys', genre: 'Lo-Fi', bpm: 82, musicalKey: 'D maj', bars: 4, color: '#fb923c', preset: 'lofi' },
  { id: 'loop-cinematic', name: 'Cinematic Pulse', genre: 'Cinematic', bpm: 96, musicalKey: 'E min', bars: 4, color: '#fb7185', preset: 'edm' },
  { id: 'loop-phonk-drift', name: 'Phonk Drift Bass', genre: 'Phonk', bpm: 132, musicalKey: 'C# min', bars: 2, color: '#f472b6', preset: 'trap' },
  { id: 'loop-synthwave', name: 'Synthwave Arp', genre: 'Synthwave', bpm: 105, musicalKey: 'A min', bars: 4, color: '#2dd4bf', preset: 'edm' },
  { id: 'loop-afrobeat', name: 'Afrobeat Groove', genre: 'Afrobeats', bpm: 104, musicalKey: 'G maj', bars: 2, color: '#4ade80', preset: 'house' },
  { id: 'loop-dnb-break', name: 'DnB Breakbeat', genre: 'Drum & Bass', bpm: 174, musicalKey: 'F min', bars: 1, color: '#e879f9', preset: 'edm' },
  { id: 'loop-indie-guitar', name: 'Indie Guitar Strum', genre: 'Indie', bpm: 118, musicalKey: 'E maj', bars: 4, color: '#FFB454', preset: 'boombap' },
  { id: 'loop-piano-ballad', name: 'Piano Ballad Chords', genre: 'Pop', bpm: 76, musicalKey: 'C maj', bars: 4, color: '#818cf8', preset: 'lofi' },
];

export const INSTRUMENT_PRESETS = [
  { id: 'inst-piano', name: 'Grand Piano', kind: 'keys', color: '#A78BFA', fx: { reverb: { on: true, mix: 22, decay: 2.8 } } },
  { id: 'inst-drums', name: 'Drum Kit', kind: 'drums', color: '#34D399', fx: { compressor: { on: true, threshold: -16, ratio: 4 } } },
  { id: 'inst-bass', name: '808 Bass', kind: 'bass', color: '#38BDF8', fx: { compressor: { on: true, threshold: -18, ratio: 5 } } },
  { id: 'inst-lead', name: 'Synth Lead', kind: 'lead', color: '#F472B6', fx: { delay: { on: true, time: 320, feedback: 32, mix: 18 }, reverb: { on: true, mix: 20, decay: 3 } } },
  { id: 'inst-strings', name: 'Strings', kind: 'strings', color: '#FFB454', fx: { reverb: { on: true, mix: 34, decay: 4.2 } } },
  { id: 'inst-pads', name: 'Warm Pad', kind: 'pad', color: '#2DD4BF', fx: { reverb: { on: true, mix: 28, decay: 3.6 } } },
  { id: 'inst-vocal', name: 'Vocal Mic', kind: 'vocal', color: '#FF6B4A', fx: { compressor: { on: true, threshold: -22, ratio: 3.5 }, reverb: { on: true, mix: 16, decay: 2.7 } } },
  { id: 'inst-pluck', name: 'Pluck Synth', kind: 'pluck', color: '#818CF8', fx: { delay: { on: true, time: 260, feedback: 28, mix: 16 } } },
];
