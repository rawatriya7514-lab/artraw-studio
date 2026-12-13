import { create } from 'zustand';
import { TRACK_COLORS } from '../lib/constants';
import { beatsPerBar, clamp, snapBeats } from '../lib/format';
import { hashString } from '../lib/peaks';
import { audioEngine } from '../audio/engine';

let seq = 0;
const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${(seq += 1).toString(36)}`;

export const createFxChain = (overrides = {}) => ({
  eq: { on: true, low: 0, mid: 0, high: 0, ...(overrides.eq || {}) },
  reverb: { on: false, mix: 18, decay: 2.4, ...(overrides.reverb || {}) },
  delay: { on: false, time: 280, feedback: 28, ...(overrides.delay || {}) },
  compressor: { on: true, threshold: -20, ratio: 3, ...(overrides.compressor || {}) },
});

const makeTrack = (id, name, type, color, overrides = {}) => ({
  id,
  name,
  type,
  color,
  muted: false,
  solo: false,
  armed: false,
  volume: 78,
  pan: 0,
  fx: createFxChain(),
  ...overrides,
  fx: createFxChain(overrides.fx),
});

const demoTracks = [
  makeTrack('trk-lead', 'Lead Vocal', 'audio', '#FF6B4A', {
    volume: 84,
    fx: { compressor: { threshold: -24, ratio: 3.5 } },
  }),
  makeTrack('trk-harmony', 'Harmonies', 'audio', '#FFB454', {
    volume: 66,
    pan: -12,
  }),
  makeTrack('trk-drums', 'Indie Kit', 'midi', '#34D399', {
    volume: 80,
    pan: 0,
  }),
  makeTrack('trk-bass', 'Bass DI', 'audio', '#38BDF8', {
    volume: 74,
    pan: 0,
    fx: { compressor: { threshold: -18, ratio: 4 } },
  }),
  makeTrack('trk-keys', 'Warm Keys', 'midi', '#A78BFA', {
    volume: 62,
    pan: 14,
    fx: { reverb: { on: true, mix: 24, decay: 3.1 } },
  }),
];

const audioClip = (id, trackId, name, start, length, offset, sourceLength, seed) => ({
  id,
  trackId,
  name,
  start,
  length,
  offset,
  sourceLength,
  kind: 'audio',
  seed,
  peaks: null,
  bufferId: null,
});

const midiClip = (id, trackId, name, start, length, sourceLength, seed) => ({
  id,
  trackId,
  name,
  start,
  length,
  offset: 0,
  sourceLength,
  kind: 'midi',
  seed,
  peaks: null,
  bufferId: null,
});

const demoClips = [
  audioClip('clip-vox-1', 'trk-lead', 'Lead Vox · Verse', 4, 12, 0.8, 16, 21241),
  audioClip('clip-vox-2', 'trk-lead', 'Lead Vox · Chorus', 20, 12, 2.1, 16, 91104),
  audioClip('clip-vox-3', 'trk-lead', 'Lead Vox · Outro', 52, 8, 4.4, 16, 40077),
  audioClip('clip-harm-1', 'trk-harmony', 'Harmony Stack', 20, 12, 0.4, 14, 73810),
  audioClip('clip-harm-2', 'trk-harmony', 'Harmony Lift', 36, 12, 1.8, 16, 1973),
  midiClip('clip-drums-1', 'trk-drums', 'Indie Kit · 118', 0, 64, 64, 55102),
  audioClip('clip-bass-1', 'trk-bass', 'Bass DI · Verse', 8, 8, 1.2, 14, 66432),
  audioClip('clip-bass-2', 'trk-bass', 'Bass DI · Chorus', 20, 12, 0.5, 14, 81009),
  audioClip('clip-bass-3', 'trk-bass', 'Bass DI · Bridge', 44, 12, 2.2, 16, 31280),
  midiClip('clip-keys-1', 'trk-keys', 'Warm Keys · Bed', 4, 28, 32, 90812),
  midiClip('clip-keys-2', 'trk-keys', 'Warm Keys · Lift', 36, 20, 24, 88411),
];

export const useDawStore = create((set, get) => ({
  tracks: demoTracks,
  clips: demoClips,
  selectedTrackId: 'trk-lead',
  selectedClipId: null,
  playhead: 8,
  snap: 'beat',
  zoom: 24,
  transport: {
    playing: false,
    recording: false,
    loop: true,
    loopStart: 0,
    loopEnd: 16,
    bpm: 118,
    timeSignature: '4/4',
    master: 82,
  },
  drawerOpen: true,
  drawerTab: 'mixer',
  aiOpen: false,
  micMonitor: false,
  pitchLock: true,
  lastTake: null,
  engineStatus: { message: 'Audio engine ready', tone: 'idle' },

  // ——— Transport ———
  setTransport: (patch) => set((state) => ({ transport: { ...state.transport, ...patch } })),
  togglePlay: () =>
    set((state) => ({
      transport: { ...state.transport, playing: !state.transport.playing },
    })),
  pause: () => set((state) => ({ transport: { ...state.transport, playing: false } })),
  stop: () => {
    if (get().transport.recording) {
      import('../audio/session')
        .then((session) => session.stopMicRecording())
        .catch(() => {});
    }
    set((state) => ({
      transport: { ...state.transport, playing: false, recording: false },
      playhead: 0,
    }));
    audioEngine.stop();
  },
  toggleRecord: () => {
    const state = get();
    const recording = !state.transport.recording;
    set({
      transport: {
        ...state.transport,
        recording,
        playing: recording ? true : state.transport.playing,
      },
    });

    import('../audio/session')
      .then((session) => (recording ? session.startMicRecording() : session.stopMicRecording()))
      .catch((error) => {
        useDawStore.setState((current) => ({
          transport: { ...current.transport, recording: false, playing: false },
          engineStatus: {
            message: error?.message || 'Microphone capture failed.',
            tone: 'error',
          },
        }));
      });
  },
  toggleLoop: () => set((state) => ({ transport: { ...state.transport, loop: !state.transport.loop } })),
  setBpm: (bpm) =>
    set((state) => ({
      transport: { ...state.transport, bpm: clamp(Math.round(bpm), 40, 240) },
    })),
  setTimeSignature: (timeSignature) =>
    set((state) => ({ transport: { ...state.transport, timeSignature } })),
  setMaster: (master) => set((state) => ({ transport: { ...state.transport, master: clamp(master, 0, 100) } })),
  seek: (beat) => {
    const next = Math.max(0, beat);
    set({ playhead: next });
    audioEngine.seek(next);
  },
  setPitchLock: (pitchLock) => {
    set({ pitchLock: Boolean(pitchLock) });
    audioEngine.setPitchLock(Boolean(pitchLock));
  },
  setMicMonitor: (micMonitor) => {
    set({ micMonitor: Boolean(micMonitor) });
    import('../audio/session').then((session) => session.setMicMonitoring(Boolean(micMonitor)));
  },
  setEngineStatus: (message, tone = 'idle') => set({ engineStatus: { message, tone } }),
  setLastTake: (lastTake) => set({ lastTake }),

  // ——— Tracks ———
  addTrack: (type = 'audio', name) => {
    const { tracks } = get();
    const count = tracks.filter((track) => track.type === type).length + 1;
    const track = makeTrack(uid('trk'), name || (type === 'audio' ? `Audio ${count}` : `MIDI ${count}`), type, TRACK_COLORS[tracks.length % TRACK_COLORS.length]);
    set((state) => ({
      tracks: [...state.tracks, track],
      selectedTrackId: track.id,
      selectedClipId: null,
    }));
    return track.id;
  },
  updateTrack: (trackId, patch) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, ...patch } : track)),
    })),
  removeTrack: (trackId) =>
    set((state) => {
      const tracks = state.tracks.filter((track) => track.id !== trackId);
      const removed = state.clips.filter((clip) => clip.trackId === trackId);
      const clips = state.clips.filter((clip) => clip.trackId !== trackId);
      const selectedTrackId = state.selectedTrackId === trackId ? tracks[0]?.id ?? null : state.selectedTrackId;
      const selectedClipId =
        state.selectedClipId && clips.some((clip) => clip.id === state.selectedClipId) ? state.selectedClipId : null;
      removed.forEach((clip) => {
        if (clip.bufferId && !clips.some((item) => item.bufferId === clip.bufferId)) {
          audioEngine.unregisterBuffer(clip.bufferId);
        }
      });
      return { tracks, clips, selectedTrackId, selectedClipId };
    }),
  selectTrack: (trackId) => set({ selectedTrackId: trackId, selectedClipId: null }),
  toggleMute: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, muted: !track.muted } : track)),
    })),
  toggleSolo: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, solo: !track.solo } : track)),
    })),
  toggleArm: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, armed: !track.armed } : track)),
    })),
  setVolume: (trackId, volume) =>
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? { ...track, volume: clamp(volume, 0, 100) } : track,
      ),
    })),
  setPan: (trackId, pan) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, pan: clamp(pan, -50, 50) } : track)),
    })),

  // ——— Effects ———
  updateFx: (trackId, fxKey, patch) =>
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId
          ? {
              ...track,
              fx: {
                ...track.fx,
                [fxKey]: { ...track.fx[fxKey], ...patch },
              },
            }
          : track,
      ),
    })),

  // ——— Clips ———
  selectClip: (clipId) => {
    const clip = get().clips.find((item) => item.id === clipId);
    set({ selectedClipId: clipId, selectedTrackId: clip ? clip.trackId : get().selectedTrackId });
  },
  deselectClip: () => set({ selectedClipId: null }),
  updateClip: (clipId, patch) =>
    set((state) => ({
      clips: state.clips.map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip)),
    })),
  deleteClip: (clipId) => {
    const state = get();
    const clip = state.clips.find((item) => item.id === clipId);
    const clips = state.clips.filter((item) => item.id !== clipId);
    if (clip?.bufferId && !clips.some((item) => item.bufferId === clip.bufferId)) {
      audioEngine.unregisterBuffer(clip.bufferId);
    }
    set({
      clips,
      selectedClipId: state.selectedClipId === clipId ? null : state.selectedClipId,
    });
  },
  deleteSelectedClip: () => {
    const { selectedClipId } = get();
    if (!selectedClipId) return false;
    get().deleteClip(selectedClipId);
    return true;
  },
  duplicateSelectedClip: () => {
    const { clips, selectedClipId } = get();
    const source = clips.find((clip) => clip.id === selectedClipId);
    if (!source) return false;
    const copy = { ...source, id: uid('clip'), name: `${source.name} copy`, start: source.start + source.length };
    set((state) => ({
      clips: [...state.clips, copy],
      selectedClipId: copy.id,
    }));
    return true;
  },
  addClip: (trackId, patch = {}) => {
    const state = get();
    const barLength = beatsPerBar(state.transport.timeSignature);
    const start = snapBeats(patch.start ?? state.playhead, state.snap, barLength);
    const clip = {
      id: uid('clip'),
      trackId,
      name: patch.name || 'New Clip',
      start: Math.max(0, start),
      length: patch.length ?? barLength * 2,
      offset: patch.offset ?? 0,
      sourceLength: patch.sourceLength ?? patch.length ?? barLength * 2,
      kind: patch.kind || 'audio',
      seed: patch.seed || Math.floor(Math.random() * 900000) + 1000,
      peaks: patch.peaks || null,
      bufferId: patch.bufferId || null,
      hasAudio: Boolean(patch.hasAudio || patch.bufferId),
    };
    set((current) => ({
      clips: [...current.clips, clip],
      selectedClipId: clip.id,
      selectedTrackId: trackId,
    }));
    return clip.id;
  },
  importAudioClip: ({
    name,
    peaks,
    durationSeconds,
    sampleRate,
    buffer,
    sourceBpm,
    startBeat,
    trackId: explicitTrackId,
    loop = false,
  }) => {
    const state = get();
    const barLength = beatsPerBar(state.transport.timeSignature);
    const baseName = (name || 'Audio Take').replace(/\.[^.]+$/, '').slice(0, 26) || 'Imported Audio';
    let track = explicitTrackId ? state.tracks.find((item) => item.id === explicitTrackId) : null;

    if (!track) {
      track = state.tracks.find((item) => item.id === state.selectedTrackId);
      if (!track || track.type !== 'audio') {
        track = state.tracks.find((item) => item.type === 'audio');
      }

      // Keep takes from stacking on top of existing audio: give the import its own channel.
      const trackHasClips = track ? state.clips.some((clip) => clip.trackId === track.id) : true;
      if (!track || trackHasClips) {
        const nextTrackId = get().addTrack('audio', trackHasClips ? baseName : 'Imported Audio');
        track = get().tracks.find((item) => item.id === nextTrackId);
      }
    }

    const trackId = track.id;
    const bpm = state.transport.bpm;
    const sourceBeats = clamp(durationSeconds ? (durationSeconds * bpm) / 60 : 8, 0.25, 512);
    const length = Math.min(sourceBeats, 512);
    const start = snapBeats(startBeat ?? state.playhead, state.snap, barLength);
    const bufferId = buffer ? uid('buf') : null;
    if (bufferId) {
      audioEngine.registerBuffer(bufferId, buffer, { sourceBpm: sourceBpm || bpm, loop });
    }

    const clipId = get().addClip(trackId, {
      name: baseName,
      start,
      length,
      offset: 0,
      sourceLength: sourceBeats,
      kind: 'audio',
      seed: hashString(name),
      peaks,
      bufferId,
      hasAudio: Boolean(buffer),
    });
    audioEngine.setClips(get().clips);
    return {
      clipId,
      trackId,
      trackName: track?.name || 'Imported Audio',
      start,
      length,
      durationSeconds,
      sampleRate,
      bufferId,
    };
  },
  splitAtPlayhead: () => {
    const state = get();
    const { playhead } = state;
    let clip = state.clips.find((item) => item.id === state.selectedClipId);
    const inside = (item) => playhead > item.start + 0.01 && playhead < item.start + item.length - 0.01;
    if (!clip || !inside(clip)) {
      clip = state.clips.find((item) => item.trackId === state.selectedTrackId && inside(item));
    }
    if (!clip || !inside(clip)) return false;

    const leftLength = playhead - clip.start;
    const right = {
      ...clip,
      id: uid('clip'),
      start: playhead,
      length: clip.length - leftLength,
      offset: clip.offset + leftLength,
      seed: clip.seed + 37,
    };
    set((current) => ({
      clips: [...current.clips.map((item) => (item.id === clip.id ? { ...item, length: leftLength } : item)), right],
      selectedClipId: right.id,
      selectedTrackId: right.trackId,
    }));
    return true;
  },

  // ——— AI powered shortcuts ———
  autoMixVocals: () => {
    const state = get();
    const target =
      state.tracks.find((track) => track.id === state.selectedTrackId) ||
      state.tracks.find((track) => /vox|vocal|harm/i.test(track.name)) ||
      state.tracks[0];
    if (!target) return null;

    set((current) => ({
      tracks: current.tracks.map((track) => {
        if (track.id === target.id) {
          return {
            ...track,
            volume: Math.max(track.volume, 82),
            pan: 0,
            fx: {
              ...track.fx,
              eq: { ...track.fx.eq, on: true, low: -1.5, mid: 2, high: 1.5 },
              compressor: { ...track.fx.compressor, on: true, threshold: -22, ratio: 3.5 },
              reverb: { ...track.fx.reverb, on: true, mix: 16, decay: 2.7 },
            },
          };
        }
        if (/drum|bass|key/i.test(track.name)) {
          return {
            ...track,
            volume: Math.max(50, Math.min(track.volume, 72)),
            fx: { ...track.fx, eq: { ...track.fx.eq, low: 1, mid: -1.5 } },
          };
        }
        return track;
      }),
    }));
    return target.name;
  },
  matchBpm: (bpm = 124) => {
    get().setBpm(bpm);
    return bpm;
  },
  enableEffectOnSelected: (fxKey, patch) => {
    const state = get();
    const target =
      state.tracks.find((track) => track.id === state.selectedTrackId) || state.tracks[0];
    if (!target) return null;
    get().updateFx(target.id, fxKey, { ...patch, on: true });
    return target.name;
  },

  // ——— UI ———
  setSnap: (snap) => set({ snap }),
  setZoom: (zoom) => set({ zoom: clamp(Math.round(zoom), 10, 64) }),
  toggleDrawer: () => set((state) => ({ drawerOpen: !state.drawerOpen })),
  setDrawerTab: (drawerTab) => set({ drawerTab, drawerOpen: true }),
  toggleAi: () => set((state) => ({ aiOpen: !state.aiOpen })),
  closeAi: () => set({ aiOpen: false }),
  openAi: () => set({ aiOpen: true }),
}));

export const getAudibleTrackIds = (tracks) => {
  const soloed = tracks.filter((track) => track.solo);
  if (soloed.length === 0) return tracks.filter((track) => !track.muted).map((track) => track.id);
  return soloed.filter((track) => !track.muted).map((track) => track.id);
};
