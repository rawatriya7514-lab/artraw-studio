/**
 * Lossless(ish) mapping between the frontend DAW project shape
 * (src/store/useDawStore.js — beats, `fx`, `muted/solo`, per-clip `peaks`)
 * and the relational shape (Projects/Tracks/AudioClips rows, seconds).
 *
 * A "snapshot" is the single-JSON form of a whole project. It is what gets
 * stored in Projects.snapshot_json, what AgentHistory keeps for undo, and
 * what GET /api/db/projects/:id/snapshot returns.
 */

export const SNAPSHOT_VERSION = 1;
export const TRACK_TYPES = ['audio', 'midi', 'vocal', 'instrumental', 'beat'];

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const round3 = (value) => Math.round(value * 1000) / 1000;

export const beatsToSeconds = (beats, bpm) => round3((num(beats, 0) * 60) / (num(bpm, 120) || 120));
export const secondsToBeats = (seconds, bpm) => round3((num(seconds, 0) * num(bpm, 120)) / 60);

/** Mirrors createFxChain() in the frontend store so partial fx round-trips. */
export function normalizeFx(fx = {}) {
  const src = fx && typeof fx === 'object' ? fx : {};
  return {
    eq: { on: true, low: 0, mid: 0, presence: 0, high: 0, air: 0, ...(src.eq || {}) },
    gate: { on: false, threshold: -42, ...(src.gate || {}) },
    saturation: { on: false, drive: 18, tone: 7000, mix: 50, ...(src.saturation || {}) },
    distortion: { on: false, drive: 35, tone: 4500, mix: 50, ...(src.distortion || {}) },
    multiband: { on: false, threshold: -20, ratio: 3, ...(src.multiband || {}) },
    compressor: { on: true, threshold: -20, ratio: 3, ...(src.compressor || {}) },
    limiter: { on: false, ceiling: -1, ...(src.limiter || {}) },
    chorus: { on: false, rate: 1.2, depth: 45, mix: 40, ...(src.chorus || {}) },
    flanger: { on: false, rate: 0.35, depth: 55, feedback: 35, mix: 45, ...(src.flanger || {}) },
    phaser: { on: false, rate: 0.6, depth: 65, mix: 50, ...(src.phaser || {}) },
    tremolo: { on: false, rate: 5, depth: 45, ...(src.tremolo || {}) },
    autopan: { on: false, rate: 1.5, depth: 60, ...(src.autopan || {}) },
    ringmod: { on: false, freq: 120, mix: 45, ...(src.ringmod || {}) },
    wah: { on: false, freq: 900, rate: 1.2, depth: 55, mix: 60, ...(src.wah || {}) },
    pitch: { on: false, semitones: 3, mix: 50, ...(src.pitch || {}) },
    bitcrush: { on: false, bits: 8, mix: 70, ...(src.bitcrush || {}) },
    imager: { on: false, width: 100, ...(src.imager || {}) },
    reverb: { on: false, mix: 18, decay: 2.4, ...(src.reverb || {}) },
    delay: { on: false, time: 280, feedback: 28, ...(src.delay || {}) },
  };
}

const normalizePeaks = (peaks) =>
  Array.isArray(peaks) && peaks.every((p) => Number.isFinite(Number(p)))
    ? peaks.map(Number)
    : null;

