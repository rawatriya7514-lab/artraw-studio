import crypto from 'node:crypto';
import { badRequest, HttpError } from './errors.js';
import { getDb } from './db.js';

/**
 * Google sign-in + Artraw session tokens.
 *
 * Two entry points, one account:
 *  - Web / GIS: the browser gets a Google ID token (credential) from
 *    Google Identity Services; we verify it against Google's tokeninfo
 *    endpoint (audience, issuer, expiry, verified email) server-side.
 *  - Native APK: the system browser runs the OAuth code flow against
 *    this server's /api/auth/callback, which exchanges the code, then
 *    deep-links the session token back into the app
 *    (artrawstudio://auth?token=…).
 *
 * First Google login creates the user row (sign-up); later logins reuse
 * it (found by google_sub, then by verified email). Sessions are HS256
 * JWTs signed with AUTH_SECRET — no extra dependency.
 */

const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

export const GOOGLE_SCOPES = 'openid email profile';

const http = (fetchImpl) => fetchImpl || globalThis.fetch;
const b64url = (input) => Buffer.from(input).toString('base64url');
const fromB64url = (input) => Buffer.from(input, 'base64url');

function sessionSecret(config) {
  const secret = config?.auth?.sessionSecret || '';
  // Dev fallback keeps local Termux runs working without env setup; the
  // secret only ever signs tokens for users of this same server process.
  return secret || 'artraw-dev-secret-change-me';
}

// ——— Session JWT (HS256, node:crypto only) ———

