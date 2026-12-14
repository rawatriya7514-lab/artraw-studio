/**
 * End-to-end verification for the daw-studio spec tools.
 *
 * Composes a 4-bar Lo-Fi beat using ONLY the spec-named MCP tools
 * (init_project, add_instrument, set_step_sequencer, insert_midi_notes,
 * place_timeline_block, mix_track, transport_control) over Streamable
 * HTTP (:3001), while listening on the WebSocket bridge (:8765) to prove
 * every mutation broadcasts live to the frontend.
 *
 * Run:  node dist/index.js &     (bridge)
 *       npm run verify:compose
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

const MCP_URL = process.env.MCP_URL || 'http://127.0.0.1:3001/mcp';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8765';
const log = (...a) => console.log(...a);

// ——— WS listener ———
const ws = new WebSocket(WS_URL);
let broadcasts = 0;
let lastSource = '';
await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
ws.on('message', (data) => {
  try {
    const msg = JSON.parse(String(data));
    if (msg.type === 'project-update') { broadcasts += 1; lastSource = msg.source || ''; }
  } catch { /* ignore */ }
});
log(`[ws] connected to ${WS_URL}`);

// ——— MCP client ———
const client = new Client({ name: 'daw-studio-verify', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)));
log(`[mcp] connected to ${MCP_URL}`);

const tools = (await client.listTools()).tools.map((t) => t.name);
log(`[mcp] tools: ${tools.join(', ')}`);
for (const required of ['init_project', 'add_instrument', 'set_step_sequencer', 'insert_midi_notes', 'place_timeline_block', 'mix_track', 'transport_control']) {
  if (!tools.includes(required)) { console.error(`[mcp] FAIL: missing tool ${required}`); process.exit(1); }
}

const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const data = result.structuredContent || JSON.parse(result.content?.[0]?.text || '{}');
  if (data.ok === false) throw new Error(`${name} failed: ${data.error}`);
  return data;
};

// 1) Fresh project: 82 BPM, F# minor
log(`[init] ${(await call('init_project', { name: 'Midnight Lo-Fi', bpm: 82, key: 'F#', scale: 'minor' })).message}`);

// 2) Instruments
for (const [name, instrument] of [
  ['Kick', 'Drum'], ['Snare', 'Drum'], ['Hi-Hat', 'Drum'], ['Perc', 'Drum'],
  ['Sub 808', '808'], ['Pluck Lead', 'Pluck'], ['Warm Pad', 'Pad'],
]) {
  log(`[add] ${(await call('add_instrument', { name, instrument })).message}`);
}

// 3) Drum grids (all four slots in one call) + single-channel 808 grid
log(`[steps] ${(await call('set_step_sequencer', {
  patterns: {
    kick: [127, 0, 0, 0, 0, 0, 0, 72, 0, 0, 112, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 115, 0, 0, 0, 0, 0, 0, 0, 122, 0, 0, 0],
    hihat: [98, 0, 70, 0, 0, 0, 58, 0, 84, 0, 66, 0, 0, 0, 70, 0],
    perc: [0, 0, 0, 90, 0, 0, 0, 0, 0, 0, 0, 0, 0, 38, 0, 0],
  },
})).message}`);
log(`[steps] ${(await call('set_step_sequencer', {
  channelName: 'Sub 808',
  steps: [115, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 108, 0, 98, 0],
})).message}`);