/** Frontend project JSON → single JSON snapshot (plain object). */
export function serializeProject(project, { title = 'Untitled Project', userId = null } = {}) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('project must be an object');
  }
  const t = project.transport || {};
  const bpm = num(t.bpm, 120) || 120;
  const tracks = (Array.isArray(project.tracks) ? project.tracks : []).map((track, i) => ({
    clientId: String(track.id || `trk-${i + 1}`),
    name: String(track.name || `Track ${i + 1}`).slice(0, 200),
    type: TRACK_TYPES.includes(track.type) ? track.type : 'audio',
    color: track.color || null,
    orderIndex: i,
    volume: num(track.volume, 78),
    pan: num(track.pan, 0),
    muted: Boolean(track.muted),
    solo: Boolean(track.solo),
    armed: Boolean(track.armed),
    fx: normalizeFx(track.fx),
  }));
  const byClientId = new Map(tracks.map((track) => [track.clientId, track]));

  const clips = (Array.isArray(project.clips) ? project.clips : [])
    .filter((clip) => clip && byClientId.has(String(clip.trackId)))
    .map((clip, i) => {
      const track = byClientId.get(String(clip.trackId));
      const startBeats = Math.max(0, num(clip.start, 0));
      const lengthBeats = Math.max(0, num(clip.length, 0));
      const offsetBeats = Math.max(0, num(clip.offset, 0));
      return {
        clientId: String(clip.id || `clip-${i + 1}`),
        trackClientId: track.clientId,
        name: String(clip.name || 'Clip').slice(0, 200),
        fileUrl: clip.fileUrl || clip.url || null,
        kind: clip.kind || (track.type === 'midi' ? 'midi' : 'audio'),
        seed: clip.seed === undefined ? null : Number(clip.seed),
        sourceBpm: clip.sourceBpm ? num(clip.sourceBpm, bpm) : null,
        startBeats,
        lengthBeats,
        offsetBeats,
        sourceLengthBeats: Math.max(lengthBeats, num(clip.sourceLength, lengthBeats)),
        startSeconds: beatsToSeconds(startBeats, bpm),
        offsetSeconds: beatsToSeconds(offsetBeats, bpm),
        durationSeconds: beatsToSeconds(lengthBeats, bpm),
        peaks: normalizePeaks(clip.peaks),
        notes: Array.isArray(clip.notes) ? clip.notes.map((n) => ({
          pitch: Math.round(num(n.pitch, 60)),
          step: Math.round(num(n.step ?? n.startStep ?? 0, 0)),
          duration: Math.round(num(n.duration ?? 1, 1)),
          velocity: Math.round(Math.min(127, Math.max(1, num(n.velocity ?? 100, 100)))),
        })) : undefined,
      };
    });

  return {
    version: SNAPSHOT_VERSION,
    kind: 'artraw-project',
    title: String(title || 'Untitled Project').slice(0, 200),
    userId: userId === null || userId === undefined ? null : Number(userId),
    bpm,
    timeSignature: String(t.timeSignature || '4/4'),
    masterVolume: num(t.master, 82),
    transport: {
      loop: Boolean(t.loop),
      loopStart: num(t.loopStart, 0),
      loopEnd: num(t.loopEnd, 16),
    },
    playhead: num(project.playhead, 0),
    snap: project.snap || null,
    zoom: project.zoom === undefined ? null : num(project.zoom, 24),
    selectedTrackId: project.selectedTrackId || tracks[0]?.clientId || null,
    selectedClipId: project.selectedClipId || null,
    tracks,
    clips,
    ...(project.seqPattern && typeof project.seqPattern === 'object' ? { seqPattern: project.seqPattern } : {}),
    ...(project.seqVelocities && typeof project.seqVelocities === 'object' ? { seqVelocities: project.seqVelocities } : {}),
    ...(project.keyScale ? { keyScale: String(project.keyScale).slice(0, 40) } : {}),
    // Producer-agent project metadata (sidechain routing record, pending
    // render request) rides along so sqlite round-trips stay lossless.
    ...(project.sidechain && typeof project.sidechain === 'object' ? { sidechain: project.sidechain } : {}),
    ...(project.renderRequest && typeof project.renderRequest === 'object'
      ? { renderRequest: project.renderRequest }
      : {}),
  };
}

/** Single JSON snapshot → frontend project JSON (store shape). */
export function snapshotToProject(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('snapshot must be an object');
  const bpm = num(snapshot.bpm, 120) || 120;
  const tracks = (snapshot.tracks || []).map((track) => ({
    id: track.clientId,
    name: track.name,
    type: track.type,
    color: track.color || undefined,
    volume: track.volume,
    pan: track.pan,
    muted: Boolean(track.muted),
    solo: Boolean(track.solo),
    armed: Boolean(track.armed),
    fx: normalizeFx(track.fx),
  }));
  const clips = (snapshot.clips || []).map((clip) => ({
    id: clip.clientId,
    trackId: clip.trackClientId,
    name: clip.name,
    start: clip.startBeats,
    length: clip.lengthBeats,
    offset: clip.offsetBeats,
    sourceLength: clip.sourceLengthBeats,
    kind: clip.kind,
    seed: clip.seed ?? undefined,
    sourceBpm: clip.sourceBpm ?? undefined,
    fileUrl: clip.fileUrl || undefined,
    peaks: clip.peaks ?? null,
    notes: Array.isArray(clip.notes) ? clip.notes : undefined,
    bufferId: null,
    hasAudio: Boolean(clip.fileUrl),
  }));
  return {
    transport: {
      playing: false,
      recording: false,
      loop: Boolean(snapshot.transport?.loop),
      loopStart: num(snapshot.transport?.loopStart, 0),
      loopEnd: num(snapshot.transport?.loopEnd, 16),
      bpm,
      timeSignature: snapshot.timeSignature || '4/4',
      master: num(snapshot.masterVolume, 82),
    },
    playhead: num(snapshot.playhead, 0),
    snap: snapshot.snap || 'beat',
    zoom: snapshot.zoom ?? 24,
    selectedTrackId: snapshot.selectedTrackId || tracks[0]?.id || null,
    selectedClipId: snapshot.selectedClipId || null,
    tracks,
    clips,
    ...(snapshot.seqPattern && typeof snapshot.seqPattern === 'object' ? { seqPattern: snapshot.seqPattern } : {}),
    ...(snapshot.seqVelocities && typeof snapshot.seqVelocities === 'object' ? { seqVelocities: snapshot.seqVelocities } : {}),
    ...(snapshot.keyScale ? { keyScale: String(snapshot.keyScale).slice(0, 40) } : {}),
    ...(snapshot.sidechain && typeof snapshot.sidechain === 'object' ? { sidechain: snapshot.sidechain } : {}),
    ...(snapshot.renderRequest && typeof snapshot.renderRequest === 'object'
      ? { renderRequest: snapshot.renderRequest }
      : {}),
  };
}

