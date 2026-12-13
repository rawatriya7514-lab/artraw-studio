import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { closeDb } from '../lib/db.js';
import { compareVersions, parseVersion, updateFromGitHubRelease } from '../../src/lib/versioning.js';

const tmpRoot = process.env.TMPDIR || os.tmpdir();
let dir;
let config;
let server;
let base;
let plainServer;
let plainBase;
let sessionToken;
let userId;
const realFetch = globalThis.fetch;

// Stub ONLY Google's endpoints; everything else passes through to the real
// fetch so the in-process test server stays reachable.
globalThis.fetch = async (url, init) => {
  const text = String(url);
  if (text.includes('oauth2.googleapis.com/tokeninfo')) {
    const token = new URL(text).searchParams.get('id_token');
    const profile = (overrides = {}) => ({
      aud: 'test-client.apps.googleusercontent.com',
      iss: 'https://accounts.google.com',
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: 'google-sub-1',
      email: 'aarav@example.com',
      email_verified: 'true',
      name: 'Aarav Rawat',
      picture: 'https://example.com/avatar.png',
      ...overrides,
    });
    if (token === 'good-token') return Response.json(profile());
    if (token === 'issued-token') return Response.json(profile());
    if (token === 'wrong-aud-token') return Response.json(profile({ aud: 'someone-else' }));
    if (token === 'expired-token') return Response.json(profile({ exp: Math.floor(Date.now() / 1000) - 60 }));
    return Response.json({ error: 'invalid_token' }, { status: 400 });
  }
  if (text.includes('oauth2.googleapis.com/token')) {
    return Response.json({ id_token: 'issued-token', access_token: 'ya29.x' });
  }
  return realFetch(url, init);
};

const req = async (method, urlPath, body, headers = {}, targetBase = base) => {
  const res = await realFetch(`${targetBase}${urlPath}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let parsed = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { parsed = text; }
  }
  return { status: res.status, headers: res.headers, body: parsed };
};

before(async () => {
  dir = await fs.mkdtemp(path.join(tmpRoot, 'artraw-auth-test-'));
  config = loadConfig({
    dataDir: path.join(dir, 'data'),
    databasePath: path.join(dir, 'data', 'artraw.db'),
    storageDriver: 'sqlite',
    env: 'test',
    llm: { provider: 'none' },
    auth: {
      googleClientId: 'test-client.apps.googleusercontent.com',
      googleClientSecret: 'test-secret',
      sessionSecret: 'test-session-secret',
    },
    app: {
      latestVersion: '9.9.9',
      downloadUrl: 'https://example.test/artraw-studio-9.9.9.apk',
      releaseUrl: 'https://example.test/releases',
    },
  });
  const app = await createApp(config);
  server = app.listen(0);
  const { port } = server.address();
  base = `http://127.0.0.1:${port}`;

  const plainConfig = loadConfig({
    dataDir: path.join(dir, 'plain-data'),
    databasePath: path.join(dir, 'plain-data', 'artraw.db'),
    storageDriver: 'sqlite',
    env: 'test',
    llm: { provider: 'none' },
    auth: { googleClientId: '', googleClientSecret: '', sessionSecret: 'plain-secret' },
  });
  const plainApp = await createApp(plainConfig);
  plainServer = plainApp.listen(0);
  plainBase = `http://127.0.0.1:${plainServer.address().port}`;
});

after(async () => {
  globalThis.fetch = realFetch;
  server?.close();
  plainServer?.close();
  await closeDb().catch(() => {});
  await fs.rm(dir, { recursive: true, force: true });
});

test('GET /api/auth/config advertises Google when configured, off when not', async () => {
  const on = await req('GET', '/api/auth/config');
  assert.equal(on.status, 200);
  assert.equal(on.body.google.enabled, true);
  assert.equal(on.body.google.clientId, 'test-client.apps.googleusercontent.com');

  const off = await req('GET', '/api/auth/config', undefined, {}, plainBase);
  assert.equal(off.body.google.enabled, false);
  assert.equal(off.body.google.clientId, null);
});

test('Google login: first sign-in signs up, second reuses the same account', async () => {
  const first = await req('POST', '/api/auth/google', { idToken: 'good-token' });
  assert.equal(first.status, 200);
  assert.equal(first.body.isNewUser, true);
  assert.equal(first.body.user.email, 'aarav@example.com');
  assert.equal(first.body.user.displayName, 'Aarav Rawat');
  assert.equal(first.body.user.provider, 'google');
  assert.ok(first.body.token, 'session token issued');
  sessionToken = first.body.token;
  userId = first.body.user.id;

  const second = await req('POST', '/api/auth/google', { credential: 'good-token' });
  assert.equal(second.status, 200);
  assert.equal(second.body.isNewUser, false);
  assert.equal(second.body.user.id, userId);

  const me = await req('GET', '/api/auth/me', undefined, { Authorization: `Bearer ${sessionToken}` });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, userId);
  assert.equal(me.body.user.avatarUrl, 'https://example.com/avatar.png');
});

