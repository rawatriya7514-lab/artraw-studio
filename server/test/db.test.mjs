import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { closeDb, runMigrations } from '../lib/db.js';
import { serializeProject, snapshotToProject } from '../lib/snapshot.js';

const tmpRoot = process.env.TMPDIR || os.tmpdir();
let dir;
let config;
let server;
let base;
let userId;
let dbProjectId;

const sampleProject = () => ({
  transport: { bpm: 118, timeSignature: '4/4', master: 82, loop: true, loopStart: 0, loopEnd: 16 },
  playhead: 8,
  selectedTrackId: 'trk-lead',
  tracks: [
    {
      id: 'trk-lead', name: 'Lead Vocal', type: 'audio', color: '#FF6B4A',
      volume: 84, pan: 0, muted: false, solo: false, armed: true,
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
    {
      id: 'trk-drums', name: 'Indie Kit', type: 'midi',
      volume: 80, pan: 0, muted: true, solo: false,
      fx: { reverb: { on: true, mix: 24, decay: 3.1 } },
    },
  ],
  clips: [
    {
      id: 'clip-vox', trackId: 'trk-lead', name: 'Lead Vox', start: 4, length: 12,
      offset: 0, sourceLength: 16, kind: 'audio', seed: 42, sourceBpm: 120,
      fileUrl: '/media/take.wav', peaks: [0.1, 0.5, 0.9],
    },
    {
      id: 'clip-drums', trackId: 'trk-drums', name: 'Kit Bed', start: 0, length: 64,
      offset: 0, sourceLength: 64, kind: 'midi', peaks: null,
    },
  ],
});

const req = async (method, url, body) => {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

before(async () => {
  dir = await fs.mkdtemp(path.join(tmpRoot, 'artraw-db-test-'));
  config = loadConfig({
    dataDir: path.join(dir, 'data'),
    databasePath: path.join(dir, 'data', 'artraw.db'),
    storageDriver: 'sqlite',
    env: 'test',
    port: 0,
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
  await closeDb(config.databasePath);
  await fs.rm(dir, { recursive: true, force: true });
});

test('snapshot serializer round-trips beats, fx and peaks', () => {
  const snapshot = serializeProject(sampleProject(), { title: 'Mix', userId: 7 });
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.tracks[1].fx.reverb.mix, 24); // partial fx normalized
  assert.equal(snapshot.tracks[1].fx.eq.low, 0);
  const clip = snapshot.clips[0];
  assert.equal(clip.startSeconds, 2.034); // 4 beats @118bpm
  assert.equal(clip.durationSeconds, 6.102); // 12 beats @118bpm
  const back = snapshotToProject(snapshot);
  assert.equal(back.transport.bpm, 118);
  assert.equal(back.transport.master, 82);
  assert.equal(back.tracks[0].armed, true);
  assert.equal(back.tracks[1].muted, true);
  assert.deepEqual(back.clips[0].peaks, [0.1, 0.5, 0.9]);
  assert.equal(back.clips[0].fileUrl, '/media/take.wav');
  assert.equal(back.clips[0].bufferId, null);
});

test('db health starts empty and migrations are idempotent', async () => {
  const { status, body } = await req('GET', '/api/db/health');
  assert.equal(status, 200);
  assert.deepEqual(body.counts, { users: 0, projects: 0, tracks: 0, clips: 0, agentHistory: 0 });
  assert.deepEqual(runMigrations(config.databasePath), []);
});

test('users: create, list, duplicate rejected, bad email rejected', async () => {
  const created = await req('POST', '/api/db/users', { username: 'nova', email: 'nova@example.com' });
  assert.equal(created.status, 201);
  userId = created.body.id;
  assert.equal(created.body.username, 'nova');

  const dup = await req('POST', '/api/db/users', { username: 'nova' });
  assert.equal(dup.status, 409);

  const bad = await req('POST', '/api/db/users', { username: 'x', email: 'not-an-email' });
  assert.equal(bad.status, 400);

  const list = await req('GET', '/api/db/users');
  assert.equal(list.body.users.length, 1);
});

test('db project create + snapshot round-trip through rows', async () => {
  const created = await req('POST', '/api/db/projects', {
    title: 'Night Drive', userId, project: sampleProject(),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  dbProjectId = created.body.id;
  assert.match(dbProjectId, /^prj-\d+$/);
  assert.equal(created.body.project.transport.bpm, 118);
  assert.equal(created.body.project.tracks[0].id, 'trk-lead');
  assert.equal(created.body.project.tracks[1].fx.reverb.on, true);
  assert.equal(created.body.project.clips.length, 2);
  assert.deepEqual(created.body.project.clips[0].peaks, [0.1, 0.5, 0.9]);

  const snap = await req('GET', `/api/db/projects/${dbProjectId}/snapshot`);
  assert.equal(snap.body.title, 'Night Drive');
  assert.equal(snap.body.userId, userId);
  assert.equal(snap.body.clips[0].durationSeconds, 6.102);
  assert.equal(snap.body.clips[0].fileUrl, '/media/take.wav');

  const byUser = await req('GET', `/api/db/users/${userId}/projects`);
  assert.equal(byUser.body.projects.length, 1);
  assert.equal(byUser.body.projects[0].trackCount, 2);
  assert.equal(byUser.body.projects[0].clipCount, 2);
});

test('legacy /api/projects is served from sqlite tables in sqlite mode', async () => {
  const created = await req('POST', '/api/projects', { name: 'Legacy API Mix', project: sampleProject() });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.match(created.body.id, /^prj-\d+$/);

  const meta = await req('GET', `/api/projects/${created.body.id}/meta`);
  assert.equal(meta.body.trackCount, 2);
  assert.equal(meta.body.clipCount, 2);
  assert.equal(meta.body.bpm, 118);

  const changed = sampleProject();
  changed.transport.bpm = 124;
  const saved = await req('PUT', `/api/projects/${created.body.id}`, { name: 'Renamed', project: changed });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.project.transport.bpm, 124);

  const del = await req('DELETE', `/api/projects/${created.body.id}`);
  assert.equal(del.status, 204);
  const gone = await req('GET', `/api/projects/${created.body.id}`);
  assert.equal(gone.status, 404);
});

test('agent history records edits and undo restores the before snapshot', async () => {
  const after = sampleProject();
  after.transport.bpm = 128;
  const entry = await req('POST', `/api/db/projects/${dbProjectId}/agent-history`, {
    prompt: 'Set tempo to 128 BPM',
    actions: [{ type: 'set_bpm', bpm: 128 }],
    beforeProject: sampleProject(),
    afterProject: after,
  });
  assert.equal(entry.status, 201, JSON.stringify(entry.body));
  assert.equal(entry.body.hasBeforeSnapshot, true);

  // Move the stored project forward, then undo back to 118.
  await req('PUT', `/api/db/projects/${dbProjectId}`, { project: after });
  const undone = await req('POST', `/api/db/projects/${dbProjectId}/agent-history/${entry.body.id}/undo`);
  assert.equal(undone.status, 200, JSON.stringify(undone.body));
  assert.equal(undone.body.project.transport.bpm, 118);

  const bare = await req('POST', `/api/db/projects/${dbProjectId}/agent-history`, {
    prompt: 'Just a note',
    actions: [],
  });
  const noUndo = await req('POST', `/api/db/projects/${dbProjectId}/agent-history/${bare.body.id}/undo`);
  assert.equal(noUndo.status, 409);

  const list = await req('GET', `/api/db/projects/${dbProjectId}/agent-history`);
  assert.ok(list.body.history.length >= 2);
});

test('agent command against a stored sqlite project logs history', async () => {
  const created = await req('POST', '/api/projects', { name: 'Agent Mix', project: sampleProject() });
  const res = await req('POST', '/api/agent/command', {
    prompt: 'Set the tempo to 128 BPM',
    projectId: created.body.id,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.project.transport.bpm, 128);
  assert.ok(res.body.historyId, 'history id returned');

  const history = await req('GET', `/api/db/projects/${created.body.id}/agent-history`);
  assert.equal(history.body.history.length, 1);
  assert.equal(history.body.history[0].actions[0].type, 'set_bpm');
});

test('deleting a project cascades its tracks and clips', async () => {
  const before = (await req('GET', '/api/db/health')).body.counts;
  assert.ok(before.tracks >= 4 && before.clips >= 4);
  const del = await req('DELETE', `/api/db/projects/${dbProjectId}`);
  assert.equal(del.status, 204);
  const afterCounts = (await req('GET', '/api/db/health')).body.counts;
  assert.equal(afterCounts.tracks, before.tracks - 2);
  assert.equal(afterCounts.clips, before.clips - 2);
  assert.equal(afterCounts.agentHistory, before.agentHistory - 3);
});
