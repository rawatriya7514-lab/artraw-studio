/**
 * ProjectState — the single source of truth for the AI-native DAW.
 *
 * Held in memory, auto-saved to `project.daw.json` on every mutation, and
 * broadcast over WebSocket (see bridge.ts) so connected frontends animate
 * live as MCP tools execute.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const INSTRUMENTS = ['Drum', '808', 'Pluck', 'Lead', 'Pad', 'Keys'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export const SECTIONS = ['Intro', 'Verse', 'Chorus', 'Drop', 'Bridge', 'Outro'] as const;
export type Section = (typeof SECTIONS)[number];

export interface MixerSettings {
  /** Fader 0–100 (75 ≈ unity-ish headroom on the client engine). */
  volume: number;
  /** Pan −50 (L) … 50 (R). */
  pan: number;
  /** Low-pass filter cutoff in Hz. */
  filterCutoff: number;
  /** Reverb wet send 0–100 %. */
  reverbWet: number;
  /** Delay wet send 0–100 %. */
  delayWet: number;
  /** Mute (gain forced to 0 in the frontend engine). */
  muted?: boolean;
  /** Solo (when any channel is soloed, non-solo channels are silenced). */
  solo?: boolean;
}

export interface MidiNote {
  /** MIDI number 0–127. */
  pitch: number;
  /** Canonical sharp name, e.g. "F#3". */
  name: string;
  /** Start position in beats from the top of the loop. */
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

export interface StepPattern {
  /** Grid length: 16 or 32 steps. */
  length: 16 | 32;
  /** Velocity per step (0 = off, 1–127 = hit). */
  steps: number[];
}

export interface Channel {
  id: string;
  name: string;
  instrument: Instrument;
  color: string;
  mixer: MixerSettings;
  pattern: StepPattern;
  notes: MidiNote[];
}

export interface TimelineClip {
  id: string;
  channelId: string;
  section: Section;
  /** 0-based bar where the clip starts. */
  startBar: number;
  lengthBars: number;
}

export interface TransportState {
  action: 'stopped' | 'playing' | 'paused';
  loop: { enabled: boolean; startBar: number; endBar: number };
}

export interface ProjectState {
  version: 1;
  name: string;
  bpm: number;
  timeSignature: string;
  beatsPerBar: number;
  scale: string;
  master: { volume: number };
  transport: TransportState;
  channels: Channel[];
  timeline: TimelineClip[];
  updatedAt: string;
}

const CHANNEL_COLORS = ['#FF6B4A', '#FFB454', '#34D399', '#38BDF8', '#A78BFA', '#F472B6', '#2DD4BF', '#FACC15'];

export const defaultMixer = (): MixerSettings => ({
  volume: 78,
  pan: 0,
  filterCutoff: 18000,
  reverbWet: 0,
  delayWet: 0,
  muted: false,
  solo: false,
});

export function defaultProject(): ProjectState {
  return {
    version: 1,
    name: 'Untitled Session',
    bpm: 82,
    timeSignature: '4/4',
    beatsPerBar: 4,
    scale: 'F# minor',
    master: { volume: 82 },
    transport: { action: 'stopped', loop: { enabled: true, startBar: 0, endBar: 4 } },
    channels: [],
    timeline: [],
    updatedAt: new Date().toISOString(),
  };
}

// ——— Music helpers ———

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "F#3" / "Bb2" / 66 → MIDI number. Throws on malformed input. */
export function noteToMidi(note: string | number): number {
  if (typeof note === 'number') {
    if (!Number.isInteger(note) || note < 0 || note > 127) throw new Error(`MIDI note out of range 0–127: ${note}`);
    return note;
  }
  const match = /^([A-Ga-g])(#{1,2}|b{1,2})?(-?\d+)$/.exec(String(note).trim());
  if (!match) throw new Error(`Invalid note name "${note}" (expected e.g. "C4", "F#3", "Bb2").`);
  const [, letter, accidental = '', octaveStr] = match;
  let semitone = SEMITONES[letter.toUpperCase()];
  for (const ch of accidental) semitone += ch === '#' ? 1 : -1;
  const midi = (Number(octaveStr) + 1) * 12 + semitone;
  if (midi < 0 || midi > 127) throw new Error(`Note "${note}" is outside MIDI 0–127.`);
  return midi;
}

export function midiToName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  return `${SHARP_NAMES[clamped % 12]}${Math.floor(clamped / 12) - 1}`;
}

export const CHORD_QUALITIES: Record<string, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  '7': [0, 4, 7, 10],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
};

