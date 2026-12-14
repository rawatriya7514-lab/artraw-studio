import { create } from 'zustand';
import { TRACK_COLORS } from '../lib/constants';
import { beatsPerBar, clamp, snapBeats } from '../lib/format';
import { hashString } from '../lib/peaks';
import { audioEngine } from '../audio/engine';
import { PATTERN_PRESETS, SCALE_PRESETS, emptyPattern } from '../lib/sequencerData';

// Undo/redo history plumbing (see subscribe() at the bottom of this file).
let historyRestoring = false;
let lastHistorySignature = null;
let lastHistoryPushAt = 0;
const historySignature = (state) => JSON.stringify([
  state.tracks,
  state.clips,
  state.seqPattern,
  state.seqMuted,
  state.projectName,
  state.transport.bpm,
  state.transport.timeSignature,
  state.transport.master,
  state.transport.loop,
  state.transport.loopStart,
  state.transport.loopEnd,
]);
const historySnapshot = (state) => ({
  tracks: state.tracks,
  clips: state.clips,
  seqPattern: state.seqPattern,
  seqMuted: state.seqMuted,
  projectName: state.projectName,
  transport: {
    bpm: state.transport.bpm,
    timeSignature: state.transport.timeSignature,
    master: state.transport.master,
    loop: state.transport.loop,
    loopStart: state.transport.loopStart,
    loopEnd: state.transport.loopEnd,
  },
});

