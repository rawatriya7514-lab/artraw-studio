const trackFor = (project, prompt) => {
  const lower = prompt.toLowerCase();
  const tracks = project?.tracks || [];
  const direct = tracks.find((track) => track.name && lower.includes(String(track.name).toLowerCase()));
  if (direct) return direct;
  const patterns = [
    [/vocal|vox|lead|harmon/i, /vox|vocal|lead|harmon/i],
    [/drum|kit|percussion|beat/i, /drum|kit|percussion|beat/i],
    [/bass/i, /bass/i],
    [/key|piano|synth/i, /key|piano|synth/i],
  ];
  for (const [needle, target] of patterns) {
    if (needle.test(lower)) return tracks.find((track) => target.test(String(track.name)));
  }
  return null;
};

const actionReply = (actions, project) => {
  const parts = [];
  for (const action of actions) {
    if (action.type === 'set_bpm') parts.push(`tempo ${action.bpm} BPM`);
    else if (action.type === 'set_master') parts.push(`master ${action.value}`);
    else if (action.type === 'set_loop') parts.push(`loop ${action.start}–${action.end} beats`);
    else if (action.type === 'add_track') parts.push(`added ${action.trackName}`);
    else if (action.type === 'update_track') parts.push('track updated');
    else if (action.type === 'set_effect') parts.push(`${action.effect} on`);
    else if (action.type === 'auto_mix') parts.push(`auto-mixed ${action.trackName}`);
    else if (action.type === 'add_clip') parts.push('clip added');
    else if (action.type === 'move_clip') parts.push('clip moved');
    else if (action.type === 'trim_clip') parts.push('clip trimmed');
    else if (action.type === 'duplicate_clip') parts.push('clip duplicated');
    else if (action.type === 'delete_clip') parts.push('clip deleted');
  }
  return parts.length ? `Done — ${parts.join(', ')}.` : 'No project change needed.';
};

/**
 * Small deterministic fallback so the agent endpoint still works without an
 * API key or when every free provider is rate-limited.
 */
export function rulesAgent(prompt, project) {
  const lower = String(prompt || '').toLowerCase();
  const actions = [];
  const track = trackFor(project, prompt);

  const bpmMatch = lower.match(/(\d{2,3})\s*bpm/) || lower.match(/bpm\s*(?:to|=|at|:)?\s*(\d{2,3})/);
  if (bpmMatch) {
    const bpm = Number(bpmMatch[1]);
    if (bpm >= 40 && bpm <= 300) actions.push({ type: 'set_bpm', bpm });
  }

  if (/auto.?mix|vocal chain|mix (the )?vocal/.test(lower)) {
    actions.push({ type: 'auto_mix', ...(track ? { track_id: track.id } : {}) });
  }

  const setEffect = (effect, patch = {}) => {
    if (!track) return;
    actions.push({ type: 'set_effect', track_id: track.id, effect, enabled: true, params: patch });
  };

  if (/reverb/.test(lower)) {
    if (/\b(off|bypass|remove|disable|kill)\b/.test(lower)) {
      if (track) actions.push({ type: 'set_effect', track_id: track.id, effect: 'reverb', enabled: false });
    } else {
      const current = Number(track?.fx?.reverb?.mix) || 18;
      setEffect('reverb', { mix: Math.min(65, /more|wetter|bigger/.test(lower) ? current + 10 : current) });
    }
  } else if (/delay|echo/.test(lower)) {
    if (/\b(off|bypass|remove|disable|kill)\b/.test(lower)) {
      if (track) actions.push({ type: 'set_effect', track_id: track.id, effect: 'delay', enabled: false });
    } else {
      setEffect('delay', { time: 280, feedback: 28 });
    }
  } else if (/compress|punch|glue/.test(lower)) {
    setEffect('compressor', { threshold: -22, ratio: 3.5 });
  }

  // Extended BandLab-style plugin suite.
  const pluginIntents = [
    [/chorus/, 'chorus', { rate: 1.2, depth: 45, mix: 40 }],
    [/flanger/, 'flanger', { rate: 0.35, depth: 55, feedback: 35, mix: 45 }],
    [/phaser/, 'phaser', { rate: 0.6, depth: 65, mix: 50 }],
    [/tremolo/, 'tremolo', { rate: 5, depth: 45 }],
    [/auto[- ]?pan/, 'autopan', { rate: 1.5, depth: 60 }],
    [/ring mod|robotic/, 'ringmod', { freq: 120, mix: 45 }],
    [/wah/, 'wah', { freq: 900, rate: 1.2, depth: 55, mix: 60 }],
    [/pitch shift|harmoni[sz]e/, 'pitch', { semitones: 3, mix: 50 }],
    [/bit ?crush|8-?bit/, 'bitcrush', { bits: 6, mix: 65 }],
    [/stereo (?:imager|widener|wid?n)|wider stereo/, 'imager', { width: 130 }],
    [/distort|fuzz|overdrive/, 'distortion', { drive: 38, tone: 4500, mix: 50 }],
    [/saturat/, 'saturation', { drive: 30, tone: 7000, mix: 50 }],
    [/gate/, 'gate', { threshold: -42 }],
    [/limiter|maximi[sz]e/, 'limiter', { ceiling: -1 }],
    [/multiband/, 'multiband', { threshold: -20, ratio: 3 }],
  ];
  for (const [pattern, effect, params] of pluginIntents) {
    if (pattern.test(lower)) setEffect(effect, params);
  }

  if (track && /\b(mute|silence)\b/.test(lower)) {
    actions.push({ type: 'update_track', track_id: track.id, muted: true });
  } else if (track && /unmute/.test(lower)) {
    actions.push({ type: 'update_track', track_id: track.id, muted: false });
  }
  if (track && /\bsolo\b/.test(lower) && !/unsolo/.test(lower)) {
    actions.push({ type: 'update_track', track_id: track.id, solo: true });
  }

  const volumeMatch = lower.match(/volume\s*(?:to|=|at|:)?\s*(\d{1,3})/);
  if (track && volumeMatch) {
    actions.push({ type: 'update_track', track_id: track.id, volume: Number(volumeMatch[1]) });
  }

  if (/loop/.test(lower) && /bar/.test(lower)) {
    const bars = Number((lower.match(/(\d{1,2})\s*bar/) || [])[1] || 4);
    actions.push({ type: 'set_loop', enabled: true, start: 0, end: Math.min(256, bars * 4) });
  } else if (/loop/.test(lower) && /\boff\b/.test(lower)) {
    actions.push({ type: 'set_loop', enabled: false, start: 0, end: 16 });
  }

  if (/add (?:an? )?(audio|midi)? ?track/.test(lower) && actions.length === 0) {
    const type = /midi/.test(lower) ? 'midi' : 'audio';
    actions.push({ type: 'add_track', label: type === 'midi' ? 'AI MIDI' : 'AI Audio', type });
  }

  return {
    actions: actions.slice(0, 20),
    reply: actionReply(actions, project),
  };
}
