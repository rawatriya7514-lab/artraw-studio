import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import {
  FX_PRESETS,
  composeFxFromPrompt,
  expandFxPreset,
} from '../lib/producer/knowledge.js';
import { rulesProducer } from '../lib/producer/rules.js';
import { executeProducerPlan } from '../lib/producer/agent.js';
import { normalizeToolCall } from '../lib/producer/tools.js';
import { writeTestWav } from './fixtures.js';

const tmpRoot = process.env.TMPDIR || os.tmpdir();
let dir;
let config;
let server;
let base;
let wavPath;

const sampleProject = () => ({
  transport: { bpm: 118, timeSignature: '4/4', master: 82, loop: false, loopStart: 0, loopEnd: 16 },
  playhead: 0,
  selectedTrackId: 'trk-lead',
  tracks: [
    {
      id: 'trk-lead', name: 'Lead Vocal', type: 'audio', volume: 76, pan: 0,
      muted: false, solo: false, armed: true,
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
    {
      id: 'trk-drums', name: 'Indie Kit', type: 'midi', volume: 76, pan: 0,
      muted: false, solo: false,
      fx: {
        eq: { on: true, low: 0, mid: 0, high: 0 },
        compressor: { on: true, threshold: -20, ratio: 3 },
        reverb: { on: false, mix: 18, decay: 2.4 },
        delay: { on: false, time: 280, feedback: 28 },
      },
    },
  ],
  clips: [
    { id: 'clip-vox', trackId: 'trk-lead', name: 'Lead Vox', start: 4, length: 12, offset: 0, sourceLength: 16, kind: 'audio' },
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

before(async () => {
  dir = await fs.mkdtemp(path.join(tmpRoot, 'artraw-producer-test-'));
  wavPath = path.join(dir, 'vocal-take.wav');
  writeTestWav(wavPath, { seconds: 12, bpm: 120 });
  config = loadConfig({
    dataDir: path.join(dir, 'data'),
    storageDriver: 'files',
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
  await fs.rm(dir, { recursive: true, force: true });
});

test('knowledge: mixing terms map to concrete engineer values', () => {
  assert.deepEqual(FX_PRESETS.crisp_vocals.eq, { low: -2.5, mid: 2.5, high: 3.5 });
  assert.equal(FX_PRESETS.radio_vocal.compressor.ratio, 4);
  assert.equal(FX_PRESETS.radio_vocal.reverb.mix, 8);

  const crisp = composeFxFromPrompt('make the vocals crisp and clear');
  assert.equal(crisp.patches.eq.high, 3.5);
  assert.equal(crisp.patches.compressor.threshold, -22);

  const mud = composeFxFromPrompt('remove the muddiness from the vocal');
  assert.equal(mud.patches.eq.mid, -2.5);
  assert.equal(mud.patches.eq.low, -3);

  const hall = composeFxFromPrompt('add a slight hall reverb to the vocal');
  assert.equal(hall.patches.reverb.mix, 20);
  assert.ok(hall.patches.reverb.decay >= 3);

  const radio = composeFxFromPrompt('give the vocal a radio vocal effect');
  assert.equal(radio.patches.eq.low, -6);
  assert.equal(radio.patches.eq.mid, 4);

  const expanded = expandFxPreset({ preset: 'sidechain_kick' });
  assert.equal(expanded.compressor.ratio, 4);
  assert.equal(expanded.compressor.threshold, -16);

  const hinted = expandFxPreset({
    eq_settings: { mudDb: -3, presenceDb: 2, airDb: 2 },
    reverb_mix: 12,
  });
  // expanded via normalizeEqSettings: mud→mid, presence split mid/high, air→high.
  assert.ok(hinted.eq.mid <= -1.8 && hinted.eq.high >= 2.8);
  assert.equal(hinted.reverb.mix, 12);
  assert.equal(hinted.reverb.on, true);
});

test('tool normalization accepts OpenAI, flat and nested shapes; rejects junk', () => {
  assert.equal(normalizeToolCall({
    function: { name: 'adjust_track_mix', arguments: '{"track_id":"t1","volume_db":-2}' },
  }).tool, null); // raw OpenAI envelope is unwrapped by the agent parser, not here
  assert.deepEqual(
    normalizeToolCall({ tool: 'adjust_track_mix', args: { track_id: 't1', volume_db: 99 } }),
    { tool: 'adjust_track_mix', args: { track_id: 't1', volume_db: 12 } },
  );
  assert.equal(normalizeToolCall({ type: 'explode_everything' }).tool, null);
  assert.equal(normalizeToolCall({ tool: 'adjust_track_mix', args: {} }).tool, null);
});

test('rules planner turns the example prompt into an ordered producer plan', () => {
  const plan = rulesProducer(
    'Mix my vocals cleanly over this beat with a slight hall reverb and export',
    sampleProject(),
    {},
  );
  const tools = plan.calls.map((entry) => entry.tool);
  assert.equal(tools[0], 'align_and_sync');
  assert.ok(tools.includes('apply_fx_preset'));
  assert.ok(tools.includes('adjust_track_mix'));
  assert.equal(tools.at(-1), 'render_final_track');

  const fx = plan.calls.find((entry) => entry.tool === 'apply_fx_preset');
  assert.equal(fx.args.reverb_mix, 20);
  assert.ok(fx.args.preset.includes('clean_vocal'));
  assert.equal(fx.args.eq_settings.low, -2);
});

test('rules planner targets the vocal even when the beat track is literally named "Beat"', () => {
  const project = sampleProject();
  project.tracks[1] = { ...project.tracks[1], id: 'trk-beat', name: 'Beat' };
  project.clips[1] = { ...project.clips[1], trackId: 'trk-beat' };
  const plan = rulesProducer(
    'Mix my vocals cleanly over this beat with a slight hall reverb and export',
    project,
    {},
  );
  const fx = plan.calls.find((entry) => entry.tool === 'apply_fx_preset');
  assert.equal(fx.args.track_id, 'trk-lead');
  assert.equal(fx.args.reverb_decay, 3.2);
});

test('execution loop: sync snaps vocal to beat, mix moves faders by dB law, render recorded', () => {
  const project = sampleProject();
  const executed = executeProducerPlan([
    { tool: 'align_and_sync', args: { vocal_track_id: 'trk-lead', beat_track_id: 'trk-drums', target_bpm: 124 } },
    { tool: 'adjust_track_mix', args: { track_id: 'trk-drums', volume_db: -6 } },
    { tool: 'render_final_track', args: { format: 'wav' } },
  ], project, { files: [] });

  assert.equal(executed.project.transport.bpm, 124);
  assert.equal(executed.project.clips.find((clip) => clip.id === 'clip-vox').start, 0);
  assert.equal(executed.project.clips.find((clip) => clip.id === 'clip-vox').sourceBpm, 118);
  // Gain law (fader/76)^2: −6 dB ⇒ fader ×10^(−6/40) ≈ 0.708 ⇒ 76→53.8.
  const drums = executed.project.tracks.find((track) => track.id === 'trk-drums');
  assert.ok(Math.abs(drums.volume - 53.8) < 0.2, `drums volume ${drums.volume}`);
  assert.deepEqual(executed.project.renderRequest, { format: 'wav', engine: 'frontend', status: 'requested' });
  assert.equal(executed.steps.length, 3);
  assert.ok(executed.steps.every((step) => step.status === 'applied'));
});

test('BandLab plugin intents: chorus/distortion/gate/wah reach the executed track FX', () => {
  const plan = rulesProducer(
    'Add chorus, distortion, a noise gate and wah to the lead vocal and make it wider',
    sampleProject(),
    {},
  );
  const fxCall = plan.calls.find((entry) => entry.tool === 'apply_fx_preset');
  assert.ok(fxCall, 'expected an apply_fx_preset call');
  assert.equal(fxCall.args.fx?.chorus?.on, true);
  assert.equal(fxCall.args.fx?.distortion?.on, true);
  assert.equal(fxCall.args.fx?.gate?.on, true);
  assert.equal(fxCall.args.fx?.wah?.on, true);
  assert.equal(fxCall.args.fx?.imager?.width, 130);

  const executed = executeProducerPlan(plan.calls, sampleProject(), { files: [] });
  const lead = executed.project.tracks.find((track) => track.id === 'trk-lead');
  assert.equal(lead.fx.chorus.on, true);
  assert.equal(lead.fx.chorus.mix, 40);
  assert.equal(lead.fx.distortion.on, true);
  assert.equal(lead.fx.gate.threshold, -42);
  assert.equal(lead.fx.wah.on, true);
  assert.equal(lead.fx.imager.width, 130);
  assert.ok(executed.steps.every((step) => step.status !== 'error'));
});

test('sidechain intent ducks the beat track and records the routing', () => {
  const plan = rulesProducer('Sidechain the beat to the kick so the vocal punches through', sampleProject(), {});
  const executed = executeProducerPlan(plan.calls, sampleProject(), { files: [] });
  const beat = executed.project.tracks.find((track) => track.id === 'trk-drums');
  assert.equal(beat.fx.compressor.ratio, 4);
  assert.ok(beat.volume < 76, `beat volume ${beat.volume}`);
  assert.equal(executed.project.sidechain.targetTrackId, 'trk-drums');
  assert.equal(executed.project.sidechain.amountDb, -2);
});

test('producer API: upload → import_audio_to_track → clean mix → export, with summary + undo', async () => {
  const data = await fs.readFile(wavPath);
  const form = new FormData();
  form.append('file', new Blob([data], { type: 'audio/wav' }), 'vocal-take.wav');
  form.append('kind', 'vocal');
  form.append('analyze', 'true'); // producer imports want BPM + waveform peaks
  const uploadRes = await fetch(`${base}/api/audio/upload`, { method: 'POST', body: form });
  assert.equal(uploadRes.status, 201);
  const upload = await uploadRes.json();
  assert.ok(upload.id);

  const res = await req('POST', '/api/agent/produce', {
    prompt: 'Import my vocal, mix it cleanly over this beat with a slight hall reverb and export',
    project: sampleProject(),
    fileIds: [upload.id],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const body = res.body;
  assert.equal(body.source, 'rules'); // tests force LLM_PROVIDER=none
  assert.equal(body.toolCalls[0].tool, 'import_audio_to_track');

  const importedTrack = body.project.tracks.find((track) => track.name === 'Lead Vocal');
  assert.ok(importedTrack);
  const importedClip = body.project.clips.find((clip) => clip.fileUrl && clip.fileUrl.includes(upload.storedName));
  assert.ok(importedClip, 'imported clip carries the uploaded file URL');
  assert.ok(Array.isArray(importedClip.peaks) && importedClip.peaks.length > 100);

  const lead = body.project.tracks.find((track) => track.id === 'trk-lead');
  assert.equal(lead.fx.reverb.on, true);
  assert.equal(lead.fx.reverb.mix, 20);
  assert.equal(body.renderRequest.format, 'wav');

  assert.ok(body.summaryLines.length >= 3);
  assert.ok(body.summary.includes('Lead Vocal'));
  assert.ok(body.summary.includes('reverb 20%'));
  assert.equal(body.undo.available, true);
  assert.equal(body.undo.mode, 'client_snapshot');

  const steps = body.steps.map((step) => step.tool);
  assert.ok(steps.indexOf('import_audio_to_track') < steps.indexOf('apply_fx_preset'));
  assert.ok(steps.indexOf('apply_fx_preset') < steps.indexOf('render_final_track'));
});

test('producer API: unknown file ids warn instead of failing the whole mix', async () => {
  const res = await req('POST', '/api/agent/command', {
    prompt: 'Mix my vocals cleanly over this beat',
    project: sampleProject(),
    fileIds: ['missing-file-id-123'],
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.warnings.some((warning) => warning.includes('missing-file-id-123')));
  assert.ok(res.body.actions.length > 0);
});

test('tool catalog endpoint exposes tools, presets and the frequency map', async () => {
  const res = await req('GET', '/api/agent/tools');
  assert.equal(res.status, 200);
  const names = res.body.tools.map((tool) => tool.function.name);
  assert.deepEqual(names, [
    'import_audio_to_track', 'adjust_track_mix', 'apply_fx_preset', 'align_and_sync', 'render_final_track',
  ]);
  assert.equal(res.body.presets.crisp_vocals.label, 'Crisp vocals');
  assert.ok(res.body.frequencyMap.length >= 4);

  const providers = await req('GET', '/api/agent/providers');
  assert.equal(providers.body.sdk, 'openai');
  assert.ok(Array.isArray(providers.body.available));
});
