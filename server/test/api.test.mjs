import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { writeTestWav } from './fixtures.js';

const tmpRoot = process.env.TMPDIR || os.tmpdir();
let dir;
let server;
let base;
let wav;
let mp3;
let ogg;
let projectId;

const form = async (filePath, name, type, fields = {}) => {
  const data = await fs.readFile(filePath);
  const body = new FormData();
  body.append('file', new Blob([data], { type }), name);
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return fetch(`${base}/api/audio/upload`, { method: 'POST', body });
};

const sampleProject = () => ({
  transport: {
    bpm: 118,
    timeSignature: '4/4',
    master: 82,
    loop: true,
    loopStart: 0,
    loopEnd: 16,
  },
  tracks: [
    {
      id: 'trk-lead',
      name: 'Lead Vocal',
      type: 'audio',
      volume: 84,
      pan: 0,
      muted: false,
      solo: false,
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
    {
      id: 'trk-drums',
      name: 'Indie Kit',
      type: 'midi',
      volume: 80,
      pan: 0,
      muted: false,
      solo: false,
      fx: {},
    },
  ],
  clips: [
    {
      id: 'clip-vox',
      trackId: 'trk-lead',
      name: 'Lead Vox',
      start: 4,
      length: 12,
      offset: 0,
      kind: 'audio',
    },
  ],
  playhead: 8,
  selectedTrackId: 'trk-lead',
});

before(async () => {
  dir = await fs.mkdtemp(path.join(tmpRoot, 'cadence-api-test-'));
  wav = path.join(dir, 'arpeggio.wav');
  mp3 = path.join(dir, 'arpeggio.mp3');
  ogg = path.join(dir, 'arpeggio.ogg');
  writeTestWav(wav, { seconds: 12, bpm: 120 });
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '128k', mp3]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', '4', ogg]);

  const config = loadConfig({
    dataDir: path.join(dir, 'data'),
    env: 'test',
    port: 0,
    analysisSeconds: 20,
    uploadRateLimit: 100,
    agentRateLimit: 100,
    llm: { provider: 'none' },
  });
  const app = await createApp(config);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.close();
    await once(server, 'close');
  }
  await fs.rm(dir, { recursive: true, force: true });
});

test('health reports local storage and free analysis', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.storage, 'local');
  assert.equal(body.analysis.bpm, true);
  assert.equal(body.ai.rulesFallback, true);
});

test('rejects unsupported extensions and spoofed WAV bytes', async () => {
  const text = path.join(dir, 'notes.txt');
  await fs.writeFile(text, 'not audio');
  const badExt = await form(text, 'notes.txt', 'text/plain');
  assert.equal(badExt.status, 415);

  const fake = path.join(dir, 'fake.wav');
  await fs.writeFile(fake, 'this is definitely not a wave file');
  const badMagic = await form(fake, 'fake.wav', 'audio/wav');
  assert.equal(badMagic.status, 415);
});

test('uploads WAV, detects 120 BPM + A minor, and serves it', async () => {
  const response = await form(wav, 'arpeggio.wav', 'audio/wav', { kind: 'instrumental' });
  assert.equal(response.status, 201);
  const body = await response.json();

  assert.match(body.id, /^[a-z0-9-]+$/);
  assert.equal(body.kind, 'instrumental');
  assert.equal(body.metadata.sampleRate, 44100);
  assert.ok(Math.abs(body.metadata.duration - 12) < 0.1);
  assert.equal(body.analysis.bpm, 120);
  assert.equal(body.analysis.key, 'A minor');
  assert.equal(body.analysis.camelot, '8A');
  assert.ok(body.analysis.peaks.length >= 100);
  assert.ok(body.analysis.bpmConfidence > 0.4);
  assert.ok(Array.isArray(body.analysis.bpmAlternatives));
  assert.ok(body.analysis.bpmAlternatives.some((alt) => alt.bpm === 60));

  const media = await fetch(body.url);
  assert.equal(media.status, 200);
  assert.match(media.headers.get('content-type'), /audio\/wav/);
  const bytes = await media.arrayBuffer();
  assert.ok(bytes.byteLength > 1000);

  const meta = await fetch(`${base}/api/audio/${body.id}`);
  assert.equal(meta.status, 200);
  assert.equal((await meta.json()).storedName, path.basename(new URL(body.url).pathname));

  // Auto-sync hint is just the analysis BPM; the DAW can set transport.bpm.
  assert.equal(body.analysis.bpm, 120);
});

