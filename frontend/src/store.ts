/**
 * Zustand store for daw-web.
 *
 * The server ProjectState (from daw-mcp over ws://localhost:8765) is mirrored
 * here verbatim; this store only adds UI state (active view, selected channel,
 * playhead position, audio-unlock flag). Every MCP mutation arrives as a
 * `project-update` push and re-renders all three views without a page reload.
 */
import { create } from 'zustand';
import type { ProjectState } from './types';

export type DawView = 'rack' | 'piano' | 'arrange';
export type WsStatus = 'live' | 'connecting' | 'offline';

interface DawState {
  project: ProjectState | null;
  wsStatus: WsStatus;
  view: DawView;
  selectedChannelId: string | null;
  currentSixteenth: number;
  currentBeat: number;
  audioReady: boolean;
  lastSource: string;

  setProject: (project: ProjectState, source?: string) => void;
  setWsStatus: (status: WsStatus) => void;
  setView: (view: DawView) => void;
  selectChannel: (id: string | null) => void;
  setStep: (sixteenth: number, beat: number) => void;
  setAudioReady: (ready: boolean) => void;
}

export const useDawStore = create<DawState>()((set) => ({
  project: null,
  wsStatus: 'connecting',
  view: 'rack',
  selectedChannelId: null,
  currentSixteenth: -1,
  currentBeat: 0,
  audioReady: false,
  lastSource: '',

  setProject: (project, source = '') =>
    set((s) => ({
      project,
      lastSource: source,
      selectedChannelId:
        s.selectedChannelId && project.channels.some((c) => c.id === s.selectedChannelId)
          ? s.selectedChannelId
          : project.channels[0]?.id ?? null,
    })),
  setWsStatus: (wsStatus) => set({ wsStatus }),
  setView: (view) => set({ view }),
  selectChannel: (selectedChannelId) => set({ selectedChannelId }),
  setStep: (currentSixteenth, currentBeat) => set({ currentSixteenth, currentBeat }),
  setAudioReady: (audioReady) => set({ audioReady }),
}));
