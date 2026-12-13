export interface Track {
  id: string;
  name: string;
  type: 'audio' | 'midi' | 'instrument';
  color: string;
  muted: boolean;
  solo: boolean;
  armed: boolean;
  volume: number; // 0-1
  pan: number; // -1 to 1
  clips: Clip[];
  height: number;
  inputMonitoring: boolean;
}

export interface Clip {
  id: string;
  trackId: string;
  name: string;
  startTime: number; // in beats
  duration: number; // in beats
  startOffset: number; // offset within source audio in beats
  sourceId?: string; // reference to audio buffer
  color: string;
  waveformData?: number[]; // min/max pairs for rendering
  gain: number; // 0-2
  fadeIn: number; // in beats
  fadeOut: number; // in beats
  selected: boolean;
}

export interface TransportState {
  playing: boolean;
  recording: boolean;
  loopEnabled: boolean;
  loopStart: number; // in beats
  loopEnd: number; // in beats
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  masterVolume: number; // 0-1
  currentTime: number; // in beats
  followPlayhead: boolean;
}

export interface GridSettings {
  snapEnabled: boolean;
  snapDivision: number; // 1/4, 1/8, 1/16, 1/32, etc.
  showGrid: boolean;
  zoomLevel: number; // pixels per beat
  horizontalScroll: number;
  verticalScroll: number;
}

export interface Effect {
  id: string;
  type: 'eq' | 'reverb' | 'delay' | 'compressor' | 'gate' | 'saturation' | 'limiter';
  name: string;
  enabled: boolean;
  params: Record<string, number>;
  order: number;
}

export interface MixerChannel {
  trackId: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  armed: boolean;
  inputMonitoring: boolean;
  effects: Effect[];
  sends: { id: string; level: number }[];
  meterLevel: number; // 0-1 for VU meter
  peakLevel: number;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  attachments?: AIAttachment[];
}

export interface AIAttachment {
  id: string;
  name: string;
  type: 'audio' | 'midi' | 'project';
  url: string;
  size: number;
}

export interface AIQuickAction {
  id: string;
  label: string;
  prompt: string;
  icon: string;
}

export interface Project {
  id: string;
  name: string;
  bpm: number;
  timeSignature: { numerator: number; denominator: number };
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
  duration: number; // in beats
}

export interface AudioBuffer {
  id: string;
  name: string;
  duration: number; // in seconds
  sampleRate: number;
  channels: number;
  peaks: number[]; // min/max pairs for waveform
  url: string;
}

export type ViewMode = 'arrangement' | 'mixer' | 'editor';

export interface SelectionState {
  clips: string[];
  tracks: string[];
  timeRange?: { start: number; end: number };
}

export interface KeyboardShortcuts {
  space: 'play-pause';
  enter: 'stop';
  'r': 'record';
  'l': 'toggle-loop';
  'delete': 'delete-selection';
  'ctrl+z': 'undo';
  'ctrl+shift+z': 'redo';
  'ctrl+c': 'copy';
  'ctrl+v': 'paste';
  'ctrl+d': 'duplicate';
  'ctrl+a': 'select-all';
  'escape': 'deselect';
  '[': 'prev-bar';
  ']': 'next-bar';
  '+': 'zoom-in';
  '-': 'zoom-out';
}