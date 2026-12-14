/**
 * Phase-4 self-test: compose a 4-bar Lo-Fi Hip-Hop beat using ONLY the new
 * daw_* MCP tools (Streamable HTTP on :3001), while listening on the
 * WebSocket bridge (:8765) to prove every mutation broadcasts live.
 *
 * Run:  node dist/index.js &   (server)
 *       npm run test:compose   (this script)
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

const MCP_URL = process.env.MCP_URL || 'http://127.0.0.1:3001/mcp';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8765';
const log = (...a) => console.log(...a);

// ——— WS listener (counts live broadcasts) ———
const ws = new WebSocket(WS_URL);
let broadcasts = 0;
let lastSource = '';
await new Promise((resolve, reject) => {
  ws.on('open', resolve);
  ws.on('error', reject);
});
ws.on('message', (data) => {
  try {
    const msg = JSON.parse(String(data));
    if (msg.type === 'project-update') {
      broadcasts += 1;
      lastSource = msg.source || '';
    }
  } catch { /* ignore */ }
});
log(`[ws] connected to ${WS_URL} — listening for live broadcasts`);

// ——— MCP client ———
const client = new Client({ name: 'artraw-compose-test', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)));
log(`[mcp] connected to ${MCP_URL}`);

const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const data = result.structuredContent
    || JSON.parse(result.content?.[0]?.text || '{}');
  if (data.ok === false) throw new Error(`${name} failed: ${data.error}`);
  return data;
};

// 1) Inspect state
const initial = await call('daw_get_state');
log(`[state] "${initial.name}" — ${initial.bpm} BPM · ${initial.scale} · ${initial.channelCount} channels`);

// 2) Channels
const mk = async (name, instrument) => {
  const r = await call('daw_add_channel', { name, instrument });
  log(`[add] ${r.message}`);
  return r.channel;
};
const kick = await mk('Kick', 'Drum');
const snare = await mk('Snare', 'Drum');
const hat = await mk('Hat', 'Drum');
const sub = await mk('Sub 808', '808');
const pluck = await mk('Pluck Lead', 'Pluck');
const pad = await mk('Warm Pad', 'Pad');
const keys = await mk('LoFi Keys', 'Keys');

// 3) Drums: manual pocket + Euclidean bounce with a swung ghost note
log(`[drums] ${(await call('daw_program_drums', {
  channelId: kick.id,
  steps: [{ step: 0, velocity: 127 }, { step: 10, velocity: 112 }, { step: 7, velocity: 72 }],
})).message}`);
log(`[drums] ${(await call('daw_program_drums', {
  channelId: snare.id,
  steps: [{ step: 4, velocity: 115 }, { step: 12, velocity: 122 }],
})).message}`);
log(`[drums] ${(await call('daw_program_drums', {
  channelId: hat.id,
  euclidean: { pulses: 5, steps: 16, velocity: 80 },
  steps: [{ step: 0, velocity: 98 }, { step: 7, velocity: 58 }, { step: 14, velocity: 70 }],
})).message}`);

