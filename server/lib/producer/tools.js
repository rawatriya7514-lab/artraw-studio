/**
 * Producer tool definitions (OpenAI function-calling JSON Schemas) and the
 * validation/normalisation layer between an LLM's raw tool calls and the
 * deterministic executor.
 *
 * The five canonical producer tools are:
 *   import_audio_to_track(file_id, track_name, track_type)
 *   adjust_track_mix(track_id, volume_db, pan, mute, solo)
 *   apply_fx_preset(track_id, eq_settings, compressor_settings, reverb_mix, delay_mix)
 *   align_and_sync(vocal_track_id, beat_track_id, target_bpm)
 *   render_final_track(format)
 *
 * Legacy DAW actions (set_bpm, set_effect, update_track, ...) remain valid
 * tool names: they pass through to the same executor so older prompts/models
 * keep working. `normalizeToolCall` never throws — malformed calls become
 * `{ tool: null, warning }` entries the executor reports and skips.
 */

const str = (value, max = 120) =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) || null : null;
const num = (value) => (value === undefined || value === null || value === '' ? null : Number(value));
const bool = (value) => (typeof value === 'boolean' ? value : null);

export const PRODUCER_TOOL_NAMES = [
  'import_audio_to_track',
  'adjust_track_mix',
  'apply_fx_preset',
  'align_and_sync',
  'render_final_track',
];

export const LEGACY_TOOL_NAMES = [
  'set_bpm', 'set_master', 'set_loop', 'add_track', 'update_track', 'remove_track',
  'set_effect', 'auto_mix', 'add_clip', 'move_clip', 'trim_clip', 'duplicate_clip',
  'delete_clip', 'noop',
];

export const KNOWN_TOOL_NAMES = new Set([...PRODUCER_TOOL_NAMES, ...LEGACY_TOOL_NAMES]);

const eqSettingsSchema = {
  type: 'object',
  description:
    'EQ in dB per band (low shelf ~200 Hz, mid bell ≈300 Hz–4 kHz, high shelf ~8 kHz+). ' +
    'Cuts for mud = mid −2…−3 dB (300–500 Hz); presence/crisp = mid +2…+3 dB (2–5 kHz); air = high +2…+4 dB. ' +
    'Frequency hints (mudDb, presenceDb, airDb, lowCutHz) are also accepted.',
  properties: {
    on: { type: 'boolean' },
    low: { type: 'number', minimum: -12, maximum: 12 },
    mid: { type: 'number', minimum: -12, maximum: 12 },
    high: { type: 'number', minimum: -12, maximum: 12 },
    mudDb: { type: 'number', description: 'dB to add in the 300–500 Hz mud region (negative cuts)' },
    presenceDb: { type: 'number', description: 'dB of 2–5 kHz presence' },
    airDb: { type: 'number', description: 'dB of top-end air/sparkle' },
    lowCutHz: { type: 'number', description: 'High-pass intent in Hz (≥120 Hz cuts low harder)' },
  },
  additionalProperties: false,
};

const compressorSettingsSchema = {
  type: 'object',
  description: 'Compressor: threshold in dBFS (−60…0, vocals −20…−24, glue −14…−18) and ratio (1–20, vocals 3–4:1).',
  properties: {
    on: { type: 'boolean' },
    threshold: { type: 'number', minimum: -60, maximum: 0 },
    ratio: { type: 'number', minimum: 1, maximum: 20 },
  },
  additionalProperties: false,
};

