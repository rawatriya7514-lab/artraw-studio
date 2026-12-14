/**
 * Browser half of the live DAW ↔ MCP/agent WebSocket bridge.
 *
 * Connects to ws://localhost:8765 (same host as the page, ws port 8765)
 * and keeps the store in sync with server-side changes made by MCP tools
 * or the producer agent:
 *   - `project-update`  → applied via applyProducerProject (local audio
 *     buffers survive; seqPattern / notes / mixer ride along)
 *   - `transport`       → play / stop / pause driven through store actions
 *
 * Connection state is mirrored into the Zustand store (`mcpStatus`:
 * 'live' | 'connecting' | 'offline') so the Top Bar can show a live badge.
 * Reconnects with backoff; a missing bridge (offline APK, preview without
 * server) simply leaves the badge 'offline' and the app fully functional.
 */
import { useDawStore } from '../store/useDawStore';
import { applyProducerProject } from '../agent/producerClient';

const WS_URL = (() => {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  // Dev/preview on the same machine: bridge lives on 8765 next to the API.
  return `${proto}//${window.location.hostname || 'localhost'}:8765`;
})();

let socket = null;
let reconnectTimer = null;
let reconnectDelay = 1000;
let started = false;

function setStatus(status) {
  try {
    useDawStore.setState({ mcpStatus: status });
  } catch {
    /* store not ready yet */
  }
}

function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'project-update' && msg.project && msg.source !== 'browser') {
    applyProducerProject(msg.project);
    return;
  }

  if (msg.type === 'transport') {
    const state = useDawStore.getState();
    if (msg.action === 'play' && !state.transport.playing) state.togglePlay();
    if (msg.action === 'pause' && state.transport.playing) state.pause();
    if (msg.action === 'stop') {
      state.pause();
      useDawStore.setState((s) => ({ playhead: 0, transport: { ...s.transport, playing: false, recording: false } }));
    }
  }
}

function connect() {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  setStatus('connecting');
  try {
    socket = new WebSocket(WS_URL);
  } catch {
    scheduleReconnect();
    return;
  }

  socket.onopen = () => {
    reconnectDelay = 1000;
    setStatus('live');
    try {
      socket.send(JSON.stringify({ type: 'hello', clientId: 'browser' }));
    } catch { /* noop */ }
  };

  socket.onmessage = (event) => handleMessage(event.data);

  socket.onclose = () => {
    socket = null;
    setStatus('offline');
    scheduleReconnect();
  };

  socket.onerror = () => {
    try { socket.close(); } catch { /* noop */ }
  };
}

function scheduleReconnect() {
  if (!started) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, reconnectDelay);
  reconnectDelay = Math.min(15000, reconnectDelay * 2);
}

/** Start the bridge (call once from App). Safe to call repeatedly. */
export function startWsBridge() {
  if (started) return;
  started = true;
  connect();
}

/** Push the live browser session state to other clients (debounced by caller). */
export function publishBrowserState(projectId = null) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const state = useDawStore.getState();
  try {
    socket.send(JSON.stringify({
      type: 'project-state',
      projectId,
      project: {
        transport: state.transport,
        playhead: state.playhead,
        tracks: state.tracks,
        clips: state.clips,
        seqPattern: state.seqPattern,
        selectedTrackId: state.selectedTrackId,
        selectedClipId: state.selectedClipId,
      },
    }));
  } catch { /* noop */ }
}

export function sendTransport(action) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  try { socket.send(JSON.stringify({ type: 'transport', action })); } catch { /* noop */ }
}
