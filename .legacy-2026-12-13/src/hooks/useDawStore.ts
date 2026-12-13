import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type {
  Track,
  Clip,
  TransportState,
  GridSettings,
  Effect,
  MixerChannel,
  AIMessage,
  Project,
  SelectionState,
  AudioBuffer,
} from '@/types/daw';

interface DawState {
  // Project
  project: Project | null;
  
  // Tracks & Clips
  tracks: Track[];
  clips: Clip[];
  selectedTrackId: string | null;
  selection: SelectionState;
  
  // Transport
  transport: TransportState;
  
  // Grid & View
  grid: GridSettings;
  
  // Mixer
  mixerChannels: Record<string, MixerChannel>;
  
  // AI
  aiMessages: AIMessage[];
  aiInput: string;
  aiLoading: boolean;
  
  // Audio
  audioBuffers: Record<string, AudioBuffer>;
  audioContext: AudioContext | null;
  
  // UI State
  bottomDrawerOpen: boolean;
  bottomDrawerHeight: number;
  rightSidebarOpen: boolean;
  rightSidebarWidth: number;
  viewMode: 'arrangement' | 'mixer' | 'editor';
  
  // History for undo/redo
  history: Project[];
  historyIndex: number;
  maxHistory: number;
}

interface DawActions {
  // Project actions
  setProject: (project: Project) => void;
  createNewProject: (name?: string, bpm?: number) => void;
  saveProject: () => void;
  
  // Track actions
  addTrack: (track: Omit<Track, 'id'>) => string;
  removeTrack: (trackId: string) => void;
  updateTrack: (trackId: string, updates: Partial<Track>) => void;
  duplicateTrack: (trackId: string) => void;
  reorderTracks: (trackIds: string[]) => void;
  setSelectedTrack: (trackId: string | null) => void;
  
  // Clip actions
  addClip: (clip: Omit<Clip, 'id'>) => string;
  removeClip: (clipId: string) => void;
  updateClip: (clipId: string, updates: Partial<Clip>) => void;
  splitClip: (clipId: string, splitTime: number) => void;
  duplicateClip: (clipId: string) => void;
  selectClip: (clipId: string, multi?: boolean) => void;
  deselectAll: () => void;
  setSelection: (selection: SelectionState) => void;
  
  // Transport actions
  setPlaying: (playing: boolean) => void;
  setRecording: (recording: boolean) => void;
  setLoopEnabled: (enabled: boolean) => void;
  setLoopRange: (start: number, end: number) => void;
  setBpm: (bpm: number) => void;
  setTimeSignature: (num: number, denom: number) => void;
  setMasterVolume: (volume: number) => void;
  setCurrentTime: (time: number) => void;
  setFollowPlayhead: (follow: boolean) => void;
  togglePlayPause: () => void;
  stop: () => void;
  gotoStart: () => void;
  gotoEnd: () => void;
  
  // Grid actions
  setZoomLevel: (zoom: number) => void;
  setHorizontalScroll: (scroll: number) => void;
  setVerticalScroll: (scroll: number) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setSnapDivision: (division: number) => void;
  toggleGrid: () => void;
  
  // Mixer actions
  updateMixerChannel: (trackId: string, updates: Partial<MixerChannel>) => void;
  addEffect: (trackId: string, effect: Omit<Effect, 'id' | 'order'>) => string;
  removeEffect: (trackId: string, effectId: string) => void;
  updateEffect: (trackId: string, effectId: string, updates: Partial<Effect>) => void;
  reorderEffects: (trackId: string, effectIds: string[]) => void;
  setSendLevel: (trackId: string, sendId: string, level: number) => void;
  updateMeterLevel: (trackId: string, level: number) => void;
  
  // AI actions
  addAIMessage: (message: Omit<AIMessage, 'id' | 'timestamp'>) => void;
  setAIInput: (input: string) => void;
  setAILoading: (loading: boolean) => void;
  clearAIChat: () => void;
  executeAIAction: (actionId: string) => Promise<void>;
  
