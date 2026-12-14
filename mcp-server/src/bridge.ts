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
import type { ProjectStore } from './state.js';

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
