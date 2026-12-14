/**
 * WebSocket bridge — every ProjectState mutation is broadcast to connected
 * DAW frontends at ws://localhost:8765 so step triggers, piano-roll notes
 * and mixer faders animate in real time while MCP tools execute.
 *
 * Frontend → server messages are also accepted (mixer moves, transport
 * buttons) and applied through the same store commit path:
 *   { type: 'mixer',   channelId, patch: { volume?, pan?, filterCutoff?, reverbWet?, delayWet? } }
 *   { type: 'transport', action: 'play' | 'stop' | 'pause', loop? }
 *   { type: 'ping' } → { type: 'pong' }
 */
import { WebSocketServer, WebSocket } from 'ws';
import { INSTRUMENTS, midiToName, type ProjectStore } from './state.js';

export const WS_PORT = Number(process.env.WS_PORT) || 8765;

export function startWsBridge(store: ProjectStore, port: number = WS_PORT): WebSocketServer {
  const wss = new WebSocketServer({ host: '0.0.0.0', port });
  const clients = new Set<WebSocket>();

  const send = (ws: WebSocket, payload: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify(payload)); } catch { /* closing */ }
    }
  };

  const broadcast = (payload: unknown) => {
    for (const ws of clients) send(ws, payload);
  };

  store.onChange = (state, source) => {
    broadcast({ type: 'project-update', source, project: state });
  };

  wss.on('listening', () => console.error(`[daw-bridge] ws://0.0.0.0:${port} ready`));
  wss.on('error', (error) => console.error('[daw-bridge] error:', error.message));

  wss.on('connection', (ws) => {
    clients.add(ws);
    (ws as any).isAlive = true;
    send(ws, { type: 'state', project: store.state });
    ws.on('pong', () => { (ws as any).isAlive = true; });

    ws.on('message', (data) => {
      let msg: any;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        send(ws, { type: 'pong' });
      } else if (msg.type === 'mixer' && msg.channelId) {
        const channel = store.findChannel(String(msg.channelId));
        if (!channel || !msg.patch || typeof msg.patch !== 'object') return;
        store.commit((s) => {
          const target = s.channels.find((c) => c.id === channel.id);
          if (!target) return;
          const patch = msg.patch as Record<string, unknown>;
          const num = (v: unknown, min: number, max: number) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
          };
          const volume = num(patch.volume, 0, 100);
          const pan = num(patch.pan, -50, 50);
          const filterCutoff = num(patch.filterCutoff, 40, 18000);
          const reverbWet = num(patch.reverbWet, 0, 100);
          const delayWet = num(patch.delayWet, 0, 100);
          if (volume !== null) target.mixer.volume = volume;
          if (pan !== null) target.mixer.pan = pan;
          if (filterCutoff !== null) target.mixer.filterCutoff = filterCutoff;
          if (reverbWet !== null) target.mixer.reverbWet = reverbWet;
          if (delayWet !== null) target.mixer.delayWet = delayWet;
          if (typeof patch.muted === 'boolean') target.mixer.muted = patch.muted;
          if (typeof patch.solo === 'boolean') target.mixer.solo = patch.solo;
        }, 'client-mixer');
      } else if (msg.type === 'transport' && ['play', 'stop', 'pause'].includes(msg.action)) {
        store.commit((s) => {
          s.transport.action = msg.action === 'play' ? 'playing' : msg.action === 'pause' ? 'paused' : 'stopped';
          if (msg.loop && typeof msg.loop === 'object') {
            s.transport.loop = {
              enabled: Boolean(msg.loop.enabled ?? true),
              startBar: Math.max(0, Number(msg.loop.startBar) || 0),
              endBar: Math.max(1, Number(msg.loop.endBar) || 4),
            };
          }
        }, 'client-transport');
      } else if (msg.type === 'pattern' && msg.channelId && Array.isArray(msg.steps)) {
        // Interactive Channel Rack edits from the web UI.
        const channel = store.findChannel(String(msg.channelId));
        if (!channel) return;
        const steps = (msg.steps as unknown[]).slice(0, 32).map((v) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.min(127, Math.max(0, Math.round(n))) : 0;
        });
        if (!steps.length) return;
        store.commit((s) => {
          const target = s.channels.find((c) => c.id === channel.id);
          if (!target) return;
          const length = (steps.length > 16 ? 32 : 16) as 16 | 32;
          target.pattern = { length, steps: Array.from({ length }, (_, i) => steps[i] ?? 0) };
        }, 'client-pattern');
      } else if (msg.type === 'notes' && msg.channelId && Array.isArray(msg.notes)) {
        // Interactive Piano Roll edits from the web UI (full note list replace).
        const channel = store.findChannel(String(msg.channelId));
        if (!channel) return;
        const notes = (msg.notes as any[]).slice(0, 512).flatMap((n) => {
          const pitch = Math.round(Number(n?.pitch));
          const startBeat = Number(n?.startBeat);
          if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || !Number.isFinite(startBeat) || startBeat < 0) return [];
          return [{
            pitch,
            name: midiToName(pitch),
            startBeat,
            durationBeats: Math.min(64, Math.max(0.05, Number(n.durationBeats ?? 1) || 1)),
            velocity: Math.min(127, Math.max(1, Math.round(Number(n.velocity ?? 100) || 100))),
          }];
        });
        store.commit((s) => {
          const target = s.channels.find((c) => c.id === channel.id);
          if (!target) return;
          const byKey = new Map<string, (typeof notes)[number]>();
          for (const note of notes) byKey.set(`${note.startBeat}:${note.pitch}`, note);
          target.notes = [...byKey.values()].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
        }, 'client-notes');
      } else if (msg.type === 'instrument' && msg.channelId && (INSTRUMENTS as readonly string[]).includes(String(msg.instrument))) {
        const channel = store.findChannel(String(msg.channelId));
        if (!channel) return;
        store.commit((s) => {
          const target = s.channels.find((c) => c.id === channel.id);
          if (target) target.instrument = msg.instrument;
        }, 'client-instrument');
      }
    });

    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if ((ws as any).isAlive === false) {
        try { ws.terminate(); } catch { /* noop */ }
        clients.delete(ws);
        continue;
      }
      (ws as any).isAlive = false;
      try { ws.ping(); } catch { /* noop */ }
    }
  }, 30000);
  heartbeat.unref?.();
  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}
