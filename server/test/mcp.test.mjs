import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { closeDb, runMigrations } from '../lib/db.js';
import { createMcpServer } from '../mcp/server.js';
import { writeTestWav } from './fixtures.js';

const tmpRoot = process.env.TMPDIR || os.tmpdir();
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let dir;
let config;
let server;
let base;
let projectId;
let wavPath;
let uploadId;

const sampleProject = () => ({
  transport: { bpm: 118, timeSignature: '4/4', master: 82, loop: false, loopStart: 0, loopEnd: 16 },
  playhead: 0,
  selectedTrackId: 'trk-lead',
  tracks: [
    {
      id: 'trk-lead', name: 'Lead Vocal', type: 'audio', volume: 76, pan: 0,
      muted: false, solo: false, armed: true, color: '#FF6B4A',
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
    {
      id: 'trk-drums', name: 'Indie Kit', type: 'midi', volume: 76, pan: 0,
      muted: false, solo: false, color: '#38BDF8',
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
  ],
  clips: [
    { id: 'clip-vox', trackId: 'trk-lead', name: 'Lead Vox', start: 4, length: 12, offset: 0, sourceLength: 16, kind: 'audio', sourceBpm: 120 },
    { id: 'clip-drums', trackId: 'trk-drums', name: 'Kit Bed', start: 0, length: 64, offset: 0, sourceLength: 64, kind: 'midi' },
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

const parseToolText = (result) => JSON.parse(result.content[0].text);
const readResourceJson = async (client, uri) => {
  const result = await client.readResource({ uri });
  return JSON.parse(result.contents[0].text);
};

async function connectInMemory() {
  const mcpServer = createMcpServer(config);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'artraw-mcp-test', version: '1.0.0' });
  await mcpServer.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    async close() {
      await client.close().catch(() => {});
      await mcpServer.close().catch(() => {});
    },
  };
}

before(async () => {
  dir = await fs.mkdtemp(path.join(tmpRoot, 'artraw-mcp-test-'));
  wavPath = path.join(dir, 'mcp-vocal.wav');
  writeTestWav(wavPath, { seconds: 12, bpm: 120 });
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
  runMigrations(config.databasePath);
  const app = await createApp(config);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;

  const created = await req('POST', '/api/db/projects', { title: 'MCP Session', project: sampleProject() });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  projectId = created.body.id;

  const data = await fs.readFile(wavPath);
  const form = new FormData();
  form.append('file', new Blob([data], { type: 'audio/wav' }), 'mcp-vocal.wav');
  form.append('kind', 'vocal');
  form.append('analyze', 'true');
  const uploadRes = await fetch(`${base}/api/audio/upload`, { method: 'POST', body: form });
  assert.equal(uploadRes.status, 201);
  uploadId = (await uploadRes.json()).id;
});

after(async () => {
  await closeDb(config.databasePath).catch(() => {});
  if (server) {
    server.close();
    await once(server, 'close');
  }
  await fs.rm(dir, { recursive: true, force: true });
});

test('discovery: MCP exposes all 15 tools (6 producer + 9 spec) and both DAW resources', async () => {
  const { client, close } = await connectInMemory();
  try {
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    assert.deepEqual(
      Object.keys(byName).sort(),
      [
        'adjust_track_mix', 'align_and_sync', 'apply_fx_preset',
        'arrange_clip_on_timeline', 'control_transport', 'create_track_or_channel',
        'export_project_json', 'get_project_state', 'import_audio_to_track',
        'render_final_track', 'run_producer_prompt', 'set_project_settings',
        'update_mixer', 'write_midi_notes', 'write_step_pattern',
      ],
    );
    const importProps = byName.import_audio_to_track.inputSchema.properties;
    assert.ok(importProps.project_id);
    assert.ok(importProps.file_path_or_url);
    assert.ok(importProps.track_name);
    assert.ok(importProps.track_type);
    assert.ok(byName.adjust_track_mix.inputSchema.properties.volume_db);
    assert.ok(byName.apply_fx_preset.inputSchema.properties.reverb_mix);
    assert.ok(byName.apply_fx_preset.inputSchema.properties.delay_mix);
    assert.ok(byName.align_and_sync.inputSchema.properties.target_bpm);
    assert.ok(byName.render_final_track.inputSchema.properties.format);
    assert.ok(byName.run_producer_prompt.inputSchema.properties.prompt);

    const { resources } = await client.listResources();
    assert.ok(resources.some((resource) => resource.uri === 'daw://projects'));
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.ok(resourceTemplates.some((template) => template.uriTemplate === 'daw://project/{id}/state'));
  } finally {
    await close();
  }
});

test('resources: daw://projects lists the saved project; state shows BPM/tracks/FX', async () => {
  const { client, close } = await connectInMemory();
  try {
    const list = await readResourceJson(client, 'daw://projects');
    assert.equal(list.storage, 'sqlite');
    assert.ok(list.projects.some((project) => project.id === projectId));

    const state = await readResourceJson(client, `daw://project/${projectId}/state`);
    assert.equal(state.id, projectId);
    assert.equal(state.bpm, 118);
    assert.equal(state.trackCount, 2);
    const lead = state.tracks.find((track) => track.id === 'trk-lead');
    assert.deepEqual(lead.fx.compressor, { on: true, threshold: -20, ratio: 3 });
    assert.equal(state.clips.find((clip) => clip.id === 'clip-vox').start, 4);
  } finally {
    await close();
  }
});

test('tools execute and persist: adjust mix (dB law), FX preset, sync, render', async () => {
  const { client, close } = await connectInMemory();
  try {
    const mixed = parseToolText(await client.callTool({
      name: 'adjust_track_mix',
      arguments: { project_id: projectId, track_id: 'trk-drums', volume_db: -6, pan: -10 },
    }));
    assert.equal(mixed.ok, true, JSON.stringify(mixed));
    assert.equal(mixed.saved, true);
    assert.ok(mixed.historyId, 'sqlite mode records AgentHistory for undo');
    // (fader/76)^2 gain law: −6 dB ⇒ 76 × 10^(−6/40) ≈ 53.8
    assert.ok(Math.abs(mixed.project.tracks.find((t) => t.id === 'trk-drums').volume - 53.8) < 0.2);
    assert.equal(mixed.project.tracks.find((t) => t.id === 'trk-drums').pan, -10);

    const fx = parseToolText(await client.callTool({
      name: 'apply_fx_preset',
      arguments: {
        project_id: projectId, track_id: 'Lead Vocal', preset: 'crisp_vocals',
        eq_settings: { mudDb: -3 }, reverb_mix: 20, delay_mix: 12,
      },
    }));
    assert.equal(fx.ok, true, JSON.stringify(fx));
    const leadFx = fx.project.tracks.find((t) => t.id === 'trk-lead').fx;
    assert.equal(leadFx.reverb.on, true);
    assert.equal(leadFx.reverb.mix, 20);
    assert.ok(leadFx.eq.mid <= 0, `mud cut applied: mid=${leadFx.eq.mid}`);
    assert.ok(leadFx.eq.high > 0, `crisp air applied: high=${leadFx.eq.high}`);

    const synced = parseToolText(await client.callTool({
      name: 'align_and_sync',
      arguments: { project_id: projectId, vocal_track_id: 'trk-lead', beat_track_id: 'trk-drums', target_bpm: 124 },
    }));
    assert.equal(synced.ok, true, JSON.stringify(synced));
    assert.equal(synced.project.bpm, 124);
    assert.equal(synced.project.clips.find((clip) => clip.id === 'clip-vox').start, 0);

    const rendered = parseToolText(await client.callTool({
      name: 'render_final_track',
      arguments: { project_id: projectId, format: 'wav' },
    }));
    assert.equal(rendered.ok, true, JSON.stringify(rendered));
    assert.equal(rendered.renderRequest.format, 'wav');

    // Everything above persisted to the saved (SQLite) project.
    const state = await readResourceJson(client, `daw://project/${projectId}/state`);
    assert.equal(state.bpm, 124);
    assert.equal(state.renderRequest.format, 'wav');
    assert.ok(Math.abs(state.tracks.find((t) => t.id === 'trk-drums').volume - 53.8) < 0.2);
  } finally {
    await close();
  }
});

test('spec tools: settings, create track, step pattern, MIDI notes, arrange, mixer, transport', async () => {
  const { client, close } = await connectInMemory();
  try {
    const settings = parseToolText(await client.callTool({
      name: 'set_project_settings',
      arguments: { project_id: projectId, bpm: 140, timeSignature: '3/4', keyScale: 'A minor' },
    }));
    assert.equal(settings.ok, true, JSON.stringify(settings));
    assert.equal(settings.project.bpm, 140);
    assert.equal(settings.project.timeSignature, '3/4');

    const created = parseToolText(await client.callTool({
      name: 'create_track_or_channel',
      arguments: { project_id: projectId, name: 'Sub Bass', instrumentType: 'bass' },
    }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const bassTrack = created.project.tracks.find((t) => t.name.startsWith('Sub Bass'));
    assert.ok(bassTrack, 'new bass track created');

    const pattern = parseToolText(await client.callTool({
      name: 'write_step_pattern',
      arguments: {
        project_id: projectId, channelId: 'kick',
        steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        velocities: [127, 100, 100, 100, 110, 100, 100, 100, 127, 100, 100, 100, 110, 100, 100, 100],
      },
    }));
    assert.equal(pattern.ok, true, JSON.stringify(pattern));
    assert.deepEqual(pattern.steps, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);

    const notes = parseToolText(await client.callTool({
      name: 'write_midi_notes',
      arguments: {
        project_id: projectId, channelId: 'trk-lead',
        notes: [
          { pitch: 60, startTime: 0, duration: 2, velocity: 100 },
          { pitch: 64, startTime: 2, duration: 2, velocity: 90 },
          { pitch: 67, startTime: 4, duration: 4, velocity: 110 },
        ],
      },
    }));
    assert.equal(notes.ok, true, JSON.stringify(notes));
    assert.equal(notes.notes.length, 3);
    assert.equal(notes.notes[0].pitch, 60);
    assert.equal(notes.notes[2].velocity, 110);

    const arranged = parseToolText(await client.callTool({
      name: 'arrange_clip_on_timeline',
      arguments: { project_id: projectId, trackId: 'trk-lead', startBar: 2, lengthBars: 2 },
    }));
    assert.equal(arranged.ok, true, JSON.stringify(arranged));
    // 3/4 meter ⇒ 3 beats/bar ⇒ bar 2 starts at beat 6, 2 bars = 6 beats.
    assert.equal(arranged.start, 6);
    assert.equal(arranged.length, 6);

    const mixer = parseToolText(await client.callTool({
      name: 'update_mixer',
      arguments: { project_id: projectId, channelId: 'trk-lead', volumeDb: -3, pan: 15, reverbWet: 25 },
    }));
    assert.equal(mixer.ok, true, JSON.stringify(mixer));
    const leadTrack = mixer.project.tracks.find((t) => t.id === 'trk-lead');
    assert.equal(leadTrack.pan, 15);
    assert.equal(leadTrack.fx.reverb.mix, 25);
    assert.equal(leadTrack.fx.reverb.on, true);

    const transport = parseToolText(await client.callTool({
      name: 'control_transport',
      arguments: { project_id: projectId, action: 'play' },
    }));
    assert.equal(transport.ok, true, JSON.stringify(transport));

    const state = parseToolText(await client.callTool({
      name: 'get_project_state',
      arguments: { project_id: projectId },
    }));
    assert.equal(state.ok, true, JSON.stringify(state));
    assert.equal(state.project.keyScale, 'A minor');
    assert.equal(state.project.seqPattern.kick.filter(Boolean).length, 4);
    assert.ok(state.project.clips.some((c) => (c.notes || []).length === 3), 'MIDI notes persisted');

    const exported = parseToolText(await client.callTool({
      name: 'export_project_json',
      arguments: { project_id: projectId },
    }));
    assert.equal(exported.ok, true, JSON.stringify(exported));
    assert.ok(exported.snapshot && exported.snapshot.kind === 'artraw-project');

    // Restore the tempo/meter earlier tests established (shared project).
    const restored = parseToolText(await client.callTool({
      name: 'set_project_settings',
      arguments: { project_id: projectId, bpm: 124, timeSignature: '4/4' },
    }));
    assert.equal(restored.ok, true, JSON.stringify(restored));
  } finally {
    await close();
  }
});

test('import_audio_to_track accepts an upload id and a local file path', async () => {
  const { client, close } = await connectInMemory();
  try {
    const byUpload = parseToolText(await client.callTool({
      name: 'import_audio_to_track',
      arguments: {
        project_id: projectId, file_path_or_url: uploadId,
        track_name: 'MCP Vocal', track_type: 'vocal',
      },
    }));
    assert.equal(byUpload.ok, true, JSON.stringify(byUpload));
    const vocalTrack = byUpload.project.tracks.find((track) => track.name === 'MCP Vocal');
    assert.ok(vocalTrack);
    const vocalClip = byUpload.project.clips.find((clip) => clip.trackId === vocalTrack.id);
    assert.ok(vocalClip.fileUrl.includes('/media/'));
    assert.equal(vocalClip.hasPeaks, true);

    const byPath = parseToolText(await client.callTool({
      name: 'import_audio_to_track',
      arguments: {
        project_id: projectId, file_path_or_url: wavPath,
        track_name: 'Local Stem', track_type: 'audio',
      },
    }));
    assert.equal(byPath.ok, true, JSON.stringify(byPath));
    assert.ok(byPath.project.tracks.some((track) => track.name === 'Local Stem'));

    const bad = parseToolText(await client.callTool({
      name: 'import_audio_to_track',
      arguments: { project_id: projectId, file_path_or_url: '/no/such/file.wav', track_name: 'Nope' },
    }));
    assert.equal(bad.ok, false);
    assert.match(bad.error, /Unknown audio source/);
  } finally {
    await close();
  }
});

test('run_producer_prompt drives the built-in producer agent end-to-end', async () => {
  const { client, close } = await connectInMemory();
  try {
    const result = parseToolText(await client.callTool({
      name: 'run_producer_prompt',
      arguments: {
        project_id: projectId,
        prompt: 'Mix my vocals cleanly over this beat with a slight hall reverb and export',
      },
    }));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.source, 'rules'); // tests force LLM_PROVIDER=none
    assert.ok(result.toolCalls.length >= 3);
    assert.equal(result.toolCalls.at(-1).tool, 'render_final_track');
    assert.ok(result.summary.includes('reverb 20%'));
    assert.equal(result.undo.available, true);

    const state = await readResourceJson(client, `daw://project/${projectId}/state`);
    const lead = state.tracks.find((track) => track.id === 'trk-lead');
    assert.equal(lead.fx.reverb.mix, 20);
    assert.equal(lead.fx.reverb.on, true);
  } finally {
    await close();
  }
});

test('unknown project returns a structured MCP error instead of crashing', async () => {
  const { client, close } = await connectInMemory();
  try {
    const result = await client.callTool({
      name: 'adjust_track_mix',
      arguments: { project_id: 'prj-9999', track_id: 'trk-lead', volume_db: 3 },
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /not found/i);
  } finally {
    await close();
  }
});

test('SSE transport: /mcp/sse + /mcp/messages serves tools and resources', async () => {
  const client = new Client({ name: 'artraw-mcp-sse-test', version: '1.0.0' });
  const transport = new SSEClientTransport(new URL(`${base}/mcp/sse`));
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'run_producer_prompt'));

    const result = parseToolText(await client.callTool({
      name: 'adjust_track_mix',
      arguments: { project_id: projectId, track_id: 'trk-lead', mute: true },
    }));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.project.tracks.find((t) => t.id === 'trk-lead').muted, true);

    const state = await readResourceJson(client, `daw://project/${projectId}/state`);
    assert.equal(state.tracks.find((t) => t.id === 'trk-lead').muted, true);
  } finally {
    await client.close().catch(() => {});
  }
});