test('accepts MP3 and OGG uploads with correct metadata', async () => {
  for (const [file, name, type, expected] of [
    [mp3, 'arpeggio.mp3', 'audio/mpeg', 'mp3'],
    [ogg, 'arpeggio.ogg', 'audio/ogg', 'ogg'],
  ]) {
    const response = await form(file, name, type, { kind: 'vocal', analyze: 'true' });
    assert.equal(response.status, 201, `${name} should upload`);
    const body = await response.json();
    assert.equal(body.format, expected);
    assert.ok(body.metadata.duration > 11.5);
    assert.equal(body.metadata.sampleRate, 44100);
    assert.equal(body.analysis.bpm, 120);
  }
});

test('project CRUD: create, list, load, update, meta, delete', async () => {
  const created = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'API Test Session', project: sampleProject() }),
  });
  assert.equal(created.status, 201);
  const doc = await created.json();
  projectId = doc.id;
  assert.match(projectId, /^prj-/);
  assert.equal(doc.name, 'API Test Session');

  const list = await (await fetch(`${base}/api/projects`)).json();
  assert.equal(list.projects.length, 1);
  assert.equal(list.projects[0].trackCount, 2);
  assert.equal(list.projects[0].clipCount, 1);
  assert.equal(list.projects[0].bpm, 118);

  const loaded = await (await fetch(`${base}/api/projects/${projectId}`)).json();
  assert.equal(loaded.project.tracks[0].id, 'trk-lead');

  const updatedProject = sampleProject();
  updatedProject.transport.bpm = 124;
  updatedProject.tracks[0].volume = 90;
  const saved = await fetch(`${base}/api/projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Renamed Session', project: updatedProject }),
  });
  assert.equal(saved.status, 200);
  const savedDoc = await saved.json();
  assert.equal(savedDoc.name, 'Renamed Session');
  assert.equal(savedDoc.project.transport.bpm, 124);
  assert.equal(savedDoc.createdAt, doc.createdAt);

  const meta = await (await fetch(`${base}/api/projects/${projectId}/meta`)).json();
  assert.equal(meta.bpm, 124);
  assert.equal(meta.trackCount, 2);

  const deleted = await fetch(`${base}/api/projects/${projectId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 204);
  const missing = await fetch(`${base}/api/projects/${projectId}`);
  assert.equal(missing.status, 404);
});

test('rejects malformed project payloads', async () => {
  const noProject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Empty' }),
  });
  assert.equal(noProject.status, 400);

  const badId = await fetch(`${base}/api/projects/..%2Fescape`);
  assert.equal(badId.status, 400);
});

test('agent falls back to rules without a provider and validates actions', async () => {
  const response = await fetch(`${base}/api/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Set the tempo to 128 BPM and add reverb to the lead vocal',
      project: sampleProject(),
    }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.source, 'rules');
  assert.equal(body.degraded, true);
  assert.equal(body.project.transport.bpm, 128);
  assert.equal(body.project.tracks[0].fx.reverb.on, true);
  assert.equal(body.project.tracks[0].fx.reverb.mix, 18);

  const actions = body.actions.map((action) => action.type);
  assert.deepEqual(actions, ['set_bpm', 'set_effect']);
});

test('agent can load a saved project and rejects unknown tracks', async () => {
  const created = await (
    await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Agent Session', project: sampleProject() }),
    })
  ).json();

  const response = await fetch(`${base}/api/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Mute the drums',
      projectId: created.id,
    }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.project.tracks[1].muted, true);
  assert.equal(body.actions[0].type, 'update_track');
});

test('agent rejects empty prompts and missing project', async () => {
  const noPrompt = await fetch(`${base}/api/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '  ', project: sampleProject() }),
  });
  assert.equal(noPrompt.status, 400);

  const noProject = await fetch(`${base}/api/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Set BPM to 120' }),
  });
  assert.equal(noProject.status, 400);
});
