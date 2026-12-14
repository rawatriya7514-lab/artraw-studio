import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, Cpu, Server } from 'lucide-react';
import { SERVER_SETTINGS_EVENT, getServerBaseUrl, getServerMode } from './lib/serverSettings';
import { useDawStore } from './store/useDawStore';
import { audioEngine } from './audio/engine';
import { TopBar } from './components/TopBar';
import { Timeline } from './components/Timeline';
import { BottomDrawer } from './components/BottomDrawer';
import { AISidebar } from './components/AISidebar';
import { BrowserPanel } from './components/BrowserPanel';
import { UpdateNotifier } from './components/UpdateNotifier';
import { CURRENT_VERSION } from './lib/updateCheck';
import { handleAuthDeepLink, handleAuthRedirectOnLoad } from './lib/auth';
import { startWsBridge } from './lib/wsBridge';

function StatusBar() {
  const [serverTick, setServerTick] = useState(0);
  useEffect(() => {
    const bump = () => setServerTick((value) => value + 1);
    window.addEventListener(SERVER_SETTINGS_EVENT, bump);
    return () => window.removeEventListener(SERVER_SETTINGS_EVENT, bump);
  }, []);
  const serverMode = getServerMode();
  const serverBase = getServerBaseUrl();
  void serverTick;
  const playing = useDawStore((state) => state.transport.playing);
  const recording = useDawStore((state) => state.transport.recording);
  const bpm = useDawStore((state) => state.transport.bpm);
  const signature = useDawStore((state) => state.transport.timeSignature);
  const tracks = useDawStore((state) => state.tracks.length);
  const engineStatus = useDawStore((state) => state.engineStatus);
  const saveState = playing || recording ? 'Session playing' : 'Auto-save on';
  const toneClass =
    engineStatus.tone === 'error'
      ? 'text-red-300/80'
      : engineStatus.tone === 'rec'
        ? 'text-red-300/80'
        : engineStatus.tone === 'busy'
          ? 'text-amber-300/70'
          : 'text-mint/60';

  return (
    <footer className="hidden h-7 shrink-0 items-center gap-3 border-t border-white/[0.06] bg-[#07090d] px-3 font-mono text-[7.5px] tracking-wide text-white/25 sm:flex">
      <span className="flex items-center gap-1.5">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            recording ? 'bg-red-400' : playing ? 'animate-pulse-soft bg-mint' : 'bg-white/20'
          }`}
        />
        <span className={recording ? 'text-red-300/80' : playing ? 'text-mint/70' : ''}>
          {recording ? 'RECORDING' : playing ? 'PLAYING' : 'READY'}
        </span>
      </span>
      <span className="h-2.5 w-px bg-white/[0.07]" />
      <span>48 kHz · 24-bit</span>
      <span className="hidden md:inline">Buffer 256</span>
      <span className="hidden items-center gap-1 md:flex">
        <Cpu size={8} />
        12% CPU
      </span>
      <span className="h-2.5 w-px bg-white/[0.07]" />
      <span>
        {bpm} BPM · {signature} · {tracks} tracks
      </span>
      <span className={`hidden max-w-[280px] truncate md:inline ${toneClass}`}>{engineStatus.message}</span>
      <div className="ml-auto flex items-center gap-3">
        <span className="flex items-center gap-1 text-mint/45">
          <Cloud size={9} />
          {saveState}
        </span>
        <span className="hidden items-center gap-1 md:flex" title={serverMode === 'custom' ? serverBase : serverMode}>
          {serverMode === 'offline' ? <CloudOff size={9} className="text-accent-300/70" /> : <Server size={9} className="text-mint/60" />}
          {serverMode === 'offline' ? 'Offline' : serverMode === 'custom' ? serverBase.replace(/^https?:\/\//, '') : 'Web'}
        </span>
        <span className="hidden lg:inline">Artraw Studio {CURRENT_VERSION}</span>
      </div>
    </footer>
  );
}

export default function App() {
  const playing = useDawStore((state) => state.transport.playing);

  // Live MCP/agent sync bridge (ws://localhost:8765). No-op safe offline.
  useEffect(() => {
    startWsBridge();
  }, []);

  // Google sign-in returns: web ?auth_token=… on load, and in the APK the
  // artrawstudio://auth deep link fired by the system-browser OAuth flow.
  useEffect(() => {
    let cancelled = false;
    handleAuthRedirectOnLoad().catch(() => {});
    let handle = null;
    (async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        if (cancelled) return;
        handle = await CapApp.addListener('appUrlOpen', ({ url }) => {
          handleAuthDeepLink(url).catch(() => {});
        });
      } catch {
        // Web build: plugin unavailable, nothing to register.
      }
    })();
    return () => {
      cancelled = true;
      handle?.remove?.().catch(() => {});
    };
  }, []);

  // Start/stop the Web Audio transport and mirror its clock into the UI.
  useEffect(() => {
    audioEngine.onEnded = (beat) => {
      useDawStore.setState((state) => ({
        playhead: beat,
        transport: { ...state.transport, playing: false, recording: false },
      }));
    };

    if (playing) {
      audioEngine.play(useDawStore.getState().playhead).catch((error) => {
        useDawStore.setState((state) => ({
          transport: { ...state.transport, playing: false, recording: false },
          engineStatus: { message: error?.message || 'Could not start the audio engine.', tone: 'error' },
        }));
      });
    } else {
      audioEngine.pause();
    }

    return () => {
      audioEngine.onEnded = null;
    };
  }, [playing]);

  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;

    const step = () => {
      const state = useDawStore.getState();
      if (!state.transport.playing) return;
      if (audioEngine.playing) {
        const position = audioEngine.getPosition();
        if (Math.abs(position - state.playhead) > 0.0005) {
          useDawStore.setState({ playhead: position });
        }
      }
      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      const state = useDawStore.getState();
      const modifier = event.metaKey || event.ctrlKey;

      if (modifier && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        state.duplicateSelectedClip();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault();
        state.undo();
        return;
      }
      if (modifier && ((event.key.toLowerCase() === 'y') || (event.key.toLowerCase() === 'z' && event.shiftKey))) {
        event.preventDefault();
        state.redo();
        return;
      }
      if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault();
        state.setEngineStatus(`Project "${state.projectName}" saved locally`, 'ok');
        return;
      }
      if (modifier) return;

      if (event.key === '?') {
        state.setShortcutsOpen(true);
        return;
      }
      switch (event.code) {
        case 'Space':
          event.preventDefault();
          state.togglePlay();
          break;
        case 'Enter':
          event.preventDefault();
          state.stop();
          break;
        case 'KeyL':
          state.toggleLoop();
          break;
        case 'KeyR':
          state.toggleRecord();
          break;
        case 'KeyS':
          state.splitAtPlayhead();
          break;
        case 'KeyE':
          state.setDrawerTab('engine');
          break;
        case 'KeyF':
          state.setDrawerTab('fx');
          break;
        case 'KeyG':
          state.setDrawerTab('rack');
          break;
        case 'KeyM':
          state.setDrawerTab('mixer');
          break;
        case 'KeyP':
          if (!event.ctrlKey && !event.metaKey) state.setDrawerTab('piano');
          break;
        case 'KeyB':
          state.toggleBrowser();
          break;
        case 'Delete':
        case 'Backspace':
          if (state.selectedClipId) {
            event.preventDefault();
            state.deleteSelectedClip();
          }
          break;
        case 'Home':
          event.preventDefault();
          state.seek(0);
          break;
        case 'ArrowLeft': {
          event.preventDefault();
          const bar = beatsPerBar(state.transport.timeSignature);
          state.seek(Math.max(0, state.playhead - (event.shiftKey ? bar : 1)));
          break;
        }
        case 'ArrowRight': {
          event.preventDefault();
          const bar = beatsPerBar(state.transport.timeSignature);
          state.seek(state.playhead + (event.shiftKey ? bar : 1));
          break;
        }
        case 'Escape':
          if (state.aiOpen && !window.matchMedia('(min-width: 1280px)').matches) {
            state.closeAi();
          } else {
            state.deselectClip();
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-ink-950 text-white">
      <TopBar />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <BrowserPanel />
        <main className="flex min-w-0 flex-1 flex-col">
          <Timeline />
          <BottomDrawer />
        </main>
        <AISidebar />
      </div>
      <StatusBar />
      <UpdateNotifier />
    </div>
  );
}