let seq = 0;
const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${(seq += 1).toString(36)}`;

export const createFxChain = (overrides = {}) => ({
  eq: { on: true, low: 0, mid: 0, presence: 0, high: 0, air: 0, ...(overrides.eq || {}) },
  gate: { on: false, threshold: -42, ...(overrides.gate || {}) },
  saturation: { on: false, drive: 18, tone: 7000, mix: 50, ...(overrides.saturation || {}) },
  distortion: { on: false, drive: 35, tone: 4500, mix: 50, ...(overrides.distortion || {}) },
  multiband: { on: false, threshold: -20, ratio: 3, ...(overrides.multiband || {}) },
  compressor: { on: true, threshold: -20, ratio: 3, ...(overrides.compressor || {}) },
  limiter: { on: false, ceiling: -1, ...(overrides.limiter || {}) },
  chorus: { on: false, rate: 1.2, depth: 45, mix: 40, ...(overrides.chorus || {}) },
  flanger: { on: false, rate: 0.35, depth: 55, feedback: 35, mix: 45, ...(overrides.flanger || {}) },
  phaser: { on: false, rate: 0.6, depth: 65, mix: 50, ...(overrides.phaser || {}) },
  tremolo: { on: false, rate: 5, depth: 45, ...(overrides.tremolo || {}) },
  autopan: { on: false, rate: 1.5, depth: 60, ...(overrides.autopan || {}) },
  ringmod: { on: false, freq: 120, mix: 45, ...(overrides.ringmod || {}) },
  wah: { on: false, freq: 900, rate: 1.2, depth: 55, mix: 60, ...(overrides.wah || {}) },
  pitch: { on: false, semitones: 3, mix: 50, ...(overrides.pitch || {}) },
  bitcrush: { on: false, bits: 8, mix: 70, ...(overrides.bitcrush || {}) },
  imager: { on: false, width: 100, ...(overrides.imager || {}) },
  reverb: { on: false, mix: 18, decay: 2.4, ...(overrides.reverb || {}) },
  delay: { on: false, time: 280, feedback: 28, mix: 24, ...(overrides.delay || {}) },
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
  // Console input stage + routing (defaults keep old projects sounding identical)
  preGainDb: 0,
  phaseInvert: false,
  width: 100,
  output: 'Master',
  automationOn: false,
  automation: [],
  fx: createFxChain(),
  ...overrides,
  fx: createFxChain(overrides.fx),
  automation: overrides.automation ? overrides.automation.map((p) => ({ ...p })) : [],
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
  notes: [],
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


function cloneDemoProject() {
  return {
    projectName: 'Midnight Drive',
    bpm: 118,
    tracks: JSON.parse(JSON.stringify(demoTracks)),
    clips: JSON.parse(JSON.stringify(demoClips)),
    seqPreset: null,
  };
}

function buildTemplate(id) {
  switch (id) {
    case 'trap':
      return {
        projectName: 'Trap Night', bpm: 140, seqPreset: 'trap',
        tracks: [
          makeTrack('tpl-trap-drums', 'Drums', 'midi', '#34D399'),
          makeTrack('tpl-trap-808', '808 Bass', 'audio', '#38BDF8', { fx: { compressor: { threshold: -18, ratio: 5 } } }),
          makeTrack('tpl-trap-hat', 'Hi-Hat', 'midi', '#FBBF24'),
          makeTrack('tpl-trap-pad', 'Dark Pad', 'midi', '#A78BFA', { fx: { reverb: { on: true, mix: 28, decay: 3.4 } } }),
          makeTrack('tpl-trap-vox', 'Vocal Hook', 'audio', '#FF6B4A', { fx: { reverb: { on: true, mix: 18, decay: 2.6 } } }),
        ],
        clips: [
          midiClip('tpl-trap-c1', 'tpl-trap-drums', 'Trap Drums · 140', 0, 64, 64, 14001),
          audioClip('tpl-trap-c2', 'tpl-trap-808', '808 · Slide', 0, 32, 0, 32, 14002),
          midiClip('tpl-trap-c3', 'tpl-trap-hat', 'Swirl Hats', 16, 32, 32, 14003),
          midiClip('tpl-trap-c4', 'tpl-trap-pad', 'Dark Pad · F#min', 0, 64, 64, 14004),
        ],
      };
    case 'house':
      return {
        projectName: 'House Party', bpm: 124, seqPreset: 'house',
        tracks: [
          makeTrack('tpl-house-kick', 'Four Kick', 'midi', '#FF6B4A'),
          makeTrack('tpl-house-bass', 'House Bass', 'audio', '#34D399'),
          makeTrack('tpl-house-keys', 'Piano Stabs', 'midi', '#A78BFA', { fx: { reverb: { on: true, mix: 20, decay: 2.6 } } }),
          makeTrack('tpl-house-vox', 'Vocal Lead', 'audio', '#F472B6', { fx: { delay: { on: true, time: 300, feedback: 30, mix: 14 } } }),
        ],
        clips: [
          midiClip('tpl-house-c1', 'tpl-house-kick', 'Four on Floor', 0, 64, 64, 24001),
          audioClip('tpl-house-c2', 'tpl-house-bass', 'Bassline · Gmin', 0, 32, 0, 32, 24002),
          midiClip('tpl-house-c3', 'tpl-house-keys', 'Stab Chords', 8, 32, 32, 24003),
          audioClip('tpl-house-c4', 'tpl-house-vox', 'Vocal Hook', 32, 16, 0, 16, 24004),
        ],
      };
    case 'lofi':
      return {
        projectName: 'Lo-Fi Tape', bpm: 82, seqPreset: 'lofi',
        tracks: [
          makeTrack('tpl-lofi-keys', 'Dusty Keys', 'midi', '#FFB454', { fx: { reverb: { on: true, mix: 26, decay: 3.2 } } }),
          makeTrack('tpl-lofi-drum', 'Vinyl Drums', 'midi', '#34D399'),
          makeTrack('tpl-lofi-bass', 'Warm Bass', 'audio', '#38BDF8'),
          makeTrack('tpl-lofi-rain', 'Rain Loop', 'audio', '#2DD4BF', { volume: 40 }),
        ],
        clips: [
          midiClip('tpl-lofi-c1', 'tpl-lofi-keys', 'Dusty Chords · Dmaj', 0, 64, 64, 82001),
          midiClip('tpl-lofi-c2', 'tpl-lofi-drum', 'Lazy Kit · 82', 0, 64, 64, 82002),
          audioClip('tpl-lofi-c3', 'tpl-lofi-bass', 'Coffee Bass', 4, 28, 0, 32, 82003),
          audioClip('tpl-lofi-c4', 'tpl-lofi-rain', 'Rain on Window', 0, 64, 0, 64, 82004),
        ],
      };
    case 'cinematic':
      return {
        projectName: 'Cinematic Score', bpm: 96, seqPreset: 'edm',
        tracks: [
          makeTrack('tpl-cine-str', 'Strings', 'midi', '#FFB454', { fx: { reverb: { on: true, mix: 38, decay: 4.6 } } }),
          makeTrack('tpl-cine-pia', 'Grand Piano', 'midi', '#A78BFA', { fx: { reverb: { on: true, mix: 24, decay: 3.4 } } }),
          makeTrack('tpl-cine-drum', 'Taiko Drums', 'midi', '#FF6B4A'),
          makeTrack('tpl-cine-choir', 'Choir Pad', 'audio', '#F472B6', { volume: 58, fx: { reverb: { on: true, mix: 42, decay: 5 } } }),
        ],
        clips: [
          midiClip('tpl-cine-c1', 'tpl-cine-str', 'String Ostinato · Emin', 0, 64, 64, 96001),
          midiClip('tpl-cine-c2', 'tpl-cine-pia', 'Piano Theme', 8, 48, 64, 96002),
          midiClip('tpl-cine-c3', 'tpl-cine-drum', 'Taiko Pulse', 32, 32, 32, 96003),
          audioClip('tpl-cine-c4', 'tpl-cine-choir', 'Choir Swell', 16, 48, 0, 64, 96004),
        ],
      };
    case 'empty':
      return {
        projectName: 'Untitled Project', bpm: 120, seqPreset: null,
        tracks: [makeTrack('tpl-empty-1', 'Audio 1', 'audio', '#FF6B4A')],
        clips: [],
      };
    default:
      return cloneDemoProject();
  }
}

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
    masterMono: false,
    masterDim: false,
    limiterOn: true,
  },
  drawerOpen: true,
  drawerTab: 'rack',
  aiOpen: false,
  micMonitor: false,
  pitchLock: true,
  lastTake: null,
  engineStatus: { message: 'Audio engine ready', tone: 'idle' },
  // Live MCP/WebSocket bridge status: 'live' | 'connecting' | 'offline'
  mcpStatus: 'offline',
  keyScale: null,
  // Project / workspace (BandLab + FL Studio shell)
  projectName: 'Midnight Drive',
  browserOpen: true,
  metronome: false,
  shortcutsOpen: false,
  undoStack: [],
  redoStack: [],
  // Channel Rack step sequencer (FL Studio style, 16 steps x 9 channels)
  seqPattern: JSON.parse(JSON.stringify(PATTERN_PRESETS.trap.pattern)),
  seqMuted: {},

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
  setMasterMono: (masterMono) => set((state) => ({ transport: { ...state.transport, masterMono: Boolean(masterMono) } })),
  setMasterDim: (masterDim) => set((state) => ({ transport: { ...state.transport, masterDim: Boolean(masterDim) } })),
  setLimiterOn: (limiterOn) => set((state) => ({ transport: { ...state.transport, limiterOn: Boolean(limiterOn) } })),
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
  setPreGain: (trackId, preGainDb) =>
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? { ...track, preGainDb: clamp(Number(preGainDb) || 0, -24, 24) } : track,
      ),
    })),
  togglePhase: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, phaseInvert: !track.phaseInvert } : track)),
    })),
  setWidth: (trackId, width) =>
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? { ...track, width: clamp(Number(width) || 100, 0, 150) } : track,
      ),
    })),
  /** Console sends: Reverb/Delay send levels ride the insert mix and auto-enable the effect. */
  setSend: (trackId, fxKey, value) => {
    const mix = clamp(Math.round(Number(value) || 0), 0, 100);
    get().updateFx(trackId, fxKey, { mix, on: mix > 0 });
  },
  toggleAutomation: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, automationOn: !track.automationOn } : track)),
    })),
  recordAutomationPoint: (trackId, beat, volume) => {
    const at = Math.round((Number(beat) || 0) * 4) / 4;
    const level = clamp(Number(volume) || 0, 0, 100);
    set((state) => ({
      tracks: state.tracks.map((track) => {
        if (track.id !== trackId) return track;
        const points = (track.automation || []).filter((point) => Math.abs(point.beat - at) > 0.12);
        points.push({ beat: at, volume: level });
        points.sort((a, b) => a.beat - b.beat);
        return { ...track, automation: points.slice(-400) };
      }),
    }));
  },
  clearAutomation: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.id === trackId ? { ...track, automation: [], automationOn: false } : track)),
    })),

  // ——— Mixer bulk actions (toolbar) ———
  muteAllTracks: () => set((state) => ({ tracks: state.tracks.map((track) => ({ ...track, muted: true })) })),
  unmuteAllTracks: () => set((state) => ({ tracks: state.tracks.map((track) => ({ ...track, muted: false })) })),
  clearAllSolos: () => set((state) => ({ tracks: state.tracks.map((track) => ({ ...track, solo: false })) })),
  centerAllPans: () => set((state) => ({ tracks: state.tracks.map((track) => ({ ...track, pan: 0 })) })),
  unityMix: () => set((state) => ({ tracks: state.tracks.map((track) => ({ ...track, volume: 76 })) })),
  resetMixer: () =>
    set((state) => ({
      tracks: state.tracks.map((track) => ({
        ...track, volume: 76, pan: 0, preGainDb: 0, phaseInvert: false, width: 100, muted: false, solo: false,
      })),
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

  // ——— Project / workspace chrome ———
  setProjectName: (projectName) => set({ projectName: String(projectName).slice(0, 48) }),
  toggleBrowser: () => set((state) => ({ browserOpen: !state.browserOpen })),
  setBrowserOpen: (browserOpen) => set({ browserOpen: Boolean(browserOpen) }),
  toggleMetronome: () => set((state) => ({ metronome: !state.metronome })),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen: Boolean(shortcutsOpen) }),

  // ——— Undo / redo (snapshots captured by the subscribe() hook below) ———
  undo: () => {
    const state = get();
    const previous = state.undoStack[state.undoStack.length - 1];
    if (!previous) return false;
    historyRestoring = true;
    const selectedTrackId = previous.tracks.some((track) => track.id === state.selectedTrackId)
      ? state.selectedTrackId
      : previous.tracks[0]?.id ?? null;
    const selectedClipId = previous.clips.some((clip) => clip.id === state.selectedClipId)
      ? state.selectedClipId
      : null;
    set({
      tracks: previous.tracks,
      clips: previous.clips,
      ...(previous.seqPattern ? { seqPattern: previous.seqPattern, seqMuted: previous.seqMuted || {} } : {}),
      ...(previous.projectName ? { projectName: previous.projectName } : {}),
      transport: { ...state.transport, ...previous.transport, recording: false },
      selectedTrackId,
      selectedClipId,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [historySnapshot(state), ...state.redoStack].slice(0, 60),
    });
    historyRestoring = false;
    lastHistorySignature = historySignature(get());
    return true;
  },
  redo: () => {
    const state = get();
    const next = state.redoStack[0];
    if (!next) return false;
    historyRestoring = true;
    const selectedTrackId = next.tracks.some((track) => track.id === state.selectedTrackId)
      ? state.selectedTrackId
      : next.tracks[0]?.id ?? null;
    const selectedClipId = next.clips.some((clip) => clip.id === state.selectedClipId)
      ? state.selectedClipId
      : null;
    set({
      tracks: next.tracks,
      clips: next.clips,
      ...(next.seqPattern ? { seqPattern: next.seqPattern, seqMuted: next.seqMuted || {} } : {}),
      ...(next.projectName ? { projectName: next.projectName } : {}),
      transport: { ...state.transport, ...next.transport, recording: false },
      selectedTrackId,
      selectedClipId,
      redoStack: state.redoStack.slice(1),
      undoStack: [...state.undoStack, historySnapshot(state)].slice(-60),
    });
    historyRestoring = false;
    lastHistorySignature = historySignature(get());
    return true;
  },

  // ——— Templates & library (Browser panel) ———
  loadTemplate: (templateId) => {
    const template = buildTemplate(templateId);
    const state = get();
    set({
      projectName: template.projectName,
      tracks: template.tracks,
      clips: template.clips,
      selectedTrackId: template.tracks[0]?.id ?? null,
      selectedClipId: null,
      playhead: 0,
      transport: { ...state.transport, bpm: template.bpm, playing: false, recording: false, loopStart: 0, loopEnd: 16 },
      ...(template.seqPreset ? { seqPattern: JSON.parse(JSON.stringify(PATTERN_PRESETS[template.seqPreset].pattern)) } : {}),
    });
    return template.projectName;
  },
  addLoopClip: (loop) => {
    const state = get();
    const trackId = state.addTrack('audio', loop.name);
    const barLength = beatsPerBar(state.transport.timeSignature);
    const clipId = get().addClip(trackId, {
      name: loop.name,
      start: state.playhead,
      length: loop.bars * barLength,
      sourceLength: loop.bars * barLength,
      kind: 'audio',
      seed: hashString(loop.id),
      color: loop.color,
    });
    return clipId;
  },
  addInstrument: (preset) => {
    const type = preset.id === 'inst-vocal' ? 'audio' : 'midi';
    const trackId = get().addTrack(type, preset.name);
    get().updateTrack(trackId, { color: preset.color, fx: createFxChain(preset.fx) });
    return trackId;
  },

  // ——— Channel Rack sequencer ———
  toggleSeqStep: (channelId, stepIndex) =>
    set((state) => ({
      seqPattern: {
        ...state.seqPattern,
        [channelId]: state.seqPattern[channelId].map((on, index) => (index === stepIndex ? !on : on)),
      },
    })),
  setSeqPattern: (pattern) => set({ seqPattern: JSON.parse(JSON.stringify(pattern)) }),
  loadPatternPreset: (presetId) => {
    const preset = PATTERN_PRESETS[presetId];
    if (!preset) return false;
    set((state) => ({
      seqPattern: JSON.parse(JSON.stringify(preset.pattern)),
      transport: { ...state.transport, bpm: preset.bpm },
    }));
    return true;
  },
  clearSequencer: () => set({ seqPattern: emptyPattern() }),
  randomizeSequencer: () =>
    set((state) => ({
      seqPattern: Object.fromEntries(
        Object.entries(state.seqPattern).map(([channelId, steps]) => [
          channelId,
          steps.map((_, index) => {
            const density = channelId === 'hat' ? 0.55 : channelId === 'kick' ? 0.32 : channelId === 'crash' ? 0.06 : 0.22;
            return index === 0 && channelId !== 'crash' ? true : Math.random() < density;
          }),
        ]),
      ),
    })),
  toggleSeqChannelMute: (channelId) =>
    set((state) => ({ seqMuted: { ...state.seqMuted, [channelId]: !state.seqMuted[channelId] } })),

  // ——— Piano Roll notes (per MIDI clip) ———
  togglePianoNote: (clipId, stepIndex, pitch) =>
    set((state) => ({
      clips: state.clips.map((clip) => {
        if (clip.id !== clipId) return clip;
        const notes = clip.notes || [];
        const exists = notes.some((note) => note.step === stepIndex && note.pitch === pitch);
        return {
          ...clip,
          notes: exists
            ? notes.filter((note) => !(note.step === stepIndex && note.pitch === pitch))
            : [...notes, { step: stepIndex, pitch }],
        };
      }),
    })),
  setClipNotes: (clipId, notes) =>
    set((state) => ({
      clips: state.clips.map((clip) => (clip.id === clipId ? { ...clip, notes: notes.map((note) => ({ ...note })) } : clip)),
    })),
  loadScalePreset: (clipId, scaleId) => {
    const scale = SCALE_PRESETS[scaleId];
    if (!scale) return false;
    get().setClipNotes(clipId, scale.notes);
    return true;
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

// Capture undo snapshots whenever the musical content changes. Playhead
// animation and transport toggles are ignored (reference + primitive
// checks first, signature only when tracks/clips actually changed), and
// rapid drags are coalesced so one gesture is one history step.
lastHistorySignature = historySignature(useDawStore.getState());
useDawStore.subscribe((state, prevState) => {
  if (historyRestoring) return;
  if (
    state.tracks === prevState.tracks &&
    state.clips === prevState.clips &&
    state.seqPattern === prevState.seqPattern &&
    state.seqMuted === prevState.seqMuted &&
    state.projectName === prevState.projectName &&
    state.transport.bpm === prevState.transport.bpm &&
    state.transport.timeSignature === prevState.transport.timeSignature &&
    state.transport.master === prevState.transport.master &&
    state.transport.loop === prevState.transport.loop &&
    state.transport.loopStart === prevState.transport.loopStart &&
    state.transport.loopEnd === prevState.transport.loopEnd
  ) {
    return;
  }
  const signature = historySignature(state);
  if (signature === lastHistorySignature) return;
  const now = Date.now();
  const previousSignature = lastHistorySignature;
  lastHistorySignature = signature;
  if (previousSignature === null || now - lastHistoryPushAt < 600) return;
  lastHistoryPushAt = now;
  useDawStore.setState((current) => {
    if (historyRestoring) return current;
    return {
      undoStack: [...current.undoStack, historySnapshot(prevState)].slice(-60),
      redoStack: [],
    };
  });
});

export const getAudibleTrackIds = (tracks) => {
  const soloed = tracks.filter((track) => track.solo);
  if (soloed.length === 0) return tracks.filter((track) => !track.muted).map((track) => track.id);
  return soloed.filter((track) => !track.muted).map((track) => track.id);
};
