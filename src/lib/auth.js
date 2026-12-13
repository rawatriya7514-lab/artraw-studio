import { apiUrl, getServerBaseUrl, isNativePlatform } from './serverSettings';

/**
 * Google sign-in client.
 *
 *  - Web: Google Identity Services renders the official button; the ID
 *    token goes to POST /api/auth/google, which verifies it server-side
 *    (first login = sign-up) and returns an Artraw session token.
 *  - Native APK: GIS popups don't work reliably in a WebView, so the
 *    OAuth code flow runs in the system browser against the configured
 *    server; the server deep-links the session back (artrawstudio://auth).
 *
 * The Google client id comes from /api/auth/config, falling back to the
 * build-time VITE_GOOGLE_CLIENT_ID baked into web/APK builds by CI.
 */

export const SESSION_KEY = 'artraw.session';
export const AUTH_EVENT = 'artraw:auth-changed';
const OAUTH_STATE_KEY = 'artraw.oauthState';

const memory = new Map();
function storageGet(key) {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch { /* fall through */ }
  return memory.has(key) ? memory.get(key) : null;
}
function storageSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return;
    }
  } catch { /* fall through */ }
  if (value === null) memory.delete(key);
  else memory.set(key, value);
}

const bakedClientId = () => {
  try {
    return import.meta.env?.VITE_GOOGLE_CLIENT_ID || '';
  } catch {
    return '';
  }
};

export function getSession() {
  try {
    const raw = storageGet(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session?.token) return null;
    // Client-side expiry is UX only; the server is the authority (/me).
    const payload = session.token.split('.')[1];
    if (payload) {
      const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.exp && claims.exp * 1000 < Date.now()) return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function setSession(session) {
  storageSet(SESSION_KEY, session ? JSON.stringify(session) : null);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(AUTH_EVENT, { detail: session }));
  return session;
}

export const clearSession = () => setSession(null);

const authHeaders = () => {
  const session = getSession();
  return session?.token ? { Authorization: `Bearer ${session.token}` } : {};
};

/** { enabled, clientId } — server config first, baked build var as fallback. */
export async function fetchGoogleConfig() {
  const baked = bakedClientId();
  const url = apiUrl('/api/auth/config');
  if (!url) return { enabled: Boolean(baked), clientId: baked || null };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout?.(4000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    return {
      enabled: Boolean(body.google?.enabled || baked),
      clientId: body.google?.clientId || baked || null,
    };
  } catch {
    return { enabled: Boolean(baked), clientId: baked || null };
  }
}

function requireApi(path) {
  const url = apiUrl(path);
  if (!url) {
    const error = new Error(
      'Google sign-in needs a server to verify your account. Open Settings → Server and connect your Artraw server (e.g. http://localhost:3000), then try again.',
    );
    error.code = 'SERVER_REQUIRED';
    throw error;
  }
  return url;
}

/** POST an ID token to the server; stores the session on success. */
export async function loginWithGoogleIdToken(idToken) {
  const res = await fetch(requireApi('/api/auth/google'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || `Sign-in failed (HTTP ${res.status}).`);
  return setSession({ token: body.token, user: body.user, isNewUser: Boolean(body.isNewUser) });
}

/** Validate a stored/bounced session token via GET /api/auth/me. */
export async function loginWithSessionToken(token) {
  const res = await fetch(requireApi('/api/auth/me'), { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || 'This session is no longer valid. Please sign in again.');
  return setSession({ token, user: body.user });
}

export async function signOut() {
  const url = apiUrl('/api/auth/logout');
  if (url) {
    try {
      await fetch(url, { method: 'POST', headers: authHeaders() });
    } catch { /* stateless anyway */ }
  }
  clearSession();
}

// ——— Google Identity Services (web) ———

let gisPromise = null;
function loadGisScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Google sign-in is only available in the browser.'));
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisPromise = null;
        reject(new Error('Could not load Google sign-in (no connection?). Check your internet and try again.'));
      };
      document.head.appendChild(script);
    });
  }
  return gisPromise;
}

/** Render the official Google button into `container`; onCredential(idToken). */
export async function renderGoogleButton(container, { clientId, onCredential, onError }) {
  await loadGisScript();
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: (response) => {
      if (response?.credential) onCredential(response.credential);
      else onError?.(new Error('Google sign-in was cancelled.'));
    },
    auto_select: false,
    cancel_on_tap_outside: true,
  });
  container.innerHTML = '';
  window.google.accounts.id.renderButton(container, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    text: 'continue_with',
    shape: 'pill',
    width: 280,
  });
}

// ——— Native APK flow: OAuth in the system browser + deep link back ———

export async function startNativeGoogleSignIn() {
  const base = getServerBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  if (!base || isNativePlatform() && !getServerBaseUrl()) {
    const error = new Error('Connect a server first (TopBar → Server), then sign in with Google.');
    error.code = 'SERVER_REQUIRED';
    throw error;
  }
  const stateToken = Math.random().toString(36).slice(2) + Date.now().toString(36);
  storageSet(OAUTH_STATE_KEY, stateToken);
  const res = await fetch(`${base}/api/auth/google/url?state=${encodeURIComponent(`native:${stateToken}`)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error(body.error?.message || 'Google sign-in is not configured on this server.');
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url: body.url });
  return true;
}

/**
 * Handle an artrawstudio://auth?token=…&state=… deep link (called from the
 * Capacitor App plugin listener). Returns true when it consumed the link.
 */
export async function handleAuthDeepLink(url) {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== 'artrawstudio:' || parsed.pathname !== '//auth' && !String(url).includes('auth')) return false;
    const token = parsed.searchParams.get('token');
    if (!token) return false;
    const expectedState = storageGet(OAUTH_STATE_KEY);
    if (expectedState && parsed.searchParams.get('state') !== expectedState) return false;
    storageSet(OAUTH_STATE_KEY, null);
    await loginWithSessionToken(token);
    return true;
  } catch {
    return false;
  }
}

/** Web callback landed on /?auth_token=… — finish login and clean the URL. */
export async function handleAuthRedirectOnLoad() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('auth_token');
  if (!token) return null;
  params.delete('auth_token');
  const clean = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${clean ? `?${clean}` : ''}${window.location.hash}`);
  return loginWithSessionToken(token);
}