test('Google login rejects wrong-audience and expired tokens', async () => {
  const wrong = await req('POST', '/api/auth/google', { idToken: 'wrong-aud-token' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'INVALID_GOOGLE_TOKEN');

  const expired = await req('POST', '/api/auth/google', { idToken: 'expired-token' });
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error.code, 'GOOGLE_TOKEN_EXPIRED');
});

test('tampered session tokens are rejected', async () => {
  const tampered = `${sessionToken.slice(0, -2)}aa`;
  const res = await req('GET', '/api/auth/me', undefined, { Authorization: `Bearer ${tampered}` });
  assert.equal(res.status, 401);
  const missing = await req('GET', '/api/auth/me');
  assert.equal(missing.status, 401);
});

test('unconfigured server fails Google login with 503 setup guidance', async () => {
  const res = await req('POST', '/api/auth/google', { idToken: 'good-token' }, {}, plainBase);
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'GOOGLE_NOT_CONFIGURED');
});

test('OAuth code exchange + native callback deep-links the session into the app', async () => {
  const exchanged = await req('POST', '/api/auth/google/code', { code: 'auth-code-123', redirectUri: `${base}/api/auth/callback` });
  assert.equal(exchanged.status, 200);
  assert.equal(exchanged.body.user.id, userId);

  const urlRes = await req('GET', '/api/auth/google/url?state=native:xyz');
  assert.equal(urlRes.status, 200);
  assert.ok(urlRes.body.url.includes('accounts.google.com/o/oauth2/v2/auth'));
  assert.ok(urlRes.body.url.includes(encodeURIComponent('/api/auth/callback')));
  assert.ok(urlRes.body.url.includes('native%3Axyz'));

  const callback = await req('GET', '/api/auth/callback?code=auth-code-123&state=native:xyz');
  assert.equal(callback.status, 302);
  const location = callback.headers.get('location');
  assert.ok(location.startsWith('artrawstudio://auth?'), location);
  assert.ok(location.includes('token='), location);
  assert.ok(location.includes('state=xyz'), location);
});

test('GET /api/version exposes the latest build + download URL for the notifier', async () => {
  const res = await req('GET', '/api/version');
  assert.equal(res.status, 200);
  assert.equal(res.body.latestVersion, '9.9.9');
  assert.equal(res.body.downloadUrl, 'https://example.test/artraw-studio-9.9.9.apk');
  assert.equal(res.body.releaseUrl, 'https://example.test/releases');
});

test('versioning: parses apk tags and compares build-stamped versions', () => {
  assert.deepEqual(parseVersion('apk-v1.0.0.6'), [1, 0, 0, 6]);
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.equal(compareVersions('1.0.0.10', '1.0.0.6'), 1);
  assert.equal(compareVersions('1.0.0.6', '1.0.0.6'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.0.6'), -1);
  assert.equal(compareVersions('2.0.0', '1.9.9.9'), 1);

  const update = updateFromGitHubRelease({
    tag_name: 'apk-v1.0.1.42',
    name: 'ARTRAW Studio APK v1.0.1.42 (debug)',
    html_url: 'https://github.com/rawatriya7514-lab/artraw-studio/releases/tag/apk-v1.0.1.42',
    assets: [
      { name: 'checksums.txt', browser_download_url: 'https://example.test/checksums.txt' },
      { name: 'artraw-studio-1.0.1.42.apk', browser_download_url: 'https://example.test/artraw-studio-1.0.1.42.apk' },
    ],
  });
  assert.equal(update.version, '1.0.1.42');
  assert.equal(update.downloadUrl, 'https://example.test/artraw-studio-1.0.1.42.apk');
});

test('frontend + Android wiring: GIS button, native flow, notification tap redirect', async () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const read = async (rel) => fs.readFile(path.join(repoRoot, rel), 'utf8');

  const modal = await read('src/components/AuthModal.jsx');
  assert.match(modal, /renderGoogleButton/);
  assert.match(modal, /startNativeGoogleSignIn/);
  assert.match(modal, /Continue with Google/);

  const authLib = await read('src/lib/auth.js');
  assert.match(authLib, /accounts\.google\.com\/gsi\/client/);
  assert.match(authLib, /artrawstudio:/);
  assert.match(authLib, /@capacitor\/browser/);

  const updateLib = await read('src/lib/updateCheck.js');
  assert.match(updateLib, /@capacitor\/local-notifications/);
  assert.match(updateLib, /localNotificationActionPerformed/);
  assert.match(updateLib, /openUpdateDownload/);
  assert.match(updateLib, /api\.github\.com\/repos\/rawatriya7514-lab\/artraw-studio\/releases/);

  const pkg = JSON.parse(await read('package.json'));
  assert.ok(pkg.dependencies['@capacitor/local-notifications'], 'local-notifications dependency');
  assert.ok(pkg.dependencies['@capacitor/browser'], 'browser dependency');
  assert.ok(pkg.dependencies['@capacitor/app'], 'app dependency');

  const manifest = await read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /android:scheme="artrawstudio"/);

  const app = await read('src/App.jsx');
  assert.match(app, /UpdateNotifier/);
  assert.match(app, /appUrlOpen/);
});
