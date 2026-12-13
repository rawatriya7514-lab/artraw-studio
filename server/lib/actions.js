import crypto from 'node:crypto';

const TRACK_COLORS = ['#FF6B4A', '#FFB454', '#34D399', '#38BDF8', '#A78BFA', '#F472B6', '#FACC15', '#2DD4BF'];
const MAX_ACTIONS = 20;
const EFFECTS = ['eq', 'compressor', 'reverb', 'delay'];

const EFFECT_PARAMS = {
  eq: { low: [-12, 12], mid: [-12, 12], high: [-12, 12] },
  compressor: { threshold: [-60, 0], ratio: [1, 20] },
  reverb: { mix: [0, 100], decay: [0.2, 10] },
  delay: { time: [20, 1000], feedback: [0, 90] },
};

const num = (value, min, max) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(max, Math.max(min, parsed));
};

const bool = (value) => (typeof value === 'boolean' ? value : null);
const text = (value, max = 80) => {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return clean || null;
};

const clone = (value) => structuredClone(value);
const newId = (prefix) => `${prefix}-${crypto.randomUUID()}`;

const defaultFx = () => ({
  eq: { on: true, low: 0, mid: 0, high: 0 },
  compressor: { on: true, threshold: -20, ratio: 3 },
  reverb: { on: false, mix: 18, decay: 2.4 },
  delay: { on: false, time: 280, feedback: 28 },
});

const findTrack = (project, id) => (project.tracks || []).find((track) => track.id === id);
const findClip = (project, id) => (project.clips || []).find((clip) => clip.id === id);

export function compactProject(project = {}) {
  const transport = project.transport || {};
  const tracks = (Array.isArray(project.tracks) ? project.tracks : []).slice(0, 64).map((track) => ({
    id: track.id,
    name: track.name,
    type: track.type,
    volume: track.volume,
    pan: track.pan,
    muted: Boolean(track.muted),
    solo: Boolean(track.solo),
    armed: Boolean(track.armed),
    fx: Object.fromEntries(
      EFFECTS.map((key) => {
        const fx = track.fx?.[key] || {};
        const params = {};
        for (const name of Object.keys(EFFECT_PARAMS[key])) params[name] = fx[name];
        return [key, { on: Boolean(fx.on), ...params }];
      }),
    ),
  }));

  const allClips = Array.isArray(project.clips) ? project.clips : [];
  let limit = 240;
  const build = (count) =>
    allClips.slice(0, count).map((clip) => ({
      id: clip.id,
      trackId: clip.trackId,
      name: clip.name,
      start: clip.start,
      length: clip.length,
      offset: clip.offset,
      kind: clip.kind,
    }));

  let clips = build(limit);
  let payload = {
    transport: {
      bpm: transport.bpm,
      timeSignature: transport.timeSignature,
      master: transport.master,
      loop: Boolean(transport.loop),
      loopStart: transport.loopStart,
      loopEnd: transport.loopEnd,
    },
    playhead: project.playhead,
    selectedTrackId: project.selectedTrackId,
    selectedClipId: project.selectedClipId,
    tracks,
    clips,
    clipCount: allClips.length,
  };

  while (JSON.stringify(payload).length > 46000 && limit > 40) {
    limit = Math.floor(limit / 2);
    clips = build(limit);
    payload = { ...payload, clips, truncated: true };
  }

  return payload;
}

