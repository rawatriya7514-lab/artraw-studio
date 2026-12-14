import { useDawStore } from '../store/useDawStore';
import { apiUrl, getServerMode } from '../lib/serverSettings';

/**
 * Frontend half of the autonomous AI Music Producer.
 *
 * The backend inspects the project, plans ordered tool calls and executes
 * them against a validated project reducer. This client ships the live
 * session to `/api/agent/command`, applies the returned project without
 * dropping live audio buffers, performs a requested render through the
 * Audio Engine (`window.artraw.exportMix`), and keeps an undo point —
 * server snapshot in sqlite mode, local snapshot otherwise.
 */

let lastUndo = null;

export function projectPayload(state = useDawStore.getState()) {
  return {
    transport: state.transport,
    playhead: state.playhead,
    snap: state.snap,
    zoom: state.zoom,
    selectedTrackId: state.selectedTrackId,
    selectedClipId: state.selectedClipId,
    tracks: state.tracks,
    clips: state.clips,
  };
}

const clonePayload = (payload) => JSON.parse(JSON.stringify(payload));

/**
 * Applies a server-returned project over the live store. Server fields win,
 * except local-only audio state (`bufferId`, decoded buffers) which the
 * backend cannot know about.
 */
export function applyProducerProject(next) {
  if (!next || typeof next !== 'object') return;
  useDawStore.setState((state) => {
    const tracks = (next.tracks || state.tracks).map((track) => {
      const existing = state.tracks.find((item) => item.id === track.id);
      return existing ? { ...existing, ...track } : track;
    });
    const clips = (next.clips || state.clips).map((clip) => {
      const existing = state.clips.find((item) => item.id === clip.id);
      if (!existing) return clip;
      return {
        ...existing,
        ...clip,
        bufferId: existing.bufferId ?? clip.bufferId ?? null,
        hasAudio: existing.hasAudio || clip.hasAudio || Boolean(clip.fileUrl),
        peaks: clip.peaks ?? existing.peaks ?? null,
      };
    });
    return {
      transport: {
        ...state.transport,
        ...(next.transport || {}),
        playing: state.transport.playing,
        recording: false,
      },
      playhead: next.playhead ?? state.playhead,
      snap: next.snap ?? state.snap,
      zoom: next.zoom ?? state.zoom,
      selectedTrackId: next.selectedTrackId ?? state.selectedTrackId,
      selectedClipId: next.selectedClipId ?? state.selectedClipId,
      tracks,
      clips,
      ...(next.seqPattern ? { seqPattern: next.seqPattern } : {}),
      ...(next.keyScale !== undefined ? { keyScale: next.keyScale } : {}),
    };
  });
}

export function getLastUndo() {
  return lastUndo;
}

/**
 * Runs one producer prompt end-to-end. Throws on network/HTTP errors so the
 * caller can fall back to local quick actions.
 */
export async function runProducerCommand(prompt, { signal, executeRender = true, fileIds } = {}) {
  const endpoint = apiUrl('/api/agent/command');
  if (!endpoint) {
    // Offline-first APK mode: no server configured — fail fast so callers
    // use the built-in local producer responder instead of waiting on fetch.
    throw new Error('Offline mode: no server configured (Settings → Server).');
  }
  const before = clonePayload(projectPayload());
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      project: projectPayload(),
      ...(fileIds?.length ? { fileIds } : {}),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`Producer request failed (${res.status}).`);
  const data = await res.json();

  applyProducerProject(data.project);

  let rendered = false;
  if (executeRender && data.renderRequest && typeof window !== 'undefined' && window.artraw?.exportMix) {
    try {
      await window.artraw.exportMix({
        download: true,
        format: data.renderRequest.format || 'wav',
      });
      rendered = true;
    } catch {
      rendered = false; // the mix itself already applied; render is best-effort here
    }
  }

  lastUndo = data.undo?.available ? { before, undo: data.undo } : null;
  return { ...data, rendered };
}

/** Undoes the last producer edit (server snapshot when available). */
export async function undoLastProducerEdit() {
  if (!lastUndo) return false;
  const { before, undo } = lastUndo;
  try {
    if (undo?.mode === 'server_snapshot' && undo.endpoint) {
      const res = await fetch(apiUrl(undo.endpoint) || undo.endpoint, { method: 'POST' });
      if (!res.ok) throw new Error(`Undo failed (${res.status}).`);
      const data = await res.json();
      applyProducerProject(data.project);
    } else {
      applyProducerProject(before);
    }
    lastUndo = null;
    return true;
  } catch {
    applyProducerProject(before);
    lastUndo = null;
    return true;
  }
}
