/**
 * BandLab-style native plugin catalog for Artraw Studio.
 * Every entry maps to a real Web Audio insert in src/audio/fx.js.
 * `params` drives the generic FX Rack editors (slider label/min/max/step/format).
 */
export const PLUGIN_CATALOG = [
  { key: 'eq', title: 'Studio EQ', category: 'EQ', color: '#ff6b4a', desc: '5-band tone shaping: low / mid / presence / high / air shelves', params: [
    { key: 'low', label: 'Low', min: -12, max: 12, step: 0.5, format: (v) => `${v > 0 ? '+' : ''}${v}` },
    { key: 'mid', label: 'Mid', min: -12, max: 12, step: 0.5, format: (v) => `${v > 0 ? '+' : ''}${v}` },
    { key: 'presence', label: 'Pres', min: -12, max: 12, step: 0.5, format: (v) => `${v > 0 ? '+' : ''}${v}` },
    { key: 'high', label: 'High', min: -12, max: 12, step: 0.5, format: (v) => `${v > 0 ? '+' : ''}${v}` },
    { key: 'air', label: 'Air', min: -12, max: 12, step: 0.5, format: (v) => `${v > 0 ? '+' : ''}${v}` },
  ]},
  { key: 'gate', title: 'Gate', category: 'Dynamics', color: '#f472b6', desc: 'Noise gate expander — silence below the threshold', params: [
    { key: 'threshold', label: 'Thresh', min: -60, max: -12, step: 1, format: (v) => `${v}dB` },
  ]},
  { key: 'saturation', title: 'Saturation', category: 'Drive', color: '#ffb454', desc: 'Analog soft saturation with tone control', params: [
    { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'tone', label: 'Tone', min: 800, max: 16000, step: 100, format: (v) => `${(v / 1000).toFixed(1)}k` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'distortion', title: 'Distortion', category: 'Drive', color: '#ef4444', desc: 'Hard tanh drive with post tone filter', params: [
    { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'tone', label: 'Tone', min: 800, max: 16000, step: 100, format: (v) => `${(v / 1000).toFixed(1)}k` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'multiband', title: 'Multiband Comp', category: 'Dynamics', color: '#2dd4bf', desc: '3-band compression: low / mid / high independently', params: [
    { key: 'threshold', label: 'Thresh', min: -48, max: 0, step: 1, format: (v) => `${v}dB` },
    { key: 'ratio', label: 'Ratio', min: 1, max: 12, step: 0.5, format: (v) => `${v}:1` },
  ]},
  { key: 'compressor', title: 'Compressor', category: 'Dynamics', color: '#a78bfa', desc: 'Glue dynamics — threshold + ratio', params: [
    { key: 'threshold', label: 'Thresh', min: -48, max: 0, step: 1, format: (v) => `${v}dB` },
    { key: 'ratio', label: 'Ratio', min: 1, max: 12, step: 0.5, format: (v) => `${v}:1` },
  ]},
  { key: 'limiter', title: 'Limiter', category: 'Dynamics', color: '#facc15', desc: 'Brickwall peak limiter with ceiling', params: [
    { key: 'ceiling', label: 'Ceiling', min: -12, max: 0, step: 0.5, format: (v) => `${v}dB` },
  ]},
  { key: 'chorus', title: 'Analog Chorus', category: 'Modulation', color: '#38bdf8', desc: 'Twin modulated delay voices for width and sheen', params: [
    { key: 'rate', label: 'Rate', min: 0.05, max: 8, step: 0.05, format: (v) => `${v.toFixed(2)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'flanger', title: 'Analog Flanger', category: 'Modulation', color: '#818cf8', desc: 'Jet-like comb sweep with feedback', params: [
    { key: 'rate', label: 'Rate', min: 0.05, max: 4, step: 0.05, format: (v) => `${v.toFixed(2)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'feedback', label: 'Fdbk', min: 0, max: 90, step: 1, format: (v) => `${v}%` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'phaser', title: 'Analog Phaser', category: 'Modulation', color: '#c084fc', desc: '4-stage all-pass sweep', params: [
    { key: 'rate', label: 'Rate', min: 0.05, max: 4, step: 0.05, format: (v) => `${v.toFixed(2)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'tremolo', title: 'Tremolo', category: 'Modulation', color: '#fb923c', desc: 'Amplitude LFO pumping', params: [
    { key: 'rate', label: 'Rate', min: 0.1, max: 20, step: 0.1, format: (v) => `${v.toFixed(1)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'autopan', title: 'Auto-Pan', category: 'Modulation', color: '#4ade80', desc: 'Stereo panner LFO', params: [
    { key: 'rate', label: 'Rate', min: 0.05, max: 12, step: 0.05, format: (v) => `${v.toFixed(2)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'ringmod', title: 'Ring Modulator', category: 'Modulation', color: '#f87171', desc: 'Metallic carrier AM sidebands', params: [
    { key: 'freq', label: 'Carrier', min: 5, max: 1200, step: 5, format: (v) => `${v}Hz` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'wah', title: 'Auto-Wah', category: 'Filter', color: '#e879f9', desc: 'LFO-swept band-pass wah', params: [
    { key: 'freq', label: 'Center', min: 150, max: 3500, step: 25, format: (v) => `${v}Hz` },
    { key: 'rate', label: 'Rate', min: 0.05, max: 8, step: 0.05, format: (v) => `${v.toFixed(2)}Hz` },
    { key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'pitch', title: 'Pitch Shifter', category: 'Pitch', color: '#93c5fd', desc: 'Granular harmonizer, −12…+12 semitones', params: [
    { key: 'semitones', label: 'Shift', min: -12, max: 12, step: 1, format: (v) => `${v > 0 ? '+' : ''}${v} st` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'bitcrush', title: 'Bit Crusher', category: 'Lo-Fi', color: '#a3e635', desc: 'Bit-depth quantization for gritty lo-fi', params: [
    { key: 'bits', label: 'Bits', min: 2, max: 12, step: 1, format: (v) => `${v}-bit` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'imager', title: 'Stereo Imager', category: 'Utility', color: '#67e8f9', desc: 'Mid/side stereo widener/narrower', params: [
    { key: 'width', label: 'Width', min: 0, max: 150, step: 1, format: (v) => `${v}%` },
  ]},
  { key: 'reverb', title: 'Studio Reverb', category: 'Space', color: '#38bdf8', desc: 'Convolution room — mix + decay', params: [
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: 'decay', label: 'Decay', min: 0.4, max: 8, step: 0.1, format: (v) => `${v.toFixed(1)}s` },
  ]},
  { key: 'delay', title: 'Tape Delay', category: 'Space', color: '#fbbf24', desc: 'Stereo cross-feedback echo', params: [
    { key: 'time', label: 'Time', min: 20, max: 1000, step: 10, format: (v) => `${v}ms` },
    { key: 'feedback', label: 'Fdbk', min: 0, max: 90, step: 1, format: (v) => `${v}%` },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, format: (v) => `${v}%` },
  ]},
];

export const PLUGIN_KEYS = PLUGIN_CATALOG.map((plugin) => plugin.key);
export const PLUGIN_MAP = Object.fromEntries(PLUGIN_CATALOG.map((plugin) => [plugin.key, plugin]));
export const PLUGIN_CATEGORIES = [...new Set(PLUGIN_CATALOG.map((plugin) => plugin.category))];