/**
 * Euclidean rhythm (maximally-even distribution): `pulses` hits spread as
 * evenly as possible over `steps` grid positions. Returns velocities.
 */
export function euclideanPattern(pulses: number, steps: number, velocity = 100): number[] {
  const out = Array.from({ length: steps }, () => 0);
  if (pulses <= 0 || steps <= 0) return out;
  if (pulses >= steps) return out.fill(velocity);
  for (let i = 0; i < pulses; i += 1) {
    out[Math.floor((i * steps) / pulses)] = velocity;
  }
  return out;
}

/** Total loop length in bars (timeline end, minimum 4). */
export function loopBars(state: ProjectState): number {
  const end = state.timeline.reduce((max, clip) => Math.max(max, clip.startBar + clip.lengthBars), 0);
  return Math.max(4, end);
}

// ——— Store ———

export class ProjectStore {
  state: ProjectState;
  readonly filePath: string;
  private saveTimer: NodeJS.Timeout | null = null;
  onChange: ((state: ProjectState, source: string) => void) | null = null;

  constructor(filePath?: string) {
    const here = path.dirname(fileURLToPath(import.meta.url));
    this.filePath = filePath
      ? path.resolve(filePath)
      : path.resolve(process.env.DAW_PROJECT_PATH || path.join(here, '..', 'project.daw.json'));
    this.state = this.load();
  }

  private load(): ProjectState {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as ProjectState;
      if (parsed && typeof parsed === 'object' && parsed.version === 1) {
        return { ...defaultProject(), ...parsed };
      }
    } catch {
      /* first run — fall through to the default project */
    }
    return defaultProject();
  }

  /** Persist now (called by commit; also flushed on interval for safety). */
  saveNow(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (error) {
      console.error('[daw-mcp] autosave failed:', error);
    }
  }

  /** Apply a mutation, stamp updatedAt, autosave, and notify subscribers. */
  commit(mutator: (state: ProjectState) => void, source: string): ProjectState {
    mutator(this.state);
    this.state.updatedAt = new Date().toISOString();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 50);
    this.saveTimer.unref?.();
    this.onChange?.(this.state, source);
    return this.state;
  }

  findChannel(ref: string): Channel | null {
    return (
      this.state.channels.find((c) => c.id === ref)
      || this.state.channels.find((c) => c.name.toLowerCase() === String(ref).toLowerCase())
      || null
    );
  }

  newChannel(name: string, instrument: Instrument): Channel {
    const existing = this.state.channels.filter((c) => c.instrument === instrument).length;
    const channel: Channel = {
      id: `ch-${instrument.toLowerCase().replace(/[^a-z0-9]/g, '')}-${existing + 1}-${Math.random().toString(36).slice(2, 6)}`,
      name: name || `${instrument} ${existing + 1}`,
      instrument,
      color: CHANNEL_COLORS[this.state.channels.length % CHANNEL_COLORS.length],
      mixer: defaultMixer(),
      pattern: { length: 16, steps: Array(16).fill(0) },
      notes: [],
    };
    if (instrument === 'Pad') channel.mixer.reverbWet = 18;
    if (instrument === '808') channel.mixer.volume = 86;
    return channel;
  }

  /** Compact summary for daw_get_state (patterns shown as hit counts + steps). */
  summary() {
    const s = this.state;
    return {
      name: s.name,
      bpm: s.bpm,
      timeSignature: s.timeSignature,
      scale: s.scale,
      loopBars: loopBars(s),
      transport: s.transport,
      master: s.master,
      channelCount: s.channels.length,
      channels: s.channels.map((c) => ({
        id: c.id,
        name: c.name,
        instrument: c.instrument,
        color: c.color,
        mixer: c.mixer,
        pattern: { length: c.pattern.length, hits: c.pattern.steps.filter(Boolean).length, steps: c.pattern.steps },
        noteCount: c.notes.length,
        notes: c.notes,
      })),
      timeline: s.timeline,
      updatedAt: s.updatedAt,
      savedTo: this.filePath,
    };
  }
}