  // Audio actions
  loadAudioBuffer: (file: File) => Promise<string>;
  removeAudioBuffer: (bufferId: string) => void;
  initializeAudioContext: () => AudioContext | null;
  
  // UI actions
  setBottomDrawerOpen: (open: boolean) => void;
  setBottomDrawerHeight: (height: number) => void;
  setRightSidebarOpen: (open: boolean) => void;
  setRightSidebarWidth: (width: number) => void;
  setViewMode: (mode: 'arrangement' | 'mixer' | 'editor') => void;
  
  // History actions
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

const DEFAULT_GRID: GridSettings = {
  snapEnabled: true,
  snapDivision: 1/4,
  showGrid: true,
  zoomLevel: 100,
  horizontalScroll: 0,
  verticalScroll: 0,
};

const DEFAULT_TRANSPORT: TransportState = {
  playing: false,
  recording: false,
  loopEnabled: false,
  loopStart: 0,
  loopEnd: 4,
  bpm: 120,
  timeSignature: { numerator: 4, denominator: 4 },
  masterVolume: 0.8,
  currentTime: 0,
  followPlayhead: true,
};

const TRACK_COLORS = [
  '#ff4444', '#44ff44', '#4488ff', '#ffff44', 
  '#aa44ff', '#ff8844', '#44ffff', '#ff44aa',
];

let colorIndex = 0;
const getNextColor = () => TRACK_COLORS[colorIndex++ % TRACK_COLORS.length];

const createDefaultTrack = (type: Track['type'] = 'audio'): Omit<Track, 'id'> => ({
  name: `Track ${type.charAt(0).toUpperCase() + type.slice(1)}`,
  type,
  color: getNextColor(),
  muted: false,
  solo: false,
  armed: false,
  volume: 0.75,
  pan: 0,
  clips: [],
  height: 80,
  inputMonitoring: false,
});

const generateId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

export const useDawStore = create<DawState & DawActions>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    project: null,
    tracks: [],
    clips: [],
    selectedTrackId: null,
    selection: { clips: [], tracks: [] },
    transport: DEFAULT_TRANSPORT,
    grid: DEFAULT_GRID,
    mixerChannels: {},
    aiMessages: [],
    aiInput: '',
    aiLoading: false,
    audioBuffers: {},
    audioContext: null,
    bottomDrawerOpen: true,
    bottomDrawerHeight: 300,
    rightSidebarOpen: true,
    rightSidebarWidth: 380,
    viewMode: 'arrangement',
    history: [],
    historyIndex: -1,
    maxHistory: 50,

    // Project actions
    setProject: (project) => {
      const tracks = project.tracks;
      const clips = tracks.flatMap(t => t.clips);
      const mixerChannels: Record<string, MixerChannel> = {};
      tracks.forEach(t => {
        mixerChannels[t.id] = {
          trackId: t.id,
          volume: t.volume,
          pan: t.pan,
          muted: t.muted,
          solo: t.solo,
          armed: t.armed,
          inputMonitoring: t.inputMonitoring,
          effects: [],
          sends: [],
          meterLevel: 0,
          peakLevel: 0,
        };
      });
      set({ 
        project, 
        tracks, 
        clips, 
        mixerChannels,
        history: [project],
        historyIndex: 0,
      });
    },

