import { useEffect, useRef } from 'react';
import { DawEngine } from './audio';
import { useDawStore } from './store';
import type { Channel, MidiNote } from './types';
import ChannelRack from './views/ChannelRack';
import PianoRoll from './views/PianoRoll';
import Arrangement from './views/Arrangement';

const WS_URL = `ws://${window.location.hostname || 'localhost'}:8765`;
const engine = new DawEngine();

export default function App() {
  const project = useDawStore((s) => s.project);
  const wsStatus = useDawStore((s) => s.wsStatus);
  const view = useDawStore((s) => s.view);
  const selectedChannelId = useDawStore((s) => s.selectedChannelId);
  const currentSixteenth = useDawStore((s) => s.currentSixteenth);
  const currentBeat = useDawStore((s) => s.currentBeat);
  const audioReady = useDawStore((s) => s.audioReady);
  const lastSource = useDawStore((s) => s.lastSource);

  const wsRef = useRef<WebSocket | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  // Engine playhead → store.
  useEffect(() => {
    engine.onStep = (sixteenth, beat) => useDawStore.getState().setStep(sixteenth, beat);
  }, []);

  // Bi-directional WebSocket sync with daw-mcp (ws://localhost:8765).
  // Incoming project-update pushes (from ANY MCP tool call) re-render the UI
  // in place — no page reload. Outgoing mixer/pattern/notes/transport edits
  // go through the same socket and are broadcast back by the server.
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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div>
            <div className="brand-name">Artraw <span>STUDIO</span></div>
            <div className="brand-sub">daw-web · FL Rack + BandLab Timeline · MCP-controlled</div>
          </div>
        </div>

        <div className="transport">
          <button type="button" className="t-btn play" onClick={handlePlay} title="Play (unlocks audio)">▶</button>
          <button type="button" className="t-btn" onClick={handlePause} title="Pause">❚❚</button>
          <button type="button" className="t-btn" onClick={handleStop} title="Stop">■</button>
        </div>

        <div className="transport-meta">
          <span className="bpm">{project?.bpm ?? '—'} <small>BPM</small></span>
          <span className="sig">{project?.timeSignature ?? '4/4'}</span>
          <span className="scale">{project?.scale ?? ''}</span>
          <span className="position">
            {currentSixteenth < 0 ? '—' : `Bar ${Math.floor(currentBeat / bpb) + 1} · Beat ${Math.floor(currentBeat % bpb) + 1}`}
          </span>
        </div>

        <div className={`ws-badge ${wsStatus}`} title={`WebSocket bridge ws://localhost:8765${lastSource ? ` · last change: ${lastSource}` : ''}`}>
          <span className="dot" />
          {wsStatus === 'live' ? 'MCP Live' : wsStatus === 'connecting' ? 'Connecting…' : 'WS Offline'}
        </div>
        <div className={`audio-badge ${audioReady ? 'on' : ''}`} title="Audio engine unlocked via Play">
          {audioReady ? 'Audio On' : 'Press ▶ for audio'}
        </div>
      </header>

      <nav className="view-tabs" aria-label="DAW views">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`view-tab ${view === tab.id ? 'active' : ''}`}
            onClick={() => useDawStore.getState().setView(tab.id)}
          >
            {tab.label}
          </button>
        ))}
        {lastSource && <span className="last-source">last change: {lastSource}</span>}
      </nav>

      {!project ? (
        <div className="panel empty">
          <h2>Waiting for daw-mcp…</h2>
          <p>Start the MCP server (<code>npm --prefix daw-mcp start</code>) — it serves MCP on port 3001 and broadcasts ProjectState at <code>ws://localhost:8765</code>.</p>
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
