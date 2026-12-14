import { useEffect, useRef, useState } from 'react';
import { DawEngine } from './audio';
import { useDawStore } from './store';
import { buildMidi } from './lib/midi';
import type { Channel, MidiNote } from './types';
import { totalBars } from './types';
import ChannelRack from './views/ChannelRack';
import PianoRoll from './views/PianoRoll';
import Arrangement from './views/Arrangement';

const WS_URL = `ws://${window.location.hostname || 'localhost'}:8765`;
const engine = new DawEngine();

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'session';
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function App() {
  const project = useDawStore((s) => s.project);
  const wsStatus = useDawStore((s) => s.wsStatus);
  const view = useDawStore((s) => s.view);
  const selectedChannelId = useDawStore((s) => s.selectedChannelId);
  const currentSixteenth = useDawStore((s) => s.currentSixteenth);
  const currentBeat = useDawStore((s) => s.currentBeat);
  const audioReady = useDawStore((s) => s.audioReady);
  const lastSource = useDawStore((s) => s.lastSource);
  const [bouncing, setBouncing] = useState(false);
  const [bounceError, setBounceError] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    engine.onStep = (sixteenth, beat) => useDawStore.getState().setStep(sixteenth, beat);
  }, []);

  // Bi-directional WebSocket sync with mcp-bridge (ws://localhost:8765).
  // MCP tool mutations arrive as project-update pushes and re-render in
  // place — no page reload. UI edits go back through the same socket.
  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (closed) return;
      useDawStore.getState().setWsStatus('connecting');
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => useDawStore.getState().setWsStatus('live');
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg && (msg.type === 'state' || msg.type === 'project-update') && msg.project) {
            useDawStore.getState().setProject(msg.project, msg.source || '');
            engine.setProject(msg.project);
          }
        } catch { /* ignore malformed frames */ }
      };
      ws.onclose = () => {
        if (closed) return;
        useDawStore.getState().setWsStatus('offline');
        retry = setTimeout(connect, 1500);
      };
      ws.onerror = () => { try { ws.close(); } catch { /* noop */ } };
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      try { wsRef.current?.close(); } catch { /* noop */ }
    };
  }, []);

  const send = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify(payload)); } catch { /* noop */ }
    }
  };

  const handlePlay = async () => {
    if (!engine.unlocked) {
      await engine.unlock();
      useDawStore.getState().setAudioReady(true);
      const state = projectRef.current;
      if (state) engine.setProject(state, true);
    }
    engine.localTransport('playing');
    send({ type: 'transport', action: 'play' });
  };
  const handlePause = () => {
    engine.localTransport('paused');
    send({ type: 'transport', action: 'pause' });
  };
  const handleStop = () => {
    engine.localTransport('stopped');
    send({ type: 'transport', action: 'stop' });
  };

  const handleExportMidi = () => {
    const state = projectRef.current;
    if (!state) return;
    downloadBlob(new Blob([buildMidi(state)], { type: 'audio/midi' }), `${slugify(state.name)}.mid`);
  };

  const handleBounceWav = async () => {
    const state = projectRef.current;
    if (!state || bouncing) return;
    setBounceError('');
    setBouncing(true);
    try {
      const loopBarsCount = state.transport.loop.enabled
        ? Math.max(1, state.transport.loop.endBar - state.transport.loop.startBar)
        : totalBars(state);
      // Bounce the first 4 bars max so a click never records a whole song.
      const blob = await engine.bounceWav(Math.min(loopBarsCount, 4));
      downloadBlob(blob, `${slugify(state.name)}-bounce.wav`);
    } catch (error) {
      setBounceError(error instanceof Error ? error.message : 'WAV bounce failed.');
    } finally {
      setBouncing(false);
    }
  };

  const onPattern = (channel: Channel, steps: number[]) =>
    send({ type: 'pattern', channelId: channel.id, steps });
  const onNotes = (channel: Channel, notes: MidiNote[]) =>
    send({ type: 'notes', channelId: channel.id, notes });
  const onInstrument = (channel: Channel, instrument: string) =>
    send({ type: 'instrument', channelId: channel.id, instrument });
  const onMixer = (channel: Channel, patch: Partial<Channel['mixer']>) =>
    send({ type: 'mixer', channelId: channel.id, patch });

  const selected = project?.channels.find((c) => c.id === selectedChannelId) ?? null;
  const loop = project?.transport.loop;
  const bpb = project?.beatsPerBar || 4;
  const loopSixteenths = loop?.enabled ? Math.max(16, (loop.endBar - loop.startBar) * bpb * 4) : 64;
  const localSixteenth = currentSixteenth < 0
    ? -1
    : (((currentSixteenth - (loop?.enabled ? loop.startBar * bpb * 4 : 0)) % loopSixteenths) + loopSixteenths) % loopSixteenths;

  const tabs = [
    { id: 'rack' as const, label: 'Channel Rack' },
    { id: 'piano' as const, label: 'Piano Roll' },
    { id: 'arrange' as const, label: 'Arrangement & Mixer' },
  ];

  const wsBadgeClass =
    wsStatus === 'live'
      ? 'border-mint/35 text-mint'
      : wsStatus === 'connecting'
        ? 'border-amber-400/40 text-amber-300'
        : 'border-white/10 text-white/40';
  const wsDotClass = wsStatus === 'live' ? 'bg-mint' : wsStatus === 'connecting' ? 'bg-amber-300 daw-pulse' : 'bg-white/30';

  return (
    <div className="mx-auto flex max-w-[1280px] flex-col gap-3 p-3 pb-5 font-sans">
      <header className="sticky top-2 z-10 flex flex-wrap items-center gap-3.5 rounded-2xl border border-white/10 bg-panel px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-[10px] bg-gradient-to-br from-amber-400 to-accent text-[17px] font-extrabold text-[#1a0e08]">
            A
          </div>
          <div>
            <div className="text-[15px] font-bold">Artraw <span className="text-[8px] font-semibold tracking-[0.2em] text-white/40">STUDIO</span></div>
            <div className="text-[9px] tracking-wide text-white/40">frontend · FL Rack + BandLab Timeline · MCP-controlled</div>
          </div>
        </div>

        <div className="ml-1.5 flex gap-1.5">
          <button type="button" className="grid h-[38px] w-[38px] place-items-center rounded-[11px] border border-transparent bg-accent text-[15px] text-white hover:brightness-110" onClick={handlePlay} title="Play (unlocks audio)">▶</button>
          <button type="button" className="grid h-[38px] w-[38px] place-items-center rounded-[11px] border border-white/10 bg-panel2 text-[13px] hover:border-white/25" onClick={handlePause} title="Pause">❚❚</button>
          <button type="button" className="grid h-[38px] w-[38px] place-items-center rounded-[11px] border border-white/10 bg-panel2 text-[13px] hover:border-white/25" onClick={handleStop} title="Stop">■</button>
        </div>

        <div className="flex items-baseline gap-3 tabular-nums">
          <span className="text-xl font-bold">{project?.bpm ?? '—'} <small className="text-[9px] tracking-[0.15em] text-white/40">BPM</small></span>
          <span className="text-xs text-white/60">{project?.timeSignature ?? '4/4'}</span>
          <span className="text-xs font-semibold text-amber-300">{project?.scale ?? ''}</span>
          <span className="text-xs text-white/60">
            {currentSixteenth < 0 ? '—' : `Bar ${Math.floor(currentBeat / bpb) + 1} · Beat ${Math.floor(currentBeat % bpb) + 1}`}
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-full border border-white/10 bg-panel2 px-3 py-1.5 text-[11px] font-semibold hover:border-white/30 disabled:opacity-50"
            onClick={handleExportMidi}
            disabled={!project}
            title="Download the whole project as a Standard MIDI File (.mid)"
          >
            ⇩ Export .mid
          </button>
          <button
            type="button"
            className="rounded-full border border-white/10 bg-panel2 px-3 py-1.5 text-[11px] font-semibold hover:border-white/30 disabled:opacity-50"
            onClick={handleBounceWav}
            disabled={!project || bouncing}
            title="Record the first 4 bars of the loop from the master bus and download as WAV"
          >
            {bouncing ? '● Bouncing…' : '⇩ Bounce WAV'}
          </button>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border bg-panel2 px-2.5 py-1.5 text-[11px] font-semibold ${wsBadgeClass}`}
            title={`WebSocket bridge ws://localhost:8765${lastSource ? ` · last change: ${lastSource}` : ''}`}
          >
            <span className={`h-[7px] w-[7px] rounded-full ${wsDotClass}`} />
            {wsStatus === 'live' ? 'MCP Live' : wsStatus === 'connecting' ? 'Connecting…' : 'WS Offline'}
          </span>
          <span className={`inline-flex items-center rounded-full border bg-panel2 px-2.5 py-1.5 text-[11px] font-semibold ${audioReady ? 'border-mint/35 text-mint' : 'border-white/10 text-white/40'}`} title="Audio engine unlocked via Play">
            {audioReady ? 'Audio On' : 'Press ▶ for audio'}
          </span>
        </div>
        {bounceError && <span className="w-full text-[11px] text-red-400">{bounceError}</span>}
      </header>

      <nav className="flex flex-wrap items-center gap-2" aria-label="DAW views">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`rounded-full border px-3.5 py-2 text-xs font-semibold ${
              view === tab.id
                ? 'border-transparent bg-accent text-white'
                : 'border-white/10 bg-panel text-white/60 hover:border-white/25 hover:text-white'
            }`}
            onClick={() => useDawStore.getState().setView(tab.id)}
          >
            {tab.label}
          </button>
        ))}
        {lastSource && <span className="ml-auto text-[10px] tabular-nums text-white/40">last change: {lastSource}</span>}
      </nav>

      {!project ? (
        <div className="rounded-2xl border border-white/10 bg-panel p-6 text-sm text-white/60">
          <h2 className="mb-2 text-base font-bold text-white">Waiting for mcp-bridge…</h2>
          <p>
            Start the MCP server (<code className="rounded bg-panel2 px-1">npm --prefix mcp-bridge start</code>) — it serves MCP on
            port 3001 and broadcasts ProjectState at <code className="rounded bg-panel2 px-1">ws://localhost:8765</code>.
          </p>
        </div>
      ) : view === 'rack' ? (
        <ChannelRack
          project={project}
          localSixteenth={localSixteenth}
          selectedChannelId={selectedChannelId}
          onSelect={(id) => useDawStore.getState().selectChannel(id)}
          onPattern={onPattern}
          onInstrument={onInstrument}
        />
      ) : view === 'piano' ? (
        <PianoRoll
          project={project}
          selected={selected}
          localSixteenth={localSixteenth}
          onSelect={(id) => useDawStore.getState().selectChannel(id)}
          onNotes={onNotes}
        />
      ) : (
        <Arrangement
          project={project}
          selectedChannelId={selectedChannelId}
          onSelect={(id) => useDawStore.getState().selectChannel(id)}
          onMixer={onMixer}
        />
      )}
    </div>
  );
}