test('Streamable HTTP transport: POST /mcp serves an MCP session', async () => {
  const client = new Client({ name: 'artraw-mcp-http-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`));
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 15);

    const result = parseToolText(await client.callTool({
      name: 'adjust_track_mix',
      arguments: { project_id: projectId, track_id: 'trk-lead', mute: false },
    }));
    assert.equal(result.ok, true, JSON.stringify(result));
  } finally {
    await client.close().catch(() => {});
  }
});

test('stdio transport: `node server/mcp/server.js` speaks MCP on process pipes', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(repoRoot, 'server/mcp/server.js')],
    cwd: repoRoot,
    env: {
      ...process.env,
      DATA_DIR: config.dataDir,
      DATABASE_PATH: config.databasePath,
      STORAGE_DRIVER: 'sqlite',
      LLM_PROVIDER: 'none',
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'artraw-mcp-stdio-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'import_audio_to_track'));

    const state = await readResourceJson(client, `daw://project/${projectId}/state`);
    assert.equal(state.bpm, 124);

    const result = parseToolText(await client.callTool({
      name: 'adjust_track_mix',
      arguments: { project_id: projectId, track_id: 'trk-lead', solo: true },
    }));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.project.tracks.find((t) => t.id === 'trk-lead').solo, true);
  } finally {
    await client.close().catch(() => {});
  }
});

test('mcp-config.json registers the stdio server for OpenCode', async () => {
  const raw = await fs.readFile(path.join(repoRoot, 'mcp-config.json'), 'utf8');
  const snippet = JSON.parse(raw);
  const local = snippet.mcp['artraw-studio'];
  assert.equal(local.type, 'local');
  assert.equal(local.command[0], 'node');
  assert.ok(local.command.join(' ').includes('server/mcp/server.js'));
  assert.equal(local.environment.STORAGE_DRIVER, 'sqlite');
  const remote = snippet.mcp['artraw-studio-remote'];
  assert.equal(remote.type, 'remote');
  assert.ok(remote.url.endsWith('/mcp/sse'));
});