// 4) Harmony + melody: F#m7 – D – A – E (one chord per bar, 4-bar loop)
log(`[compose] ${(await call('daw_compose_midi', {
  channelId: pad.id,
  chords: [
    { root: 'F#2', quality: 'min7', startBeat: 0, durationBeats: 4, velocity: 72 },
    { root: 'D2', quality: 'major', startBeat: 4, durationBeats: 4, velocity: 70 },
    { root: 'A2', quality: 'major', startBeat: 8, durationBeats: 4, velocity: 70 },
    { root: 'E2', quality: 'major', startBeat: 12, durationBeats: 4, velocity: 74 },
  ],
})).message}`);
log(`[compose] ${(await call('daw_compose_midi', {
  channelId: keys.id,
  chords: [
    { root: 'F#3', quality: 'min7', startBeat: 2.5, durationBeats: 1.25, velocity: 88 },
    { root: 'D3', quality: 'maj7', startBeat: 6.5, durationBeats: 1.25, velocity: 84 },
    { root: 'A2', quality: 'major', startBeat: 10.5, durationBeats: 1.25, velocity: 86 },
    { root: 'E3', quality: 'major', startBeat: 14.5, durationBeats: 1.25, velocity: 88 },
  ],
})).message}`);
log(`[compose] ${(await call('daw_compose_midi', {
  channelId: pluck.id,
  notes: [
    { note: 'F#4', startBeat: 0, durationBeats: 1, velocity: 95 },
    { note: 'A4', startBeat: 2, durationBeats: 0.5, velocity: 86 },
    { note: 'C#5', startBeat: 3.5, durationBeats: 1, velocity: 92 },
    { note: 'E5', startBeat: 5, durationBeats: 2, velocity: 100 },
    { note: 'D5', startBeat: 7, durationBeats: 1, velocity: 90 },
    { note: 'A4', startBeat: 8, durationBeats: 1.5, velocity: 88 },
    { note: 'E4', startBeat: 10, durationBeats: 1, velocity: 84 },
    { note: 'F#4', startBeat: 11.5, durationBeats: 0.5, velocity: 90 },
    { note: 'E4', startBeat: 12, durationBeats: 1.5, velocity: 86 },
    { note: 'C#4', startBeat: 14, durationBeats: 1, velocity: 82 },
  ],
})).message}`);
log(`[compose] ${(await call('daw_compose_midi', {
  channelId: sub.id,
  notes: [
    { note: 'F#1', startBeat: 0, durationBeats: 1.5, velocity: 115 },
    { note: 'F#1', startBeat: 3.5, durationBeats: 1, velocity: 102 },
    { note: 'D2', startBeat: 4, durationBeats: 2, velocity: 110 },
    { note: 'A1', startBeat: 8, durationBeats: 1.5, velocity: 108 },
    { note: 'E2', startBeat: 12, durationBeats: 2, velocity: 112 },
    { note: 'E2', startBeat: 14.5, durationBeats: 1, velocity: 98 },
  ],
})).message}`);

// 5) Arrange: 16-bar song form — Intro / Verse / Drop / Outro
const clips = [];
for (const [name, ch] of [['Warm Pad', pad], ['Pluck Lead', pluck]]) {
  clips.push({ channelId: ch.id, section: 'Intro', startBar: 0, lengthBars: 4 });
}
for (const ch of [kick, snare, hat, sub, pad, keys]) {
  clips.push({ channelId: ch.id, section: 'Verse', startBar: 4, lengthBars: 4 });
}
for (const ch of [kick, snare, hat, sub, pad, keys, pluck]) {
  clips.push({ channelId: ch.id, section: 'Drop', startBar: 8, lengthBars: 4 });
}
for (const ch of [pad, keys]) {
  clips.push({ channelId: ch.id, section: 'Outro', startBar: 12, lengthBars: 4 });
}
log(`[arrange] ${(await call('daw_arrange_timeline', { clips, replaceSection: true })).message}`);

// 6) Mix
const mixes = [
  [kick, { volume: 90, filterCutoff: 12000 }],
  [snare, { volume: 84, reverbWet: 14 }],
  [hat, { volume: 62, pan: 8, filterCutoff: 14000 }],
  [sub, { volume: 88, filterCutoff: 900 }],
  [pad, { volume: 68, filterCutoff: 3200, reverbWet: 38, delayWet: 8 }],
  [keys, { volume: 74, pan: -8, reverbWet: 18, delayWet: 14 }],
  [pluck, { volume: 70, pan: 12, reverbWet: 16, delayWet: 22 }],
];
for (const [ch, patch] of mixes) {
  log(`[mix] ${(await call('daw_mix_channel', { channelId: ch.id, ...patch })).message}`);
}

// 7) Transport: play the full 16-bar loop
log(`[transport] ${(await call('daw_transport', { action: 'play', loop: true, loopStartBar: 0, loopEndBar: 16 })).message}`);

// 8) Verify final state
const final = await call('daw_get_state');
log(`[state] final: ${final.channelCount} channels, ${final.timeline.length} clips, transport=${final.transport.action}, loop=${final.transport.loop.startBar}–${final.transport.loop.endBar}`);
for (const c of final.channels) {
  log(`  - ${c.name} (${c.instrument}): ${c.pattern.hits} step hits, ${c.noteCount} notes, vol ${c.mixer.volume}, verb ${c.mixer.reverbWet}%`);
}
log(`[ws] broadcasts received during compose: ${broadcasts} (last source: ${lastSource})`);
log(`[saved] project.daw.json → ${final.savedTo}`);

await client.close().catch(() => {});
ws.close();
if (broadcasts < 10) {
  console.error('[ws] FAIL: expected >= 10 live broadcasts');
  process.exit(1);
}
if (final.channelCount !== 7 || final.timeline.length !== 17) {
  console.error('[state] FAIL: expected 7 channels / 17 clips');
  process.exit(1);
}
log('[compose] PASS — Lo-Fi beat composed entirely via daw_* MCP tools');
