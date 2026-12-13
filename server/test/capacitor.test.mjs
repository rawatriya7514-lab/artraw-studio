import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LOCAL_SERVER_URL,
  getServerMode,
  isNativePlatform,
  normalizeServerUrl,
} from '../../src/lib/serverSettings.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

test('capacitor.config.json: ARTRAW Studio / com.artraw.studio / dist + cleartext for local servers', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.appId, 'com.artraw.studio');
  assert.equal(config.appName, 'ARTRAW Studio');
  assert.equal(config.webDir, 'dist');
  // cleartext lets the WebView reach a Termux-local http://localhost:3000
  // (or LAN) backend the user enters in Settings.
  assert.equal(config.server.cleartext, true);
});

test('AndroidManifest declares recording, audio-settings, media-audio and internet permissions', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const permission of ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'READ_MEDIA_AUDIO', 'INTERNET']) {
    assert.match(manifest, new RegExp(`android.permission.${permission}`), permission);
  }
  const strings = read('android/app/src/main/res/values/strings.xml');
  assert.match(strings, /<string name="app_name">ARTRAW Studio<\/string>/);
  const gradle = read('android/variables.gradle');
  assert.match(gradle, /compileSdkVersion = 36/);
  assert.match(gradle, /targetSdkVersion = 36/);
  // androidx.core 1.19.x needs compileSdk 37 (unavailable in sdkmanager's
  // stable channel); 1.18.0 is the last line targeting API 36.
  assert.match(gradle, /androidxCoreVersion = '1\.18\.0'/);
});

test('GitHub Actions APK workflow: node, java, android sdk, web build, cap sync, gradle, artifact+release', () => {
  const yml = read('.github/workflows/build-apk.yml');
  for (const needle of [
    'runs-on: ubuntu-latest',
    'npm ci',
    'npm run build',
    'capacitor sync android',
    'assembleDebug',
    'upload-artifact',
    'action-gh-release',
    'platforms;android-36',
    'RECORD_AUDIO',
  ]) {
    assert.ok(yml.includes(needle), `workflow missing: ${needle}`);
  }
  // Basic YAML sanity: no tabs (invalid in YAML), has jobs + triggers.
  assert.ok(!yml.includes('\t'), 'workflow YAML must not contain tabs');
  assert.match(yml, /^on:/m);
  assert.match(yml, /^jobs:/m);
});

test('serverSettings: URL normalisation + offline-first mode resolution (web here)', () => {
  assert.equal(normalizeServerUrl(''), '');
  assert.equal(normalizeServerUrl('  http://localhost:3000/  '), 'http://localhost:3000');
  assert.equal(normalizeServerUrl('http://localhost:3000///'), 'http://localhost:3000');
  assert.equal(normalizeServerUrl('https://api.example.com/artraw/'), 'https://api.example.com/artraw');
  assert.throws(() => normalizeServerUrl('localhost:3000'), /not a valid URL|must start with http/);
  assert.throws(() => normalizeServerUrl('ftp://x.test'), /must start with http/);
  assert.equal(DEFAULT_LOCAL_SERVER_URL, 'http://localhost:3000');
  // Node test runtime is not the native shell: web → same-origin, never offline.
  assert.equal(isNativePlatform(), false);
  assert.equal(getServerMode(), 'same-origin');
});
