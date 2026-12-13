import { Capacitor } from '@capacitor/core';

/**
 * Where the web app talks to the optional Artraw backend (producer agent,
 * uploads, MCP). Three modes:
 *
 *   - 'offline'     Native APK with no server configured (the default on
 *                   Android). The built-in Web Audio engine + the local
 *                   producer responder run everything standalone — zero
 *                   network, zero server process required.
 *   - 'custom'      A user-entered server base URL (Settings modal), e.g.
 *                   a Termux-local server at http://localhost:3000 or any
 *                   remote API/MCP host. Persisted in localStorage.
 *   - 'same-origin' Plain web dev/prod serving: relative /api calls hit
 *                   whatever origin served the page (Vite proxy included).
 *
 * A build-time VITE_SERVER_URL env var also seeds 'custom' mode when no
 * user setting exists yet.
 */

export const SERVER_URL_KEY = 'artraw.serverUrl';
export const SERVER_SETTINGS_EVENT = 'artraw:server-settings-changed';
export const DEFAULT_LOCAL_SERVER_URL = 'http://localhost:3000';

const memoryStore = new Map();

function storageGet(key) {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch {
    // Access can throw in locked-down WebViews; fall through to memory.
  }
  return memoryStore.has(key) ? memoryStore.get(key) : null;
}

function storageSet(key, value) {
  memoryStore.set(key, value);
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  } catch {
    // Memory copy above keeps the session working.
  }
}

/** True inside the Capacitor Android/iOS shell (not a desktop browser). */
export function isNativePlatform() {
  try {
    if (Capacitor?.getPlatform) return Capacitor.getPlatform() !== 'web';
  } catch {
    // fall through
  }
  return typeof window !== 'undefined' && Boolean(window.Capacitor?.getPlatform?.() !== 'web' && window.Capacitor?.getPlatform?.());
}

/**
 * Normalises a user-entered server URL: trims, drops a trailing slash and
 * any query/hash, requires http(s). Returns '' for "no custom server".
 * Throws TypeError on a malformed URL so the UI can show the mistake.
 */
export function normalizeServerUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TypeError(`"${raw}" is not a valid URL. Try http://localhost:3000`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('Server URL must start with http:// or https://');
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${path}`;
}

function envServerUrl() {
  try {
    const raw = import.meta.env?.VITE_SERVER_URL;
    return raw ? normalizeServerUrl(raw) : '';
  } catch {
    return '';
  }
}

export function getStoredServerUrl() {
  const stored = storageGet(SERVER_URL_KEY);
  if (stored) {
    try {
      return normalizeServerUrl(stored);
    } catch {
      return '';
    }
  }
  return envServerUrl();
}

export function setStoredServerUrl(value) {
  const normalized = normalizeServerUrl(value);
  storageSet(SERVER_URL_KEY, normalized || null);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SERVER_SETTINGS_EVENT, { detail: { serverUrl: normalized } }));
  }
  return normalized;
}

export function getServerMode() {
  if (getStoredServerUrl()) return 'custom';
  return isNativePlatform() ? 'offline' : 'same-origin';
}

/** Base URL for API calls ('' = same-origin). In offline mode callers must not fetch at all. */
export function getServerBaseUrl() {
  return getStoredServerUrl();
}

/**
 * Full URL for an API path such as '/api/agent/command', or null in offline
 * mode (native app, no server configured) — the signal to stay local.
 */
export function apiUrl(path = '') {
  if (getServerMode() === 'offline') return null;
  const cleanPath = String(path).startsWith('/') ? String(path) : `/${path}`;
  return `${getServerBaseUrl()}${cleanPath}`;
}

export function isOfflineMode() {
  return getServerMode() === 'offline';
}

/** GET <base>/api/health with a hard timeout; never throws. */
export async function checkServerHealth(baseUrl, { timeoutMs = 4000 } = {}) {
  const base = (() => {
    try { return normalizeServerUrl(baseUrl); } catch { return null; }
  })();
  if (base === null) return { ok: false, error: 'Enter a valid http(s) server URL first.' };
  const started = Date.now();
  const controller = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  try {
    const res = await fetch(`${base}/api/health`, { signal: controller });
    const latencyMs = Date.now() - started;
    if (!res.ok) return { ok: false, status: res.status, latencyMs, error: `Server answered HTTP ${res.status}` };
    const body = await res.json().catch(() => ({}));
    return {
      ok: true,
      status: res.status,
      latencyMs,
      service: body.service || 'artraw-studio-api',
      storage: body.storage || null,
      mcp: body.mcp || null,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? `No answer within ${timeoutMs}ms — is the server running at ${base}?`
        : `Could not reach ${base} (${error?.message || 'network error'})`,
    };
  }
}
