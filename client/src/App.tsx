import { useEffect, useMemo, useRef, useState } from 'react';
import { DawEngine } from './audio';
import type { Channel, ProjectState } from './types';
import { SECTION_COLORS, totalBars } from './types';

const WS_URL = `ws://${window.location.hostname || 'localhost'}:8765`;

const engine = new DawEngine();

export default function App() {
  const [project, setProject] = useState<ProjectState | null>(null);
  const [wsStatus, setWsStatus] = useState<'live' | 'connecting' | 'offline'>('connecting');
  const [currentSixteenth, setCurrentSixteenth] = useState(-1);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [audioReady, setAudioReady] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const projectRef = useRef<ProjectState | null>(null);

  useEffect(() => {
    engine.onStep = (sixteenth, beat) => {
      setCurrentSixteenth(sixteenth);
      setCurrentBeat(beat);
    };
  }, []);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (closed) return;
      setWsStatus('connecting');
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => setWsStatus('live');
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg && (msg.type === 'state' || msg.type === 'project-update') && msg.project) {
            projectRef.current = msg.project;
            setProject(msg.project);
            engine.setProject(msg.project);
          }
        } catch { /* ignore malformed frames */ }
      };
      ws.onclose = () => {
        if (closed) return;
        setWsStatus('offline');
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

  useEffect(() => {
    if (!selectedChannelId && project?.channels[0]) setSelectedChannelId(project.channels[0].id);
    if (project && selectedChannelId && !project.channels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(project.channels[0]?.id ?? null);
    }
  }, [project, selectedChannelId]);

  const send = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify(payload)); } catch { /* noop */ }
    }
  };

  const handlePlay = async () => {
    if (!engine.unlocked) {
      await engine.unlock();
      setAudioReady(true);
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

  const sendMixer = (channel: Channel, patch: Partial<Channel['mixer']>) => {
    send({ type: 'mixer', channelId: channel.id, patch });
  };

  const bars = project ? totalBars(project) : 4;
  const selected = project?.channels.find((c) => c.id === selectedChannelId) ?? null;
  const loop = project?.transport.loop;
  const loopSixteenths = loop?.enabled ? Math.max(16, (loop.endBar - loop.startBar) * (project?.beatsPerBar || 4) * 4) : bars * 16;
  const localSixteenth = currentSixteenth < 0
    ? -1
    : (((currentSixteenth - (loop?.enabled ? loop.startBar * (project?.beatsPerBar || 4) * 4 : 0)) % loopSixteenths) + loopSixteenths) % loopSixteenths;

  const piano = useMemo(() => {
    if (!selected || !selected.notes.length) return null;
    const pitches = selected.notes.map((n) => n.pitch);
    const min = Math.max(0, Math.min(...pitches) - 2);
    const max = Math.min(127, Math.max(...pitches) + 2);
    const maxBeat = Math.max(loop?.enabled ? (loop.endBar - loop.startBar) * (project?.beatsPerBar || 4) : bars * 4,
      ...selected.notes.map((n) => n.startBeat + n.durationBeats));
    return { min, max, maxBeat };
  }, [selected, bars, loop, project]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">A</div>
          <div>
            <div className="brand-name">Artraw <span>STUDIO</span></div>
            <div className="brand-sub">AI-native DAW client · Tone.js</div>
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
            {currentSixteenth < 0 ? '—' : `Bar ${Math.floor(currentBeat / (project?.beatsPerBar || 4)) + 1} · Beat ${Math.floor(currentBeat % (project?.beatsPerBar || 4)) + 1}`}
          </span>
        </div>

        <div className={`ws-badge ${wsStatus}`} title="WebSocket bridge ws://localhost:8765">
          <span className="dot" />
          {wsStatus === 'live' ? 'MCP Live' : wsStatus === 'connecting' ? 'Connecting…' : 'WS Offline'}
        </div>
        <div className={`audio-badge ${audioReady ? 'on' : ''}`} title="Audio engine unlocked via Play">
          {audioReady ? 'Audio On' : 'Press ▶ for audio'}
        </div>
      </header>

      {!project ? (
        <div className="empty">
          <h2>Waiting for DAW server…</h2>
          <p>Start the MCP server (<code>npm --prefix mcp-server start</code>) — it broadcasts ProjectState at <code>ws://localhost:8765</code> and serves MCP on port 3001.</p>
        </div>
      ) : (
        <>
          <section className="panel timeline-panel">
            <div className="panel-head">
              <span>Arrangement — {project.name}</span>
              <span className="hint">{bars} bars · loop {loop?.enabled ? `${loop.startBar + 1}–${loop.endBar}` : 'off'}</span>
            </div>
            <div className="timeline" style={{ gridTemplateColumns: `repeat(${bars}, 1fr)` }}>
              {project.timeline.map((clip) => {
                const channel = project.channels.find((c) => c.id === clip.channelId);
                return (
                  <div
                    key={clip.id}
                    className="clip"
                    style={{
                      gridColumn: `${clip.startBar + 1} / span ${Math.max(1, Math.round(clip.lengthBars))}`,
                      background: `${SECTION_COLORS[clip.section] ?? '#888'}33`,
                      borderColor: SECTION_COLORS[clip.section] ?? '#888',
                    }}
                    title={`${clip.section} · ${channel?.name ?? clip.channelId}`}
                  >
                    <span className="clip-section">{clip.section}</span>
                    <span className="clip-channel">{channel?.name}</span>
                  </div>
                );
              })}
              {project.timeline.length === 0 && <div className="timeline-empty">No clips yet — use daw_arrange_timeline</div>}
            </div>
          </section>

          <section className="panel rack-panel">
            <div className="panel-head">
              <span>Channel Rack &amp; Steps</span>
              <span className="hint">velocity shades · playhead animates from MCP state</span>
            </div>
            {project.channels.length === 0 && <div className="empty-inline">No channels — use daw_add_channel</div>}
            <div className="rack">
              {project.channels.map((channel) => (
                <div
                  key={channel.id}
                  className={`rack-row ${selectedChannelId === channel.id ? 'selected' : ''}`}
                  onClick={() => setSelectedChannelId(channel.id)}
                >
                  <div className="rack-label">
                    <span className="chip" style={{ background: channel.color }}>{channel.instrument}</span>
                    <span className="rack-name">{channel.name}</span>
                    <span className="rack-notes">{channel.notes.length} notes</span>
                  </div>
                  <div className="steps" style={{ gridTemplateColumns: `repeat(${channel.pattern.length}, 1fr)` }}>
                    {channel.pattern.steps.map((velocity, i) => {
                      const active = localSixteenth >= 0 && i === localSixteenth % channel.pattern.length;
                      return (
                        <div
                          key={i}
                          className={`step ${velocity > 0 ? 'on' : ''} ${active ? 'now' : ''} ${i % 4 === 0 ? 'beat' : ''}`}
                          style={velocity > 0 ? { background: channel.color, opacity: 0.35 + (velocity / 127) * 0.65 } : undefined}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="split">
            <section className="panel piano-panel">
              <div className="panel-head">
                <span>Piano Roll{selected ? ` — ${selected.name}` : ''}</span>
                <span className="hint">notes from daw_compose_midi</span>
              </div>
              {selected && piano ? (
                <div className="piano">
                  <div className="piano-grid" style={{ ['--rows' as string]: piano.max - piano.min + 1 }}>
                    {selected.notes.map((note, i) => (
                      <div
                        key={`${note.pitch}-${note.startBeat}-${i}`}
                        className="note-block"
                        style={{
                          left: `${(note.startBeat / piano.maxBeat) * 100}%`,
                          width: `${(note.durationBeats / piano.maxBeat) * 100}%`,
                          bottom: `${((note.pitch - piano.min) / (piano.max - piano.min + 1)) * 100}%`,
                          background: selected.color,
                          opacity: 0.45 + (note.velocity / 127) * 0.55,
                        }}
                        title={`${note.name} · beat ${note.startBeat} · vel ${note.velocity}`}
                      />
                    ))}
                    {localSixteenth >= 0 && (
                      <div
                        className="playhead"
                        style={{ left: `${(((loop?.enabled ? loop.startBar * (project.beatsPerBar || 4) : 0) + localSixteenth / 4) / piano.maxBeat) * 100}%` }}
                      />
                    )}
                  </div>
                  <div className="piano-range">
                    <span>{piano.min}</span>
                    <span>MIDI pitch range</span>
                    <span>{piano.max}</span>
                  </div>
                </div>
              ) : (
                <div className="empty-inline">Select a channel with notes, or compose with daw_compose_midi</div>
              )}
            </section>

            <section className="panel mixer-panel">
              <div className="panel-head">
                <span>Mixer</span>
                <span className="hint">moves broadcast back to the MCP server</span>
              </div>
              <div className="mixer">
                {project.channels.map((channel) => (
                  <div
                    key={channel.id}
                    className={`strip ${selectedChannelId === channel.id ? 'selected' : ''}`}
                    onClick={() => setSelectedChannelId(channel.id)}
                  >
                    <div className="strip-name" style={{ color: channel.color }}>{channel.name}</div>
                    <label>
                      Vol {Math.round(channel.mixer.volume)}
                      <input
                        type="range" min={0} max={100} step={1} value={channel.mixer.volume}
                        onChange={(e) => sendMixer(channel, { volume: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Pan {channel.mixer.pan > 0 ? `R${channel.mixer.pan}` : channel.mixer.pan < 0 ? `L${-channel.mixer.pan}` : 'C'}
                      <input
                        type="range" min={-50} max={50} step={1} value={channel.mixer.pan}
                        onChange={(e) => sendMixer(channel, { pan: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Cutoff {Math.round(channel.mixer.filterCutoff)}Hz
                      <input
                        type="range" min={40} max={18000} step={10} value={channel.mixer.filterCutoff}
                        onChange={(e) => sendMixer(channel, { filterCutoff: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Verb {Math.round(channel.mixer.reverbWet)}%
                      <input
                        type="range" min={0} max={100} step={1} value={channel.mixer.reverbWet}
                        onChange={(e) => sendMixer(channel, { reverbWet: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      Delay {Math.round(channel.mixer.delayWet)}%
                      <input
                        type="range" min={0} max={100} step={1} value={channel.mixer.delayWet}
                        onChange={(e) => sendMixer(channel, { delayWet: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