export function applyActions(project, rawActions = []) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('project must be an object');
  }
  const next = clone(project);
  next.tracks = Array.isArray(next.tracks) ? next.tracks : [];
  next.clips = Array.isArray(next.clips) ? next.clips : [];
  next.transport = { ...(next.transport || {}) };

  const applied = [];
  const warnings = [];

  for (const raw of rawActions.slice(0, MAX_ACTIONS)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = raw.type || raw.name;
    const action = { ...raw };
    delete action.type;
    delete action.name;

    if (name === 'set_bpm') {
      const bpm = num(action.bpm, 40, 300);
      if (bpm === null) {
        warnings.push('Ignored set_bpm: invalid BPM.');
        continue;
      }
      next.transport.bpm = Math.round(bpm * 10) / 10;
      applied.push({ type: name, bpm: next.transport.bpm });
      continue;
    }

    if (name === 'set_master') {
      const value = num(action.value ?? action.master, 0, 100);
      if (value === null) continue;
      next.transport.master = Math.round(value);
      applied.push({ type: name, value: next.transport.master });
      continue;
    }

    if (name === 'set_loop') {
      let start = num(action.start, 0, 4096);
      let end = num(action.end, 0, 4096);
      if (start === null || end === null) {
        warnings.push('Ignored set_loop: invalid start or end.');
        continue;
      }
      if (end <= start) end = start + 4;
      next.transport.loop = bool(action.enabled) ?? true;
      next.transport.loopStart = start;
      next.transport.loopEnd = end;
      applied.push({ type: name, enabled: next.transport.loop, start, end });
      continue;
    }

    if (name === 'add_track') {
      const type = action.type === 'midi' ? 'midi' : 'audio';
      const label = text(action.label ?? action.trackName, 60) || (type === 'midi' ? 'MIDI' : 'Audio');
      const count = next.tracks.filter((track) => track.type === type).length + 1;
      const track = {
        id: newId('trk'),
        name: `${label} ${count}`,
        type,
        color: TRACK_COLORS[next.tracks.length % TRACK_COLORS.length],
        muted: false,
        solo: false,
        armed: false,
        volume: 78,
        pan: 0,
        fx: defaultFx(),
      };
      next.tracks.push(track);
      next.selectedTrackId = track.id;
      applied.push({ type: name, trackId: track.id, trackName: track.name });
      continue;
    }

    if (name === 'update_track' || name === 'remove_track') {
      const track = findTrack(next, action.track_id ?? action.trackId);
      if (!track) {
        warnings.push(`Ignored ${name}: unknown track.`);
        continue;
      }
      if (name === 'remove_track') {
        next.tracks = next.tracks.filter((item) => item.id !== track.id);
        next.clips = next.clips.filter((clip) => clip.trackId !== track.id);
        if (next.selectedTrackId === track.id) next.selectedTrackId = next.tracks[0]?.id ?? null;
        applied.push({ type: name, trackId: track.id });
        continue;
      }
      const patch = {};
      const rename = text(action.new_name ?? action.newName, 60);
      if (rename) patch.name = rename;
      const volume = num(action.volume, 0, 100);
      if (volume !== null) patch.volume = volume;
      const pan = num(action.pan, -50, 50);
      if (pan !== null) patch.pan = pan;
      for (const key of ['muted', 'solo', 'armed']) {
        const value = bool(action[key]);
        if (value !== null) patch[key] = value;
      }
      if (Object.keys(patch).length === 0) {
        warnings.push('Ignored update_track: no supported fields.');
        continue;
      }
      Object.assign(track, patch);
      applied.push({ type: name, trackId: track.id, ...patch });
      continue;
    }

    if (name === 'set_effect') {
      const track = findTrack(next, action.track_id ?? action.trackId);
      const effect = action.effect;
      if (!track || !EFFECTS.includes(effect)) {
        warnings.push('Ignored set_effect: unknown track or effect.');
        continue;
      }
      track.fx = track.fx || {};
      track.fx[effect] = { ...(track.fx[effect] || {}) };
      const enabled = typeof action.enabled === 'boolean' ? action.enabled : true;
      track.fx[effect].on = enabled;
      const params = action.params && typeof action.params === 'object' ? action.params : action;
      const changed = {};
      for (const [key, [min, max]] of Object.entries(EFFECT_PARAMS[effect])) {
        const value = num(params[key], min, max);
        if (value !== null) {
          track.fx[effect][key] = value;
          changed[key] = value;
        }
      }
      applied.push({ type: name, trackId: track.id, effect, enabled, ...changed });
      continue;
    }

    if (name === 'auto_mix') {
      const requested = action.track_id ?? action.trackId;
      const track =
        (requested ? findTrack(next, requested) : null) ||
        next.tracks.find((item) => /vox|vocal|lead|harm/i.test(item.name || '')) ||
        next.tracks[0];
      if (!track) {
        warnings.push('Ignored auto_mix: no tracks.');
        continue;
      }
      track.fx = track.fx || {};
      track.fx.eq = { ...(track.fx.eq || {}), on: true, low: -1.5, mid: 2, high: 1.5 };
      track.fx.compressor = { ...(track.fx.compressor || {}), on: true, threshold: -22, ratio: 3.5 };
      track.fx.reverb = { ...(track.fx.reverb || {}), on: true, mix: 16, decay: 2.7 };
      track.volume = Math.max(Number(track.volume) || 0, 82);
      track.pan = 0;
      applied.push({ type: name, trackId: track.id, trackName: track.name });
      continue;
    }

    if (name === 'add_clip') {
      const track = findTrack(next, action.track_id ?? action.trackId);
      if (!track) {
        warnings.push('Ignored add_clip: unknown track.');
        continue;
      }
      const start = num(action.start, 0, 8192) ?? 0;
      const length = num(action.length, 0.25, 512) ?? 8;
      const clip = {
        id: newId('clip'),
        trackId: track.id,
        name: text(action.clip_name ?? action.clipName, 60) || 'AI Clip',
        start: Math.round(start * 100) / 100,
        length: Math.round(length * 100) / 100,
        offset: 0,
        sourceLength: length,
        kind: track.type === 'midi' ? 'midi' : 'audio',
        seed: Math.floor(Math.random() * 900000) + 1000,
        peaks: null,
        bufferId: null,
        hasAudio: false,
      };
      next.clips.push(clip);
      next.selectedClipId = clip.id;
      applied.push({ type: name, clipId: clip.id, trackId: track.id });
      continue;
    }

    if (name === 'move_clip' || name === 'trim_clip' || name === 'delete_clip') {
      const clip = findClip(next, action.clip_id ?? action.clipId);
      if (!clip) {
        warnings.push(`Ignored ${name}: unknown clip.`);
        continue;
      }
      if (name === 'delete_clip') {
        next.clips = next.clips.filter((item) => item.id !== clip.id);
        if (next.selectedClipId === clip.id) next.selectedClipId = null;
        applied.push({ type: name, clipId: clip.id });
        continue;
      }
      if (name === 'move_clip') {
        const start = num(action.start, 0, 8192);
        const targetTrack = action.track_id ? findTrack(next, action.track_id) : null;
        if (start === null && !targetTrack) {
          warnings.push('Ignored move_clip: no start or target track.');
          continue;
        }
        if (start !== null) clip.start = Math.round(start * 100) / 100;
        if (targetTrack) clip.trackId = targetTrack.id;
        applied.push({ type: name, clipId: clip.id, start: clip.start, trackId: clip.trackId });
        continue;
      }
      const length = num(action.length, 0.25, 512);
      if (length === null) {
        warnings.push('Ignored trim_clip: invalid length.');
        continue;
      }
      clip.length = Math.round(length * 100) / 100;
      clip.sourceLength = Math.max(Number(clip.sourceLength) || 0, clip.length);
      applied.push({ type: name, clipId: clip.id, length: clip.length });
      continue;
    }

    if (name === 'duplicate_clip') {
      const clip = findClip(next, action.clip_id ?? action.clipId);
      if (!clip) {
        warnings.push('Ignored duplicate_clip: unknown clip.');
        continue;
      }
      const copy = {
        ...clone(clip),
        id: newId('clip'),
        name: `${clip.name || 'Clip'} copy`,
        start: Math.round((Number(clip.start) + Number(clip.length)) * 100) / 100,
      };
      next.clips.push(copy);
      applied.push({ type: name, clipId: copy.id, sourceClipId: clip.id });
      continue;
    }

    if (name !== 'noop') warnings.push(`Ignored unknown action "${name}".`);
  }

  return { project: next, actions: applied, warnings };
}

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'set_bpm',
      description: 'Set the project tempo in BPM.',
      parameters: {
        type: 'object',
        properties: { bpm: { type: 'number', minimum: 40, maximum: 300 } },
        required: ['bpm'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_master',
      description: 'Set the master fader (0-100).',
      parameters: {
        type: 'object',
        properties: { value: { type: 'number', minimum: 0, maximum: 100 } },
        required: ['value'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_loop',
      description: 'Enable or disable the loop region, in beats.',
      parameters: {
        type: 'object',
        properties: {
          enabled: { type: 'boolean' },
          start: { type: 'number', minimum: 0 },
          end: { type: 'number', minimum: 0 },
        },
        required: ['enabled', 'start', 'end'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_track',
      description: 'Add an audio or MIDI track. Use a short descriptive label.',
      parameters: {
        type: 'object',
        properties: {
          label: { type: 'string', maxLength: 60 },
          type: { type: 'string', enum: ['audio', 'midi'] },
        },
        required: ['label', 'type'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_track',
      description: 'Rename or mix an existing track. Use only ids from the project.',
      parameters: {
        type: 'object',
        properties: {
          track_id: { type: 'string' },
          new_name: { type: 'string', maxLength: 60 },
          volume: { type: 'number', minimum: 0, maximum: 100 },
          pan: { type: 'number', minimum: -50, maximum: 50 },
          muted: { type: 'boolean' },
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
      name: 'set_effect',
      description:
        'Turn an effect on/off and set its parameters. EQ: low/mid/high dB. Compressor: threshold dB, ratio. Reverb: mix %, decay s. Delay: time ms, feedback %.',
      parameters: {
        type: 'object',
        properties: {
          track_id: { type: 'string' },
          effect: { type: 'string', enum: EFFECTS },
          enabled: { type: 'boolean' },
          params: {
            type: 'object',
            properties: {
              low: { type: 'number' },
              mid: { type: 'number' },
              high: { type: 'number' },
              threshold: { type: 'number' },
              ratio: { type: 'number' },
              mix: { type: 'number' },
              decay: { type: 'number' },
              time: { type: 'number' },
              feedback: { type: 'number' },
            },
            additionalProperties: false,
          },
        },
        required: ['track_id', 'effect'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'auto_mix',
      description: 'Apply the vocal auto-mix preset (EQ, compression, plate reverb) to a track.',
      parameters: {
        type: 'object',
        properties: { track_id: { type: 'string' } },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_clip',
      description: 'Add an empty audio or MIDI clip to a track.',
      parameters: {
        type: 'object',
        properties: {
          track_id: { type: 'string' },
          clip_name: { type: 'string', maxLength: 60 },
          start: { type: 'number', minimum: 0 },
          length: { type: 'number', minimum: 0.25, maximum: 512 },
        },
        required: ['track_id', 'start', 'length'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'move_clip',
      description: 'Move a clip to a new start beat and optionally another track.',
      parameters: {
        type: 'object',
        properties: {
          clip_id: { type: 'string' },
          start: { type: 'number', minimum: 0 },
          track_id: { type: 'string' },
        },
        required: ['clip_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trim_clip',
      description: 'Set a clip length in beats.',
      parameters: {
        type: 'object',
        properties: {
          clip_id: { type: 'string' },
          length: { type: 'number', minimum: 0.25, maximum: 512 },
        },
        required: ['clip_id', 'length'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'duplicate_clip',
      description: 'Duplicate a clip directly after itself.',
      parameters: {
        type: 'object',
        properties: { clip_id: { type: 'string' } },
        required: ['clip_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_clip',
      description: 'Delete a clip by id.',
      parameters: {
        type: 'object',
        properties: { clip_id: { type: 'string' } },
        required: ['clip_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'noop',
      description: 'Use when the user asks a question or no project change is needed.',
      parameters: {
        type: 'object',
        properties: { reason: { type: 'string', maxLength: 200 } },
        required: ['reason'],
        additionalProperties: false,
      },
    },
  },
];
