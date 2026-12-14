/**
 * Artraw WebSocket bridge — live DAW ↔ MCP/agent state sync.
 *
 * Listens on ws://localhost:8765 (configurable via WS_PORT). Browser clients
 * connect, announce their project, and receive `project-update` messages
 * whenever a saved project changes (MCP tools, REST agent, other clients).
 * Clients can also send `project-state` to publish their live session and
 * `transport` commands, which are relayed to every other connected client.
 *
 * Message shapes (JSON):
 *   client → server: { type: 'hello', clientId, projectId? }
 *                    { type: 'project-state', projectId?, project }
 *                    { type: 'transport', action: 'play'|'stop'|'pause' }
 *                    { type: 'ping' }
 *   server → client: { type: 'welcome', clientId, clients }
 *                    { type: 'project-update', projectId, project, source }
 *                    { type: 'transport', action }
 *                    { type: 'clients', count }
 *                    { type: 'pong' }
 */
import { WebSocketServer } from 'ws';

export const WS_DEFAULT_PORT = 8765;

const clients = new Set();

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    try { ws.send(JSON.stringify(payload)); } catch { /* socket closing */ }
  }
}

function broadcast(payload, except = null) {
  for (const client of clients) {
    if (client !== except) send(client, payload);
  }
}

export function getWsClientCount() {
  return clients.size;
}

/** Publish a project change to every connected browser (call after saves). */
export function broadcastProjectUpdate(projectId, project, source = 'server') {
  broadcast({ type: 'project-update', projectId, project, source });
}

export function startWsBridge({ port = WS_DEFAULT_PORT, host = '127.0.0.1' } = {}) {
  const wss = new WebSocketServer({ host, port });

  wss.on('listening', () => {
    console.log(`[artraw-ws] bridge listening on ws://${host}:${port}`);
  });

  wss.on('error', (error) => {
    console.error('[artraw-ws] bridge error:', error.message);
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.isAlive = true;
    send(ws, { type: 'welcome', clients: clients.size });
    broadcast({ type: 'clients', count: clients.size }, ws);

    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(String(data)); } catch { return; }
      switch (msg?.type) {
        case 'ping':
          send(ws, { type: 'pong' });
          break;
        case 'hello':
          ws.projectId = msg.projectId || null;
          send(ws, { type: 'welcome', clients: clients.size, projectId: ws.projectId });
          break;
        case 'project-state':
          if (msg.projectId) ws.projectId = msg.projectId;
          broadcast({ type: 'project-update', projectId: ws.projectId, project: msg.project, source: 'browser' }, ws);
          break;
        case 'transport':
          if (['play', 'stop', 'pause'].includes(msg.action)) {
            broadcast({ type: 'transport', action: msg.action }, ws);
          }
          break;
        default:
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      broadcast({ type: 'clients', count: clients.size });
    });

    ws.on('error', () => {
      clients.delete(ws);
    });
  });

  // Heartbeat eviction of dead sockets.
  const interval = setInterval(() => {
    for (const ws of clients) {
      if (ws.isAlive === false) {
        try { ws.terminate(); } catch { /* noop */ }
        clients.delete(ws);
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* noop */ }
    }
  }, 30000);
  interval.unref?.();

  wss.on('close', () => clearInterval(interval));

  return wss;
}
