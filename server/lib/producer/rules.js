import {
  composeFxFromPrompt,
  detectIntents,
  findTrackByRole,
  findTrackForPrompt,
} from './knowledge.js';

const call = (tool, args) => ({ tool, args });

const guessFileKind = (file) => {
  const hay = `${file?.originalName || ''} ${file?.name || ''} ${file?.kind || ''}`.toLowerCase();
  if (/vocal|vox|voice|lead/.test(hay)) return 'vocal';
  if (/beat|instrumental|backing|accompaniment/.test(hay)) return 'beat';
  return file?.kind === 'vocal' ? 'vocal' : 'audio';
};

/**
 * Deterministic producer planner: prompt → ordered producer tool calls.
 *
 * Order is musical: import new audio first, then tempo-sync, then FX, then
 * mix levels (sidechain duck lives here), then render last. Runs identically
 * with no LLM configured and as the fallback when a provider fails.
 */
export function rulesProducer(prompt, project, context = {}) {
  const text = String(prompt || '').toLowerCase();
  const intents = detectIntents(text);
  const calls = [];
  const files = Array.isArray(context.files) ? context.files : [];
  const bpm = Number(project?.transport?.bpm) || 120;

  // 1) Import any uploaded files the prompt/context brings in. When the
  //    prompt gives no explicit pairing, infer vocal vs beat from filenames.
  const vocalFile = files.find((file) => guessFileKind(file) === 'vocal');
  const beatFile = files.find((file) => guessFileKind(file) === 'beat');
  const importedNames = new Map(); // kind -> track_name it will land on
  for (const file of files) {
    const kind = guessFileKind(file);
    const nameMatch = text.match(/call (?:it|the track) ["']?([\w\s-]{2,40})["']?/);
    const trackName = nameMatch?.[1]?.trim()
      || (kind === 'vocal' ? 'Lead Vocal' : kind === 'beat' ? 'Beat' : undefined)
      || undefined;
    calls.push(call('import_audio_to_track', {
      file_id: String(file.file_id || file.id || ''),
      ...(trackName ? { track_name: trackName } : {}),
      track_type: kind,
    }));
    if (trackName) importedNames.set(kind, trackName);
  }

  // Resolve roles against the *planned* project (imports may create tracks).
  const plannedName = (role) => importedNames.get(role);
  const roleTrack = (role) => {
    const name = plannedName(role);
    if (name) return { id: name, name }; // name alias resolved by the executor
    return findTrackByRole(project, role);
  };
  const vocalTrack = roleTrack('vocal') || findTrackForPrompt(project, text);
  const beatTrack = roleTrack('beat') || findTrackByRole(project, 'beat', { excludeId: vocalTrack?.id });
  // FX/mute/solo target = the track the prompt actually names (role/name),
  // falling back to the lead vocal, then the selected/first track.
  const targetTrack = findTrackForPrompt(project, text) || vocalTrack || project?.tracks?.[0] || null;

  const mentionsBeat = /beat|instrumental|backing|over (?:the|this|that)\b/.test(text);
  const wantsMixOverBeat = intents.cleanMix && (mentionsBeat || /over/.test(text) || beatTrack);

  // 2) Tempo: explicit BPM, or sync vocals to the beat track.
  const explicitBpm = intents.bpm ? Number(intents.bpm) : null;
  const wantsSync = intents.sync || (wantsMixOverBeat && vocalTrack && beatTrack && /\bbeat\b/.test(text));
  if (wantsSync && vocalTrack) {
    calls.push(call('align_and_sync', {
      vocal_track_id: vocalTrack.id,
      ...(beatTrack ? { beat_track_id: beatTrack.id } : {}),
      ...(explicitBpm ? { target_bpm: explicitBpm } : {}),
    }));
  } else if (explicitBpm && !wantsSync) {
    // Bare tempo change keeps the legacy action (existing clients/tests).
    calls.push(call('set_bpm', { bpm: explicitBpm }));
  }

  // 3) FX preset on the vocal/lead (or the prompt's target track).
  const composed = composeFxFromPrompt(text, {
    bpm: explicitBpm || bpm,
    currentFx: targetTrack?.fx || null,
  });
  const fxPatches = composed.patches;
  const hasFxIntent = Object.keys(fxPatches).length > 0;
  const fxTarget = targetTrack;
  if (hasFxIntent && fxTarget) {
    const args = { track_id: fxTarget.id };
    if (composed.presetNames.length) args.preset = composed.presetNames.join(' ');
    if (fxPatches.eq) args.eq_settings = fxPatches.eq;
    if (fxPatches.compressor) args.compressor_settings = fxPatches.compressor;
    if (fxPatches.reverb) {
      if (fxPatches.reverb.mix !== undefined) args.reverb_mix = fxPatches.reverb.mix;
      if (fxPatches.reverb.decay !== undefined) args.reverb_decay = fxPatches.reverb.decay;
      if (fxPatches.reverb.on === false) args.reverb_mix = 0;
    }
    if (fxPatches.delay) {
      if (fxPatches.delay.mix !== undefined) args.delay_mix = fxPatches.delay.mix;
      if (fxPatches.delay.time !== undefined) args.delay_time_ms = fxPatches.delay.time;
      if (fxPatches.delay.feedback !== undefined) args.delay_feedback = fxPatches.delay.feedback;
      if (fxPatches.delay.on === false) args.delay_mix = 0;
    }
    // Extended BandLab-style plugin patches ride along in the generic fx map
    // (expandFxPreset in the executor clamps/enables each one).
    const extendedFx = {};
    for (const key of [
      'gate', 'saturation', 'distortion', 'multiband', 'limiter', 'chorus', 'flanger',
      'phaser', 'tremolo', 'autopan', 'ringmod', 'wah', 'pitch', 'bitcrush', 'imager',
    ]) {
      if (fxPatches[key]) extendedFx[key] = fxPatches[key];
    }
    if (Object.keys(extendedFx).length) args.fx = extendedFx;
    calls.push(call('apply_fx_preset', args));
  } else if (/reverb/.test(text) && fxTarget) {
    calls.push(call('apply_fx_preset', {
      track_id: fxTarget.id,
      reverb_mix: fxTarget?.fx?.reverb?.mix ?? 18,
    }));
  }

  // Punch on drums/beat when asked ("punchy drums", "slam the beat").
  if (intents.punch && beatTrack && beatTrack !== fxTarget) {
    calls.push(call('apply_fx_preset', { track_id: beatTrack.id, preset: 'punch_drums' }));
  }

  // 4) Mix balance: lead forward over the beat; sidechain duck on the beat.
  const mixAdjustments = [];
  if (intents.sidechain && beatTrack) {
    calls.push(call('apply_fx_preset', { track_id: beatTrack.id, preset: 'sidechain_kick' }));
    mixAdjustments.push({ track_id: beatTrack.id, volume_db: -2 });
  }
  if (wantsMixOverBeat || intents.cleanMix) {
    if (vocalTrack) mixAdjustments.push({ track_id: vocalTrack.id, volume_db: 2, pan: 0 });
    if (beatTrack && beatTrack.id !== vocalTrack?.id && !intents.sidechain) {
      mixAdjustments.push({ track_id: beatTrack.id, volume_db: -1.5 });
    }
  }
  if (intents.louder && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, volume_db: 3 });
  if (intents.quieter && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, volume_db: -3 });
  const volumeMatch = text.match(/(?:volume|level|fader)\s*(?:to|=|at|:)?\s*(\d{1,3})/);
  if (volumeMatch && targetTrack) {
    mixAdjustments.push({ track_id: targetTrack.id, volume: Number(volumeMatch[1]) });
  }
  const panMatch = text.match(/pan\s*(?:to|=|at|:)?\s*(-?\d{1,2})/);
  if (panMatch && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, pan: Number(panMatch[1]) });
  if (intents.mute && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, mute: true });
  else if (/unmute/.test(text) && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, mute: false });
  if (intents.solo && targetTrack) mixAdjustments.push({ track_id: targetTrack.id, solo: true });
  for (const adj of mixAdjustments) calls.push(call('adjust_track_mix', adj));

  // Loop convenience (legacy action, still supported by the executor).
  if (/loop/.test(text) && /bar/.test(text)) {
    const bars = Number((text.match(/(\d{1,2})\s*bar/) || [])[1] || 4);
    calls.push(call('set_loop', { enabled: true, start: 0, end: Math.min(256, bars * 4) }));
  }

  // 5) Render last, only when asked.
  if (intents.render) {
    const format = (text.match(/\b(wav|mp3|ogg|flac)\b/) || [])[1] || 'wav';
    calls.push(call('render_final_track', { format }));
  }

  // Nothing musical matched: a bare "add reverb" style request on the
  // selected track was handled above; otherwise answer without changes.
  if (calls.length === 0) {
    return { calls: [call('noop', { reason: 'No production change was requested.' })], intents };
  }
  return { calls: calls.slice(0, 8), intents };
}
