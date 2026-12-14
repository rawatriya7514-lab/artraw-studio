/** Mirrors mcp-server/src/state.ts — keep in sync. */

export interface MixerSettings {
  volume: number;
  pan: number;
  filterCutoff: number;
  reverbWet: number;
  delayWet: number;
  muted?: boolean;
  solo?: boolean;
}

export interface MidiNote {
  pitch: number;
  name: string;
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

export interface StepPattern {
  length: 16 | 32;
  steps: number[];
}

export interface Channel {
  id: string;
  name: string;
  instrument: string;
  color: string;
  mixer: MixerSettings;
  pattern: StepPattern;
  notes: MidiNote[];
}

export interface TimelineClip {
  id: string;
  channelId: string;
  section: string;
  startBar: number;
  lengthBars: number;
}

export interface ProjectState {
  version: number;
  name: string;
  bpm: number;
  timeSignature: string;
  beatsPerBar: number;
  scale: string;
  master: { volume: number };
  transport: {
    action: 'stopped' | 'playing' | 'paused';
    loop: { enabled: boolean; startBar: number; endBar: number };
  };
  channels: Channel[];
  timeline: TimelineClip[];
  updatedAt: string;
}

export const SECTION_COLORS: Record<string, string> = {
  Intro: '#38BDF8',
  Verse: '#34D399',
  Chorus: '#F472B6',
  Drop: '#FF6B4A',
  Bridge: '#A78BFA',
  Outro: '#FACC15',
};

export function totalBars(state: ProjectState): number {
  const end = state.timeline.reduce((max, c) => Math.max(max, c.startBar + c.lengthBars), 0);
  return Math.max(4, end);
}