export function signSessionToken(config, user) {
  const now = Math.floor(Date.now() / 1000);
  const ttl = Number(config?.auth?.sessionTtlSeconds) || 60 * 60 * 24 * 30;
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      sub: String(user.id),
      username: user.username,
      email: user.email || null,
      provider: user.authProvider || 'local',
      iat: now,
      exp: now + ttl,
    }),
  );
  const signature = crypto
    .createHmac('sha256', sessionSecret(config))
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifySessionToken(config, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = crypto
    .createHmac('sha256', sessionSecret(config))
    .update(`${header}.${payload}`)
    .digest();
  let given;
  try {
    given = fromB64url(signature);
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(fromB64url(payload).toString('utf8'));
    if (!claims?.sub) return null;
    if (claims.exp && Math.floor(Date.now() / 1000) > claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

export function requireGoogleConfigured(config) {
  if (!config?.auth?.googleClientId) {
    throw new HttpError(
      503,
      'GOOGLE_NOT_CONFIGURED',
      'Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID (Google Cloud Console → OAuth 2.0 Web client) and restart.',
    );
  }
}

// ——— Google verification ———

/** Verify a Google ID token via tokeninfo; returns a normalized profile. */
export async function verifyGoogleIdToken(config, idToken, fetchImpl) {
  requireGoogleConfigured(config);
  if (!idToken || typeof idToken !== 'string') throw badRequest('Google `idToken` is required.');
  const fetcher = http(fetchImpl);
  let res;
  try {
    res = await fetcher(`${TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`);
  } catch {
    throw new HttpError(502, 'GOOGLE_UNAVAILABLE', 'Could not reach Google to verify the sign-in. Check the server connection.');
  }
  const info = await res.json().catch(() => null);
  if (!res.ok || !info) throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google rejected this sign-in token.');
  if (info.aud !== config.auth.googleClientId) {
    throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token audience mismatch — this token was not issued for Artraw Studio.');
  }
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) {
    throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token issuer mismatch.');
  }
  if (info.exp && Number(info.exp) * 1000 < Date.now()) {
    throw new HttpError(401, 'GOOGLE_TOKEN_EXPIRED', 'This Google sign-in has expired. Please sign in again.');
  }
  if (!info.sub) throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google token has no subject.');
  const emailVerified = info.email_verified === true || info.email_verified === 'true';
  if (info.email && !emailVerified) {
    throw new HttpError(401, 'GOOGLE_EMAIL_NOT_VERIFIED', 'This Google account email is not verified.');
  }
  return {
    sub: String(info.sub),
    email: info.email ? String(info.email).toLowerCase() : null,
    emailVerified,
    name: info.name ? String(info.name).slice(0, 120) : null,
    picture: info.picture ? String(info.picture).slice(0, 500) : null,
  };
}

/** Exchange an OAuth authorization code for tokens (native/browser flow). */
export async function exchangeGoogleCode(config, { code, redirectUri }, fetchImpl) {
  requireGoogleConfigured(config);
  if (!code) throw badRequest('Google `code` is required.');
  if (!config.auth.googleClientSecret) {
    throw new HttpError(
      503,
      'GOOGLE_NOT_CONFIGURED',
      'GOOGLE_CLIENT_SECRET is required for the browser OAuth flow. Set it on the server (same Google OAuth Web client).',
    );
  }
  const body = new URLSearchParams({
    code: String(code),
    client_id: config.auth.googleClientId,
    client_secret: config.auth.googleClientSecret,
    redirect_uri: String(redirectUri || ''),
    grant_type: 'authorization_code',
  });
  let res;
  try {
    res = await http(fetchImpl)(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    throw new HttpError(502, 'GOOGLE_UNAVAILABLE', 'Could not reach Google to finish sign-in.');
  }
  const tokens = await res.json().catch(() => null);
  if (!res.ok || !tokens?.id_token) {
    throw new HttpError(401, 'GOOGLE_EXCHANGE_FAILED', 'Google could not exchange this sign-in code.');
  }
  return tokens;
}

/** Authorization URL for the system-browser OAuth flow (APK / native). */
export function googleAuthorizeUrl(config, { redirectUri, state } = {}) {
  requireGoogleConfigured(config);
  const params = new URLSearchParams({
    client_id: config.auth.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    access_type: 'offline',
    prompt: 'select_account',
  });
  if (state) params.set('state', state);
  return `${AUTH_URL}?${params.toString()}`;
}

// ——— Users ———

const sanitizeUsername = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'user';

async function uniqueUsername(db, base) {
  const clean = sanitizeUsername(base);
  let candidate = clean;
  for (let n = 1; ; n += 1) {
    // eslint-disable-next-line no-await-in-loop
    const existing = await db.user.findUnique({ where: { username: candidate } });
    if (!existing) return candidate;
    candidate = `${clean.slice(0, 34)}-${n}`;
  }
}

/**
 * Find-or-create the user for a verified Google profile.
 * Returns { user, isNewUser } — first login is sign-up, later ones sign-in.
 */
export async function upsertGoogleUser(config, profile) {
  const db = getDb(config);
  let user = await db.user.findUnique({ where: { googleSub: profile.sub } });
  if (!user && profile.email) user = await db.user.findUnique({ where: { email: profile.email } });
  if (user) {
    const data = {
      googleSub: profile.sub,
      authProvider: 'google',
      ...(profile.email ? { email: profile.email } : {}),
      ...(profile.name ? { displayName: profile.name } : {}),
      ...(profile.picture ? { avatarUrl: profile.picture } : {}),
    };
    const changed = Object.entries(data).some(([key, value]) => user[key] !== value);
    if (changed) user = await db.user.update({ where: { id: user.id }, data });
    return { user, isNewUser: false };
  }
  const base =
    sanitizeUsername(profile.name) !== 'user'
      ? profile.name
      : profile.email
        ? profile.email.split('@')[0]
        : 'user';
  const username = await uniqueUsername(db, base);
  user = await db.user.create({
    data: {
      username,
      email: profile.email,
      googleSub: profile.sub,
      displayName: profile.name,
      avatarUrl: profile.picture,
      authProvider: 'google',
    },
  });
  return { user, isNewUser: true };
}

export const publicAuthUser = (user) => ({
  id: user.id,
  username: user.username,
  email: user.email || null,
  displayName: user.displayName || null,
  avatarUrl: user.avatarUrl || null,
  provider: user.authProvider || 'local',
  createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt,
});

/** Full Google login: verify → upsert → signed session. */
export async function loginWithGoogleProfile(config, profile) {
  const { user, isNewUser } = await upsertGoogleUser(config, profile);
  return { user: publicAuthUser(user), token: signSessionToken(config, user), isNewUser };
}