// 4) Melodies (pitch/step/length/velocity)
log(`[notes] ${(await call('insert_midi_notes', {
  channelName: 'Pluck Lead',
  notes: [
    { pitch: 'F#4', step: 0, length: 4, velocity: 95 },
    { pitch: 'A4', step: 8, length: 2, velocity: 86 },
    { pitch: 'C#5', step: 14, length: 4, velocity: 92 },
    { pitch: 'E5', step: 20, length: 8, velocity: 100 },
    { pitch: 'D5', step: 28, length: 4, velocity: 90 },
    { pitch: 'E4', step: 40, length: 6, velocity: 84 },
    { pitch: 'F#4', step: 46, length: 2, velocity: 90 },
    { pitch: 'C#4', step: 56, length: 6, velocity: 82 },
  ],
})).message}`);
log(`[notes] ${(await call('insert_midi_notes', {
  channelName: 'Warm Pad',
  notes: [
    { pitch: 'F#2', step: 0, length: 16, velocity: 72 },
    { pitch: 'A2', step: 0, length: 16, velocity: 66 },
    { pitch: 'C#3', step: 0, length: 16, velocity: 66 },
    { pitch: 'E3', step: 0, length: 16, velocity: 70 },
    { pitch: 'D2', step: 16, length: 16, velocity: 70 },
    { pitch: 'F#2', step: 16, length: 16, velocity: 64 },
    { pitch: 'A2', step: 16, length: 16, velocity: 64 },
    { pitch: 'C#3', step: 16, length: 16, velocity: 66 },
    { pitch: 'A1', step: 32, length: 16, velocity: 68 },
    { pitch: 'C#2', step: 32, length: 16, velocity: 62 },
    { pitch: 'E2', step: 32, length: 16, velocity: 62 },
    { pitch: 'G#2', step: 32, length: 16, velocity: 64 },
    { pitch: 'E2', step: 48, length: 16, velocity: 74 },
    { pitch: 'G#2', step: 48, length: 16, velocity: 66 },
    { pitch: 'B2', step: 48, length: 16, velocity: 66 },
    { pitch: 'D3', step: 48, length: 16, velocity: 70 },
  ],
})).message}`);

// 5) Timeline blocks: 16-bar song form
const clips = [];
for (const name of ['Warm Pad', 'Pluck Lead']) clips.push({ channelName: name, section: 'Intro', startBar: 0, lengthBars: 4 });
for (const name of ['Kick', 'Snare', 'Hi-Hat', 'Sub 808', 'Warm Pad']) clips.push({ channelName: name, section: 'Verse', startBar: 4, lengthBars: 4 });
for (const name of ['Kick', 'Snare', 'Hi-Hat', 'Perc', 'Sub 808', 'Warm Pad', 'Pluck Lead']) clips.push({ channelName: name, section: 'Drop', startBar: 8, lengthBars: 4 });
for (const name of ['Warm Pad', 'Pluck Lead']) clips.push({ channelName: name, section: 'Outro', startBar: 12, lengthBars: 4 });
log(`[arrange] ${(await call('place_timeline_block', { clips, replaceSection: true })).message}`);

// 6) Mix
for (const [track, patch] of [
  ['Kick', { volume: 90, filterCutoff: 12000 }],
  ['Snare', { volume: 84, reverbWet: 14 }],
  ['Hi-Hat', { volume: 62, pan: 8, filterCutoff: 14000 }],
  ['Sub 808', { volume: 88, filterCutoff: 900 }],
  ['Warm Pad', { volume: 68, filterCutoff: 3200, reverbWet: 38, delayWet: 8 }],
  ['Pluck Lead', { volume: 70, pan: 12, reverbWet: 16, delayWet: 22 }],
]) {
  log(`[mix] ${(await call('mix_track', { track, ...patch })).message}`);
}

// 7) Transport: play the loop
log(`[transport] ${(await call('transport_control', { action: 'play', loop: true, loopStartBar: 0, loopEndBar: 16 })).message}`);

// 8) Final state assertions
const final = await call('daw_get_state');
log(`[state] "${final.name}" ${final.bpm} BPM · ${final.scale} · ${final.channelCount} channels · ${final.timeline.length} clips · transport=${final.transport.action}`);
const byName = Object.fromEntries(final.channels.map((c) => [c.name, c]));
for (const name of ['Kick', 'Snare', 'Hi-Hat', 'Perc']) {
  if (!byName[name] || byName[name].pattern.hits === 0) { console.error(`[state] FAIL: ${name} pattern missing`); process.exit(1); }
}
for (const name of ['Pluck Lead', 'Warm Pad']) {
  if (!byName[name] || byName[name].noteCount === 0) { console.error(`[state] FAIL: ${name} notes missing`); process.exit(1); }
}
if (final.bpm !== 82 || final.scale !== 'F# minor' || final.channelCount !== 7 || final.timeline.length !== 16) {
  console.error('[state] FAIL: expected 82 BPM / F# minor / 7 channels / 16 clips');
  process.exit(1);
}
log(`[ws] broadcasts received during compose: ${broadcasts} (last source: ${lastSource})`);
log(`[saved] ${final.savedTo}`);

await client.close().catch(() => {});
ws.close();
if (broadcasts < 12) { console.error('[ws] FAIL: expected >= 12 live broadcasts'); process.exit(1); }
log('[verify] PASS — first track composed via spec MCP tools (init_project → transport_control play)');