/** Prisma row (project + tracks + clips included) → snapshot object. */
export function dbRowToSnapshot(row) {
  const extras = row.snapshotJson ? safeParse(row.snapshotJson) : null;
  const tracks = [...(row.tracks || [])]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((track) => ({
      clientId: track.clientId,
      name: track.name,
      type: track.type,
      color: track.color || null,
      orderIndex: track.orderIndex,
      volume: track.volume,
      pan: track.pan,
      muted: Boolean(track.isMuted),
      solo: Boolean(track.isSolo),
      armed: Boolean(track.isArmed),
      fx: normalizeFx(safeParse(track.fxChainJson) || {}),
    }));
  const extrasClipsById = new Map(
    (extras?.clips || []).map((c) => [String(c.clientId), c]),
  );
  const clips = (row.tracks || []).flatMap((track) =>
    (track.clips || []).map((clip) => {
      const extra = extrasClipsById.get(String(clip.clientId));
      return {
        clientId: clip.clientId,
        trackClientId: track.clientId,
        name: clip.name,
        fileUrl: clip.fileUrl || null,
        kind: clip.kind,
        seed: clip.seed ?? null,
        sourceBpm: clip.sourceBpm ?? null,
        startBeats: clip.startBeats,
        lengthBeats: clip.lengthBeats,
        offsetBeats: clip.offsetBeats,
        sourceLengthBeats: clip.sourceLengthBeats,
        startSeconds: clip.startTimeSeconds,
        offsetSeconds: clip.offsetSeconds,
        durationSeconds: clip.durationSeconds,
        peaks: clip.waveformPeaksJson ? normalizePeaks(safeParse(clip.waveformPeaksJson)) : null,
        ...(extra?.notes ? { notes: extra.notes } : {}),
      };
    }),
  );
  return {
    version: SNAPSHOT_VERSION,
    kind: 'artraw-project',
    title: row.title,
    userId: row.userId,
    bpm: row.bpm,
    timeSignature: row.timeSignature,
    masterVolume: row.masterVolume,
    // Column data wins; the snapshot_json extras fill the gaps.
    transport: extras?.transport || { loop: false, loopStart: 0, loopEnd: 16 },
    playhead: extras?.playhead ?? 0,
    snap: extras?.snap ?? null,
    zoom: extras?.zoom ?? null,
    selectedTrackId: extras?.selectedTrackId || tracks[0]?.clientId || null,
    selectedClipId: extras?.selectedClipId || null,
    tracks,
    clips,
    ...(extras?.seqPattern && typeof extras.seqPattern === 'object' ? { seqPattern: extras.seqPattern } : {}),
    ...(extras?.seqVelocities && typeof extras.seqVelocities === 'object' ? { seqVelocities: extras.seqVelocities } : {}),
    ...(extras?.keyScale ? { keyScale: String(extras.keyScale).slice(0, 40) } : {}),
    ...(extras?.sidechain && typeof extras.sidechain === 'object' ? { sidechain: extras.sidechain } : {}),
    ...(extras?.renderRequest && typeof extras.renderRequest === 'object'
      ? { renderRequest: extras.renderRequest }
      : {}),
  };
}

export const dbRowToProject = (row) => snapshotToProject(dbRowToSnapshot(row));

export function safeParse(text) {
  if (text === null || text === undefined) return null;
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