    createNewProject: (name = 'Untitled Project', bpm = 120) => {
      const track1 = { ...createDefaultTrack('audio'), name: 'Audio 1' };
      const track2 = { ...createDefaultTrack('midi'), name: 'MIDI 1' };
      const project: Project = {
        id: generateId(),
        name,
        bpm,
        timeSignature: { numerator: 4, denominator: 4 },
        tracks: [
          { ...track1, id: generateId() },
          { ...track2, id: generateId() },
        ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        duration: 16,
      };
      get().setProject(project);
    },

    saveProject: () => {
      const { project, tracks } = get();
      if (project) {
        const updated = { ...project, tracks, updatedAt: Date.now() };
        set({ project: updated });
        localStorage.setItem('daw-project', JSON.stringify(updated));
      }
    },

    // Track actions
    addTrack: (trackData) => {
      const id = generateId();
      const track: Track = { ...trackData, id };
      set((state) => {
        const newTracks = [...state.tracks, track];
        const newMixer = {
          ...state.mixerChannels,
          [id]: {
            trackId: id,
            volume: track.volume,
            pan: track.pan,
            muted: track.muted,
            solo: track.solo,
            armed: track.armed,
            inputMonitoring: track.inputMonitoring,
            effects: [],
            sends: [],
            meterLevel: 0,
            peakLevel: 0,
          },
        };
        return { tracks: newTracks, mixerChannels: newMixer };
      });
      get().pushHistory();
      return id;
    },

    removeTrack: (trackId) => {
      set((state) => {
        const { [trackId]: removed, ...restMixer } = state.mixerChannels;
        return {
          tracks: state.tracks.filter(t => t.id !== trackId),
          clips: state.clips.filter(c => c.trackId !== trackId),
          mixerChannels: restMixer,
          selectedTrackId: state.selectedTrackId === trackId ? null : state.selectedTrackId,
        };
      });
      get().pushHistory();
    },

    updateTrack: (trackId, updates) => {
      set((state) => ({
        tracks: state.tracks.map(t => t.id === trackId ? { ...t, ...updates } : t),
        mixerChannels: {
          ...state.mixerChannels,
          [trackId]: { ...state.mixerChannels[trackId], ...updates },
        },
      }));
    },

    duplicateTrack: (trackId) => {
      const track = get().tracks.find(t => t.id === trackId);
      if (!track) return;
      const newTrack = { ...track, id: generateId(), name: `${track.name} Copy` };
      set((state) => ({
        tracks: [...state.tracks, newTrack],
        clips: [
          ...state.clips,
          ...track.clips.map(c => ({ ...c, id: generateId(), trackId: newTrack.id }))
        ],
        mixerChannels: {
          ...state.mixerChannels,
          [newTrack.id]: {
            trackId: newTrack.id,
            volume: newTrack.volume,
            pan: newTrack.pan,
            muted: newTrack.muted,
            solo: newTrack.solo,
            armed: newTrack.armed,
            inputMonitoring: newTrack.inputMonitoring,
            effects: [],
            sends: [],
            meterLevel: 0,
            peakLevel: 0,
          },
        },
      }));
      get().pushHistory();
    },

    reorderTracks: (trackIds) => {
      set((state) => ({
        tracks: trackIds.map(id => state.tracks.find(t => t.id === id)!).filter(Boolean),
      }));
      get().pushHistory();
    },

    setSelectedTrack: (trackId) => set({ selectedTrackId: trackId }),

    // Clip actions
    addClip: (clipData) => {
      const id = generateId();
      const clip: Clip = { ...clipData, id };
      set((state) => ({
        clips: [...state.clips, clip],
        tracks: state.tracks.map(t => 
          t.id === clip.trackId 
            ? { ...t, clips: [...t.clips, clip] }
            : t
        ),
      }));
      get().pushHistory();
      return id;
    },

    removeClip: (clipId) => {
      set((state) => ({
        clips: state.clips.filter(c => c.id !== clipId),
        tracks: state.tracks.map(t => ({
          ...t,
          clips: t.clips.filter(c => c.id !== clipId),
        })),
        selection: { ...state.selection, clips: state.selection.clips.filter(id => id !== clipId) },
      }));
      get().pushHistory();
    },

    updateClip: (clipId, updates) => {
      set((state) => ({
        clips: state.clips.map(c => c.id === clipId ? { ...c, ...updates } : c),
        tracks: state.tracks.map(t => ({
          ...t,
          clips: t.clips.map(c => c.id === clipId ? { ...c, ...updates } : c),
        })),
      }));
    },

    splitClip: (clipId, splitTime) => {
      const clip = get().clips.find(c => c.id === clipId);
      if (!clip || splitTime <= clip.startTime || splitTime >= clip.startTime + clip.duration) return;
      
      const firstDuration = splitTime - clip.startTime;
      const secondDuration = clip.duration - firstDuration;
      
      get().updateClip(clipId, { duration: firstDuration });
      
      const newClip: Omit<Clip, 'id'> = {
        ...clip,
        startTime: splitTime,
        duration: secondDuration,
        startOffset: clip.startOffset + firstDuration,
        selected: false,
      };
      get().addClip(newClip);
      get().pushHistory();
    },

    duplicateClip: (clipId) => {
      const clip = get().clips.find(c => c.id === clipId);
      if (!clip) return;
      
      const newClip: Omit<Clip, 'id'> = {
        ...clip,
        id: generateId(),
        startTime: clip.startTime + clip.duration,
        selected: false,
      };
      get().addClip(newClip);
      get().pushHistory();
    },

    selectClip: (clipId, multi = false) => {
      set((state) => ({
        selection: {
          ...state.selection,
          clips: multi 
            ? state.selection.clips.includes(clipId)
              ? state.selection.clips.filter(id => id !== clipId)
              : [...state.selection.clips, clipId]
            : [clipId],
        },
        clips: state.clips.map(c => ({ ...c, selected: multi ? c.selected : c.id === clipId })),
      }));
    },

    deselectAll: () => set((state) => ({
      selection: { clips: [], tracks: [] },
      clips: state.clips.map(c => ({ ...c, selected: false })),
    })),

    setSelection: (selection) => set({ selection }),

    // Transport actions
    setPlaying: (playing) => set((state) => ({ transport: { ...state.transport, playing } })),
    setRecording: (recording) => set((state) => ({ transport: { ...state.transport, recording } })),
    setLoopEnabled: (loopEnabled) => set((state) => ({ transport: { ...state.transport, loopEnabled } })),
    setLoopRange: (loopStart, loopEnd) => set((state) => ({ transport: { ...state.transport, loopStart, loopEnd } })),
    setBpm: (bpm) => set((state) => ({ transport: { ...state.transport, bpm: Math.max(20, Math.min(300, bpm)) } })),
    setTimeSignature: (numerator, denominator) => set((state) => ({ transport: { ...state.transport, timeSignature: { numerator, denominator } } })),
    setMasterVolume: (masterVolume) => set((state) => ({ transport: { ...state.transport, masterVolume: Math.max(0, Math.min(1, masterVolume)) } })),
    setCurrentTime: (currentTime) => set((state) => ({ transport: { ...state.transport, currentTime } })),
    setFollowPlayhead: (followPlayhead) => set((state) => ({ transport: { ...state.transport, followPlayhead } })),
    
    togglePlayPause: () => set((state) => ({ transport: { ...state.transport, playing: !state.transport.playing } })),
    stop: () => set((state) => ({ transport: { ...state.transport, playing: false, recording: false, currentTime: 0 } })),
    gotoStart: () => set((state) => ({ transport: { ...state.transport, currentTime: 0 } })),
    gotoEnd: () => set((state) => ({ transport: { ...state.transport, currentTime: state.project?.duration || 16 } })),

    // Grid actions
    setZoomLevel: (zoomLevel) => set((state) => ({ grid: { ...state.grid, zoomLevel: Math.max(20, Math.min(500, zoomLevel)) } })),
    setHorizontalScroll: (horizontalScroll) => set((state) => ({ grid: { ...state.grid, horizontalScroll } })),
    setVerticalScroll: (verticalScroll) => set((state) => ({ grid: { ...state.grid, verticalScroll } })),
    setSnapEnabled: (snapEnabled) => set((state) => ({ grid: { ...state.grid, snapEnabled } })),
    setSnapDivision: (snapDivision) => set((state) => ({ grid: { ...state.grid, snapDivision } })),
    toggleGrid: () => set((state) => ({ grid: { ...state.grid, showGrid: !state.grid.showGrid } })),

    // Mixer actions
    updateMixerChannel: (trackId, updates) => set((state) => ({
      mixerChannels: {
        ...state.mixerChannels,
        [trackId]: { ...state.mixerChannels[trackId], ...updates },
      },
    })),

    addEffect: (trackId, effectData) => {
      const id = generateId();
      const effect: Effect = { ...effectData, id, order: Object.keys(get().mixerChannels[trackId]?.effects || {}).length };
      set((state) => ({
        mixerChannels: {
          ...state.mixerChannels,
          [trackId]: {
            ...state.mixerChannels[trackId],
            effects: [...(state.mixerChannels[trackId]?.effects || []), effect],
          },
        },
      }));
      get().pushHistory();
      return id;
    },

    removeEffect: (trackId, effectId) => set((state) => ({
      mixerChannels: {
        ...state.mixerChannels,
        [trackId]: {
          ...state.mixerChannels[trackId],
          effects: state.mixerChannels[trackId]?.effects.filter(e => e.id !== effectId) || [],
        },
      },
    ))),

    updateEffect: (trackId, effectId, updates) => set((state) => ({
      mixerChannels: {
        ...state.mixerChannels,
        [trackId]: {
          ...state.mixerChannels[trackId],
          effects: state.mixerChannels[trackId]?.effects.map(e => e.id === effectId ? { ...e, ...updates } : e) || [],
        },
      },
    })),

    reorderEffects: (trackId, effectIds) => set((state) => {
      const effects = state.mixerChannels[trackId]?.effects || [];
      const reordered = effectIds.map(id => effects.find(e => e.id === id)!).filter(Boolean);
      return {
        mixerChannels: {
          ...state.mixerChannels,
          [trackId]: { ...state.mixerChannels[trackId], effects: reordered },
        },
      };
    }),

    setSendLevel: (trackId, sendId, level) => set((state) => ({
      mixerChannels: {
        ...state.mixerChannels,
        [trackId]: {
          ...state.mixerChannels[trackId],
          sends: state.mixerChannels[trackId]?.sends.map(s => s.id === sendId ? { ...s, level } : s) || [],
        },
      },
    })),

    updateMeterLevel: (trackId, meterLevel) => set((state) => ({
      mixerChannels: {
        ...state.mixerChannels,
        [trackId]: {
          ...state.mixerChannels[trackId],
          meterLevel,
          peakLevel: Math.max(state.mixerChannels[trackId]?.peakLevel || 0, meterLevel),
        },
      },
    })),

    // AI actions
    addAIMessage: (message) => set((state) => ({
      aiMessages: [...state.aiMessages, { ...message, id: generateId(), timestamp: Date.now() }],
    })),

    setAIInput: (aiInput) => set({ aiInput }),
    setAILoading: (aiLoading) => set({ aiLoading }),
    clearAIChat: () => set({ aiMessages: [] }),

    executeAIAction: async (actionId) => {
      const actions: Record<string, AIQuickAction> = {
        'auto-mix': { id: 'auto-mix', label: 'Auto-Mix Vocals', prompt: 'Analyze the selected vocal track and apply EQ, compression, and reverb for a professional mix', icon: 'sliders' },
        'match-bpm': { id: 'match-bpm', label: 'Match BPM', prompt: 'Detect the tempo of the imported audio and adjust project BPM to match', icon: 'metronome' },
        'add-reverb': { id: 'add-reverb', label: 'Add Reverb', prompt: 'Add a reverb effect to the selected track with appropriate settings for the genre', icon: 'music' },
        'remove-noise': { id: 'remove-noise', label: 'Remove Noise', prompt: 'Apply noise reduction to clean up the selected audio track', icon: 'filter' },
        'time-align': { id: 'time-align', label: 'Time Align', prompt: 'Automatically align multiple takes to the grid', icon: 'align-center' },
        'generate-midi': { id: 'generate-midi', label: 'Generate MIDI', prompt: 'Create a MIDI chord progression based on the project key', icon: 'piano' },
      };
      
      const action = actions[actionId];
      if (!action) return;
      
      set({ aiLoading: true });
      get().addAIMessage({ role: 'user', content: action.prompt });
      
      // Simulate AI response
      await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));
      