export const PRODUCER_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'import_audio_to_track',
      description:
        'Import a previously uploaded audio file (from POST /api/audio/upload) onto a track. ' +
        'track_type: "vocal" for raw vocals, "beat"/"instrumental" for the backing track, "audio" otherwise. ' +
        'Creates the track when track_name does not match an existing track, otherwise imports onto it.',
      parameters: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'Upload id returned by /api/audio/upload' },
          track_name: { type: 'string', maxLength: 80 },
          track_type: { type: 'string', enum: ['vocal', 'instrumental', 'beat', 'audio', 'midi'] },
        },
        required: ['file_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'adjust_track_mix',
      description:
        'Adjust a track\u2019s mix: volume_db is a relative change in dB from the current fader (−24…+12; ' +
        'the engine gain law is (fader/76)^2 so +6 dB ≈ ×1.41 fader). pan −50 (left) … 50 (right).',
      parameters: {
        type: 'object',
        properties: {
          track_id: { type: 'string' },
          volume_db: { type: 'number', minimum: -24, maximum: 12, description: 'Relative level change in dB' },
          volume: { type: 'number', minimum: 0, maximum: 100, description: 'Absolute fader 0–100 (alternative to volume_db)' },
          pan: { type: 'number', minimum: -50, maximum: 50 },
          mute: { type: 'boolean' },
          solo: { type: 'boolean' },
          armed: { type: 'boolean' },
        },
        required: ['track_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'apply_fx_preset',
      description:
        'Apply an EQ/compressor/reverb/delay preset to a track in one call. Either name a preset ' +
        '(clean_vocal, crisp_vocals, remove_muddiness, radio_vocal, warm, bright, punch_drums, hall_reverb, ' +
        'room_reverb, plate_reverb, slap_delay, lofi) and/or give explicit settings: eq_settings in dB, ' +
        'compressor_settings {threshold, ratio}, reverb_mix 0–100 (wet %), delay_mix 0–100 (wet %).',
      parameters: {
        type: 'object',
        properties: {
          track_id: { type: 'string' },
          preset: { type: 'string', description: 'Preset name (space-separated names compose, later wins per field)' },
          eq_settings: eqSettingsSchema,
          compressor_settings: compressorSettingsSchema,
          reverb_mix: { type: 'number', minimum: 0, maximum: 100, description: 'Reverb wet mix % (slight hall ≈20, plate ≈16, room ≈10)' },
          reverb_decay: { type: 'number', minimum: 0.2, maximum: 10, description: 'Reverb tail in seconds' },
          delay_mix: { type: 'number', minimum: 0, maximum: 100, description: 'Delay wet mix %' },
          delay_time_ms: { type: 'number', minimum: 20, maximum: 1000 },
          delay_feedback: { type: 'number', minimum: 0, maximum: 90 },
          fx: {
            type: 'object',
            description:
              'Extended plugin suite, keyed by plugin name with concrete params (on defaults true when params are given): ' +
              'gate{threshold}, saturation{drive,tone,mix}, distortion{drive,tone,mix}, multiband{threshold,ratio}, ' +
              'limiter{ceiling}, chorus{rate,depth,mix}, flanger{rate,depth,feedback,mix}, phaser{rate,depth,mix}, ' +
              'tremolo{rate,depth}, autopan{rate,depth}, ringmod{freq,mix}, wah{freq,rate,depth,mix}, ' +
              'pitch{semitones,mix}, bitcrush{bits,mix}, imager{width}.',
            additionalProperties: { type: 'object', additionalProperties: true },
          },
        },
        required: ['track_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'align_and_sync',
      description:
        'Sync a vocal (or lead) track to the beat track: sets the project tempo to target_bpm ' +
        '(or the beat\u2019s analysed BPM), snaps the vocal clip(s) onto the beat track\u2019s grid position, ' +
        'and locks clip source BPM so playback rate-matches the project tempo.',
      parameters: {
        type: 'object',
        properties: {
          vocal_track_id: { type: 'string' },
          beat_track_id: { type: 'string', description: 'Beat/instrumental track to sync against' },
          target_bpm: { type: 'number', minimum: 40, maximum: 300 },
        },
        required: ['vocal_track_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_final_track',
      description:
        'Render/bounce the finished mix. format "wav" is rendered by the Audio Engine immediately; ' +
        'other formats are recorded on the project and delivered by the client renderer (WAV master).',
      parameters: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['wav', 'mp3', 'ogg', 'flac'], default: 'wav' },
        },
        required: ['format'],
        additionalProperties: false,
      },
    },
  },
];

/** All tools the planner may call: producer tools first, then legacy DAW actions. */
export const ALL_TOOL_DEFINITIONS = (legacyDefinitions = []) => [
  ...PRODUCER_TOOL_DEFINITIONS,
  ...legacyDefinitions.filter((def) => !PRODUCER_TOOL_NAMES.includes(def?.function?.name)),
];

/**
 * Normalises one raw tool call (from an LLM message, JSON fallback, or the
 * rules planner) into `{ tool, args }` with snake_case producer arg names,
 * dropping unknown fields. Returns `{ tool: null, warning }` for bad input.
 */
export function normalizeToolCall(raw) {
  if (!raw || typeof raw !== 'object') return { tool: null, warning: 'Ignored a malformed tool call.' };
  // Accept {tool,args}, OpenAI {name,arguments}, {type,...fields}, or flat shapes.
  let inner = raw;
  if (raw.args && typeof raw.args === 'object') inner = { ...raw.args };
  else if (typeof raw.arguments === 'string') {
    inner = {};
    try { inner = JSON.parse(raw.arguments) || {}; } catch { return { tool: null, warning: 'Ignored a tool call with malformed JSON arguments.' }; }
  } else if (raw.arguments && typeof raw.arguments === 'object') inner = { ...raw.arguments };
  const name = raw.tool || raw.name || raw.type || inner.tool || inner.name;
  if (!name || typeof name !== 'string') return { tool: null, warning: 'Ignored a tool call without a name.' };
  if (!KNOWN_TOOL_NAMES.has(name)) return { tool: null, warning: `Ignored unknown tool "${name}".` };
  const a = { ...inner };
  delete a.tool; delete a.name; delete a.type; delete a.args; delete a.arguments;

  const args = {};
  const put = (key, value) => { if (value !== null && value !== undefined) args[key] = value; };

  if (name === 'import_audio_to_track') {
    put('file_id', str(a.file_id ?? a.fileId, 80));
    put('track_name', str(a.track_name ?? a.trackName ?? a.label, 80));
    put('track_type', str(a.track_type ?? a.trackType ?? a.type, 20));
    if (!args.file_id) return { tool: null, warning: 'Ignored import_audio_to_track: missing file_id.' };
  } else if (name === 'adjust_track_mix') {
    put('track_id', str(a.track_id ?? a.trackId, 80));
    put('volume_db', num(a.volume_db ?? a.volumeDb));
    put('volume', num(a.volume));
    put('pan', num(a.pan));
    put('mute', bool(a.mute ?? a.muted));
    put('solo', bool(a.solo));
    put('armed', bool(a.armed));
    if (args.volume_db !== undefined) args.volume_db = Math.min(12, Math.max(-24, args.volume_db));
    if (args.volume !== undefined) args.volume = Math.min(100, Math.max(0, args.volume));
    if (args.pan !== undefined) args.pan = Math.min(50, Math.max(-50, args.pan));
    if (!args.track_id) return { tool: null, warning: 'Ignored adjust_track_mix: missing track_id.' };
    if (args.volume_db === undefined && args.volume === undefined && args.pan === undefined
      && args.mute === undefined && args.solo === undefined && args.armed === undefined) {
      return { tool: null, warning: 'Ignored adjust_track_mix: no mix fields given.' };
    }
  } else if (name === 'apply_fx_preset') {
    put('track_id', str(a.track_id ?? a.trackId, 80));
    put('preset', str(a.preset, 120));
    if (a.eq_settings && typeof a.eq_settings === 'object') args.eq_settings = a.eq_settings;
    if (a.eq && typeof a.eq === 'object') args.eq_settings = a.eq;
    if (a.compressor_settings && typeof a.compressor_settings === 'object') args.compressor_settings = a.compressor_settings;
    if (a.compressor && typeof a.compressor === 'object') args.compressor_settings = a.compressor;
    put('reverb_mix', num(a.reverb_mix ?? a.reverbMix));
    put('reverb_decay', num(a.reverb_decay ?? a.reverbDecay));
    put('delay_mix', num(a.delay_mix ?? a.delayMix));
    put('delay_time_ms', num(a.delay_time_ms ?? a.delayTimeMs ?? a.delay_time));
    put('delay_feedback', num(a.delay_feedback ?? a.delayFeedback));
    if (a.reverb && typeof a.reverb === 'object') args.reverb_settings = a.reverb;
    if (a.delay && typeof a.delay === 'object') args.delay_settings = a.delay;
    if (a.fx && typeof a.fx === 'object') args.fx = a.fx;
    // Extended plugins may also arrive as flat per-plugin objects.
    for (const key of ['gate', 'saturation', 'distortion', 'multiband', 'limiter', 'chorus', 'flanger', 'phaser', 'tremolo', 'autopan', 'ringmod', 'wah', 'pitch', 'bitcrush', 'imager']) {
      if (a[key] && typeof a[key] === 'object') {
        args.fx = { ...(args.fx || {}), [key]: a[key] };
      } else if (a[`${key}_settings`] && typeof a[`${key}_settings`] === 'object') {
        args.fx = { ...(args.fx || {}), [key]: a[`${key}_settings`] };
      }
    }
    if (!args.track_id) return { tool: null, warning: 'Ignored apply_fx_preset: missing track_id.' };
    const hasFx = args.preset || args.eq_settings || args.compressor_settings
      || args.reverb_mix !== undefined || args.delay_mix !== undefined
      || args.reverb_settings || args.delay_settings || args.fx;
    if (!hasFx) return { tool: null, warning: 'Ignored apply_fx_preset: no FX settings or preset given.' };
  } else if (name === 'align_and_sync') {
    put('vocal_track_id', str(a.vocal_track_id ?? a.vocalTrackId ?? a.track_id ?? a.trackId, 80));
    put('beat_track_id', str(a.beat_track_id ?? a.beatTrackId, 80));
    put('target_bpm', num(a.target_bpm ?? a.targetBpm ?? a.bpm));
    if (!args.vocal_track_id) return { tool: null, warning: 'Ignored align_and_sync: missing vocal_track_id.' };
  } else if (name === 'render_final_track') {
    const format = str(a.format, 10);
    args.format = ['wav', 'mp3', 'ogg', 'flac'].includes(format?.toLowerCase()) ? format.toLowerCase() : 'wav';
  }

  // Legacy tools keep their raw arguments (the legacy reducer validates them),
  // with track_id normalised from camelCase when present.
  if (LEGACY_TOOL_NAMES.includes(name)) {
    const trackId = str(a.track_id ?? a.trackId, 80);
    if (trackId) args.track_id = trackId;
    for (const [key, value] of Object.entries(a)) {
      if (key !== 'trackId') args[key] = value;
    }
  }

  return { tool: name, args };
}

export function normalizeToolCalls(rawCalls = []) {
  const calls = [];
  const warnings = [];
  for (const raw of rawCalls) {
    const normalized = normalizeToolCall(raw);
    if (normalized.tool) calls.push(normalized);
    else if (normalized.warning) warnings.push(normalized.warning);
  }
  return { calls: calls.slice(0, 8), warnings };
}