      const responses: Record<string, string> = {
        'auto-mix': 'Applied EQ (high-pass at 80Hz, presence boost at 3kHz), Compressor (3:1 ratio, -3dB threshold), and Reverb (room, 1.2s decay) to the vocal track.',
        'match-bpm': 'Detected tempo: 128 BPM. Project BPM updated to match.',
        'add-reverb': 'Added Reverb effect: Hall preset, 2.5s decay, 30% wet, pre-delay 20ms.',
        'remove-noise': 'Applied spectral noise reduction: -12dB noise floor, 500ms attack.',
        'time-align': 'Aligned 4 clips to nearest 1/16 grid positions.',
        'generate-midi': 'Generated 4-bar chord progression in C minor: Cm - Ab - Eb - Bb.',
      };
      
      get().addAIMessage({ role: 'assistant', content: responses[actionId] || 'Action completed.' });
      set({ aiLoading: false });
    },

    // Audio actions
    loadAudioBuffer: async (file) => {
      const id = generateId();
      const url = URL.createObjectURL(file);
      const buffer: AudioBuffer = {
        id,
        name: file.name,
        duration: 0, // Would be populated after decoding
        sampleRate: 44100,
        channels: 2,
        peaks: [],
        url,
      };
      set((state) => ({ audioBuffers: { ...state.audioBuffers, [id]: buffer } }));
      return id;
    },

    removeAudioBuffer: (bufferId) => set((state) => {
      const { [bufferId]: removed, ...rest } = state.audioBuffers;
      URL.revokeObjectURL(removed.url);
      return { audioBuffers: rest };
    }),

    initializeAudioContext: () => {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      set({ audioContext: ctx });
      return ctx;
    },

    // UI actions
    setBottomDrawerOpen: (bottomDrawerOpen) => set({ bottomDrawerOpen }),
    setBottomDrawerHeight: (bottomDrawerHeight) => set({ bottomDrawerHeight: Math.max(150, Math.min(600, bottomDrawerHeight)) }),
    setRightSidebarOpen: (rightSidebarOpen) => set({ rightSidebarOpen }),
    setRightSidebarWidth: (rightSidebarWidth) => set({ rightSidebarWidth: Math.max(280, Math.min(500, rightSidebarWidth)) }),
    setViewMode: (viewMode) => set({ viewMode }),

    // History actions
    pushHistory: () => set((state) => {
      if (!state.project) return state;
      const newHistory = state.history.slice(0, state.historyIndex + 1);
      newHistory.push({ ...state.project, tracks: state.tracks });
      if (newHistory.length > state.maxHistory) newHistory.shift();
      return { history: newHistory, historyIndex: newHistory.length - 1 };
    }),

    undo: () => set((state) => {
      if (state.historyIndex > 0) {
        const prevProject = state.history[state.historyIndex - 1];
        return { 
          historyIndex: state.historyIndex - 1,
          project: prevProject,
          tracks: prevProject.tracks,
          clips: prevProject.tracks.flatMap(t => t.clips),
        };
      }
      return state;
    }),

    redo: () => set((state) => {
      if (state.historyIndex < state.history - 1) {
        const nextProject = state.history[state.historyIndex + 1];
        return { 
          historyIndex: state.historyIndex + 1,
          project: nextProject,
          tracks: nextProject.tracks,
          clips: nextProject.tracks.flatMap(t => t.clips),
        };
      }
      return state;
    }),

    canUndo: () => get().historyIndex > 0,
    canRedo: () => get().historyIndex < get().history.length - 1,
  }))
);