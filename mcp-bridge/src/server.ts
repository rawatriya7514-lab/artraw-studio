/**
 * daw-mcp — MCP server for the modular local-first BandLab + FL Studio clone
 * (frontend in ../daw-web).
 *
 * One McpServer, three transports:
 *   - stdio            `node dist/index.js --stdio`   (OpenCode, Claude Code, Codex)
 *   - Streamable HTTP  POST /mcp on port 3001         (IDE agents)
 *   - SSE (legacy)     GET /sse + POST /messages
 *
 * Tools (strict Zod schemas — LLMs cannot hallucinate parameters):
 *   create_beat_pattern    kick / snare / hihat / perc step grids (16 or 32 steps)
 *   add_melody_notes       piano-roll notes: pitch, step, length, velocity
 *   set_bpm_and_key        tempo, key/scale, time signature
 *   add_track_arrangement  place tracks on Intro/Verse/Chorus/Drop/Bridge/Outro
 *   set_mixer_levels       volume, pan, filter cutoff, reverb, delay per track
 *   play_or_stop           play / pause / stop + loop bar range
 *   daw_get_state          (bonus) full project inspection
 *
 * Single source of truth: in-memory ProjectState (state.ts), autosaved to
 * project.daw.json on every mutation, broadcast live to daw-web over
 * ws://localhost:8765 (bridge.ts) — the browser UI updates with no reload.
 */
import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import {
  INSTRUMENTS,
  SECTIONS,
  ProjectStore,
  defaultProject,
  loopBars,
  midiToName,
  noteToMidi,
  type Channel,
  type Instrument,
} from './state.js';
import { startWsBridge, WS_PORT } from './bridge.js';

export const MCP_SERVER_NAME = 'daw-studio';
export const MCP_SERVER_VERSION = '1.0.0';
export const HTTP_PORT = Number(process.env.PORT) || 3001;

// ——— Schemas ———

/** Step values: 0 = off, 1 = hit (default velocity), 2–127 = explicit velocity. */
const stepArray = z
  .array(z.union([z.boolean(), z.number().int().min(0).max(127)]))
  .max(32)
  .describe('Step grid: 0/1 or velocity 0–127 per step (16 or 32 steps)');

const noteInput = z.object({
  pitch: z.union([z.string().min(1).max(6), z.number().int().min(0).max(127)])
    .describe('Note name ("C4", "F#3", "Bb2") or MIDI number 0–127'),
  step: z.number().min(0).max(4096).optional()
    .describe('16th-note step from the loop top (0 = first 16th). Alternative to startBeat.'),
  startBeat: z.number().min(0).max(4096).optional().describe('Start in beats (alternative to step)'),
  length: z.number().min(0.25).max(256).optional()
    .describe('Length in 16th-note steps (4 steps = 1 beat). Alternative to durationBeats.'),
  durationBeats: z.number().min(0.05).max(64).optional().describe('Length in beats (alternative to length)'),
  velocity: z.number().int().min(1).max(127).optional().describe('Velocity 1–127 (default 100)'),
});

const clipInput = z.object({
  channelId: z.string().min(1).optional().describe('Channel id (from create_beat_pattern / daw_get_state)'),
  channelName: z.string().min(1).max(60).optional().describe('Channel name, e.g. "Kick" (created if missing)'),
  track: z.string().min(1).max(60).optional().describe('Alias for channelName'),
  instrument: z.enum(INSTRUMENTS).optional().describe('Instrument used if the channel must be created'),
  section: z.enum(SECTIONS).optional().describe('Section name (default Verse)'),
  startBar: z.number().int().min(0).max(512).describe('0-based bar where the clip starts'),
  lengthBars: z.number().min(0.25).max(512).optional().describe('Clip length in bars (default 4)'),
});

// ——— Result helpers ———

function toolResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

const errorResult = (error: unknown) =>
  toolResult({ ok: false, error: String((error as Error)?.message || error || 'Unknown error') });

// ——— Channel helpers ———

/** Find a channel by id/name, creating "<name>" with the given instrument if missing. */
function ensureChannel(store: ProjectStore, ref: string, instrument: Instrument, created: Channel[]): Channel {
  const found = store.findChannel(ref);
  if (found) return found;
  const channel = store.newChannel(ref, instrument);
  created.push(channel);
  return channel;
}

/** Normalize 0/1/boolean/velocity step values into a 16/32-step velocity grid. */
function normalizeSteps(values: (boolean | number)[], defaultVelocity: number, length: 16 | 32): number[] {
  const grid = Array.from({ length }, () => 0);
  values.slice(0, length).forEach((value, i) => {
    if (value === true) grid[i] = defaultVelocity;
    else if (value === false || value === 0) grid[i] = 0;
    else if (value === 1) grid[i] = defaultVelocity;
    else grid[i] = value;
  });
  return grid;
}

const channelSummary = (c: Channel) => ({
  id: c.id,
  name: c.name,
  instrument: c.instrument,
  color: c.color,
  mixer: c.mixer,
  pattern: { length: c.pattern.length, hits: c.pattern.steps.filter(Boolean).length, steps: c.pattern.steps },
  noteCount: c.notes.length,
  notes: c.notes,
});

// ——— MCP server factory ———

export function createDawMcpServer(store: ProjectStore): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        'daw-studio MCP bridge for the BandLab + FL Studio-inspired web DAW (../frontend). Workflow: ' +
        'init_project (name/bpm/key) → add_instrument → set_step_sequencer (kick/snare/hihat/perc grids) → ' +
        'insert_midi_notes (pitch/step/length/velocity) → place_timeline_block → mix_track → transport_control play. ' +
        'Channel references accept channel ids or exact names; missing channels are auto-created. ' +
        'Every mutation auto-saves to project.daw.json and updates the browser live over ws://localhost:8765 ' +
        '(no page reload). The frontend also exports .mid and records WAV bounces locally — no paid APIs anywhere. ' +
        'Call daw_get_state to inspect before editing.',
    },
  );

  server.registerTool(
    'init_project',
    {
      title: 'Init project',
      description:
        'Start a brand-new project: resets tempo, key/scale, channels, timeline and transport to defaults, then applies ' +
        'the settings you pass (name, bpm, key+scale, timeSignature). Call this first when composing a new track from scratch.',
      inputSchema: {
        name: z.string().min(1).max(80).optional().describe('Project name'),
        bpm: z.number().min(40).max(240).optional().describe('Tempo in BPM (40–240, default 82)'),
        key: z.string().min(1).max(30).optional().describe('Root key ("F#") or full scale ("F# minor")'),
        scale: z.string().min(1).max(30).optional().describe('Scale name ("minor", "major", "dorian", …) — combined with key'),
        timeSignature: z.string().regex(/^\d{1,2}\/\d{1,2}$/).optional().describe('e.g. "4/4", "3/4", "6/8"'),
      },
    },
    async (args) => {
      try {
        const fresh = defaultProject();
        if (args.name) fresh.name = args.name;
        if (args.bpm !== undefined) fresh.bpm = args.bpm;
        const scale = args.key && args.scale ? `${args.key} ${args.scale}` : args.key || args.scale;
        if (scale) fresh.scale = scale;
        if (args.timeSignature) {
          fresh.timeSignature = args.timeSignature;
          const beats = Number(args.timeSignature.split('/')[0]);
          if (Number.isFinite(beats) && beats > 0) fresh.beatsPerBar = beats;
        }
        const result = store.commit((st) => {
          Object.assign(st, fresh);
        }, 'init_project');
        return toolResult({
          ok: true,
          message: `Initialized "${result.name}" — ${result.bpm} BPM · ${result.scale} · ${result.timeSignature}, empty timeline.`,
          project: store.summary(),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'add_instrument',
    {
      title: 'Add instrument channel',
      description:
        'Add an instrument channel to the project. Instruments map to built-in Tone.js synths in the frontend ' +
        '(Drum → MembraneSynth kick + noise/metal hats, 808 → MembraneSynth sub, Pluck/Lead → FMSynth, Pad/Keys → PolySynth). ' +
        'Returns the channel id for set_step_sequencer / insert_midi_notes / mix_track.',
      inputSchema: {
        name: z.string().min(1).max(60).optional().describe('Channel name, e.g. "Kick", "LoFi Keys" (defaults to "<instrument> N")'),
        instrument: z.enum(INSTRUMENTS).describe('Instrument type: Drum | 808 | Pluck | Lead | Pad | Keys'),
      },
    },
    async (args) => {
      try {
        const channel = store.newChannel(args.name || '', args.instrument as Instrument);
        store.commit((st) => { st.channels.push(channel); }, 'add_instrument');
        return toolResult({
          ok: true,
          message: `Added ${channel.instrument} channel "${channel.name}".`,
          channel: store.summary().channels.find((c) => c.id === channel.id),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'set_step_sequencer',
    {
      title: 'Set step sequencer pattern',
      description:
        'Program the drum step grids in one call. Provide any of kick / snare / hihat / perc as 16- or 32-step arrays ' +
        '(0 = off, 1/true = hit at default velocity, 2–127 = explicit velocity). Channels named Kick, Snare, Hi-Hat ' +
        'and Perc are created automatically if missing. Patterns replace the previous grid unless clear=false.',
      inputSchema: {
        patterns: z
          .object({ kick: stepArray.optional(), snare: stepArray.optional(), hihat: stepArray.optional(), perc: stepArray.optional() })
          .optional()
          .describe('Nested form: { kick, snare, hihat, perc } step arrays'),
        kick: stepArray.optional().describe('Kick steps (16/32 values)'),
        snare: stepArray.optional().describe('Snare steps'),
        hihat: stepArray.optional().describe('Hi-hat steps'),
        perc: stepArray.optional().describe('Percussion steps'),
        gridLength: z.union([z.literal(16), z.literal(32)]).optional().describe('Grid length (inferred from arrays when omitted)'),
        velocity: z.number().int().min(1).max(127).optional().describe('Default velocity for 1/true steps (default 110)'),
        channelId: z.string().min(1).optional().describe('Single-channel mode: existing channel id'),
        channelName: z.string().min(1).max(60).optional().describe('Single-channel mode: channel name (created if missing)'),
        track: z.string().min(1).max(60).optional().describe('Alias for channelName'),
        instrument: z.enum(INSTRUMENTS).optional().describe('Instrument when creating the channel (default Drum)'),
        steps: stepArray.optional().describe('Single-channel mode: the 16/32-step grid for that one channel'),
        clear: z.boolean().optional().describe('Clear each programmed grid first (default true)'),
      },
    },
    async (args) => {
      try {
        // Single-channel mode: steps[] for one channel (created if named + missing).
        if (Array.isArray(args.steps) && args.steps.length > 0) {
          const ref = args.channelId || args.channelName || args.track;
          if (!ref) return errorResult(new Error('Single-channel mode needs channelId, channelName or track.'));
          const defaultVelocity = args.velocity ?? 110;
          const length = (args.gridLength ?? (args.steps.length > 16 ? 32 : 16)) as 16 | 32;
          const createdOne: Channel[] = [];
          const targetCh = ensureChannel(store, ref, (args.instrument ?? 'Drum') as Instrument, createdOne);
          const grid = normalizeSteps(args.steps, defaultVelocity, length);
          store.commit((st) => {
            for (const c of createdOne) if (!st.channels.some((x) => x.id === c.id)) st.channels.push(c);
            const target = st.channels.find((c) => c.id === targetCh.id)!;
            target.pattern = { length, steps: grid };
          }, 'set_step_sequencer');
          const ch = store.summary().channels.find((c) => c.id === targetCh.id)!;
          return toolResult({
            ok: true,
            message: `Set ${ch.pattern.hits} hit(s) on "${ch.name}" (${length}-step grid).`,
            channelId: ch.id,
            channelName: ch.name,
            gridLength: length,
            steps: ch.pattern.steps,
          });
        }
        const source = {
          kick: args.kick ?? args.patterns?.kick,
          snare: args.snare ?? args.patterns?.snare,
          hihat: args.hihat ?? args.patterns?.hihat,
          perc: args.perc ?? args.patterns?.perc,
        };
        const entries = (Object.entries(source) as [keyof typeof source, (boolean | number)[] | undefined][])
          .filter(([, v]) => Array.isArray(v) && v.length > 0);
        if (!entries.length) return errorResult(new Error('Provide steps[] for one channel, or at least one of patterns{kick,snare,hihat,perc} / kick / snare / hihat / perc.'));
        const defaultVelocity = args.velocity ?? 110;
        const length = (args.gridLength ?? (entries.some(([, v]) => (v as unknown[]).length > 16) ? 32 : 16)) as 16 | 32;
        const NAMES: Record<string, string> = { kick: 'Kick', snare: 'Snare', hihat: 'Hi-Hat', perc: 'Perc' };

        const created: Channel[] = [];
        const targets = entries.map(([key, values]) => ({
          key,
          channel: ensureChannel(store, NAMES[key], 'Drum', created),
          steps: normalizeSteps(values as (boolean | number)[], defaultVelocity, length),
        }));

        store.commit((s) => {
          for (const c of created) if (!s.channels.some((x) => x.id === c.id)) s.channels.push(c);
          for (const { channel, steps } of targets) {
            const target = s.channels.find((c) => c.id === channel.id)!;
            target.pattern = { length, steps };
          }
        }, 'set_step_sequencer');

        const summary = store.summary();
        const programmed = targets.map(({ key, channel }) => {
          const c = summary.channels.find((x) => x.id === channel.id)!;
          return { slot: key, channelId: c.id, channelName: c.name, hits: c.pattern.hits, steps: c.pattern.steps };
        });
        return toolResult({
          ok: true,
          message: `Programmed ${programmed.map((p) => `${p.slot}: ${p.hits} hits`).join(', ')} (${length}-step grid).`,
          gridLength: length,
          patterns: programmed,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'insert_midi_notes',
    {
      title: 'Insert MIDI notes',
      description:
        'Add piano-roll notes to a channel. Each note: pitch (name "F#3" or MIDI number), step (16th-note position, ' +
        '4 steps = 1 beat — or startBeat in beats), length (16th steps — or durationBeats), velocity 1–127. ' +
        'The channel is resolved by channelId or channelName, or created with the given instrument (default Lead). ' +
        'mode "append" (default) merges; "replace" rewrites the channel notes.',
      inputSchema: {
        channelId: z.string().min(1).optional().describe('Existing channel id'),
        channelName: z.string().min(1).max(60).optional().describe('Channel name (created if missing)'),
        instrument: z.enum(INSTRUMENTS).optional().describe('Instrument when creating the channel (default Lead)'),
        notes: z.array(noteInput).min(1).max(512),
        mode: z.enum(['append', 'replace']).optional().describe('append (default) or replace'),
      },
    },
    async (args) => {
      try {
        const ref = args.channelId || args.channelName || 'Melody';
        const created: Channel[] = [];
        const target0 = ensureChannel(store, ref, (args.instrument ?? 'Lead') as Instrument, created);

        const incoming = args.notes.map((n) => {
          const pitch = noteToMidi(n.pitch);
          const startBeat = n.startBeat ?? (n.step ?? 0) / 4;
          const durationBeats = n.durationBeats ?? (n.length ?? 4) / 4;
          return {
            pitch,
            name: midiToName(pitch),
            startBeat: Number(startBeat),
            durationBeats: Number(durationBeats),
            velocity: n.velocity ?? 100,
          };
        });

        const result = store.commit((s) => {
          for (const c of created) if (!s.channels.some((x) => x.id === c.id)) s.channels.push(c);
          const channel = s.channels.find((c) => c.id === target0.id)!;
          const merged = args.mode === 'replace' ? incoming : [...channel.notes, ...incoming];
          const byKey = new Map<string, (typeof merged)[number]>();
          for (const n of merged) byKey.set(`${n.startBeat}:${n.pitch}`, n);
          channel.notes = [...byKey.values()].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
        }, 'insert_midi_notes');

        const channel = result.channels.find((c) => c.id === target0.id)!;
        return toolResult({
          ok: true,
          message: `Added ${incoming.length} note(s) to "${channel.name}" (${channel.notes.length} total).`,
          channelId: channel.id,
          channelName: channel.name,
          notes: channel.notes,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'set_bpm_and_key',
    {
      title: 'Set BPM and key',
      description:
        'Set the project tempo and musical key. bpm 40–240. Pass key and/or scale: key "F#" + scale "minor" → "F# minor"; ' +
        'or a full scale string like "F# minor". timeSignature like "4/4" is optional.',
      inputSchema: {
        bpm: z.number().min(40).max(240).optional().describe('Tempo in BPM (40–240)'),
        key: z.string().min(1).max(30).optional().describe('Root key ("F#") or full scale ("F# minor")'),
        scale: z.string().min(1).max(30).optional().describe('Scale name ("minor", "major", "dorian", …) — combined with key'),
        timeSignature: z.string().regex(/^\d{1,2}\/\d{1,2}$/).optional().describe('e.g. "4/4", "3/4", "6/8"'),
      },
    },
    async (args) => {
      try {
        if (args.bpm === undefined && !args.key && !args.scale && !args.timeSignature) {
          return errorResult(new Error('Provide bpm and/or key (scale).'));
        }
        const scale =
          args.key && args.scale
            ? `${args.key} ${args.scale}`
            : args.key || args.scale || undefined;
        const result = store.commit((s) => {
          if (args.bpm !== undefined) s.bpm = args.bpm;
          if (scale) s.scale = scale;
          if (args.timeSignature) {
            s.timeSignature = args.timeSignature;
            const beats = Number(args.timeSignature.split('/')[0]);
            if (Number.isFinite(beats) && beats > 0) s.beatsPerBar = beats;
          }
        }, 'set_bpm_and_key');
        return toolResult({
          ok: true,
          message: `Tempo ${result.bpm} BPM · key ${result.scale} · ${result.timeSignature}.`,
          bpm: result.bpm,
          scale: result.scale,
          timeSignature: result.timeSignature,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'place_timeline_block',
    {
      title: 'Place timeline block',
      description:
        'Place channel patterns onto the BandLab-style timeline as section clips (Intro, Verse, Chorus, Drop, Bridge, Outro). ' +
        'startBar is 0-based. Provide clips[] to arrange a whole song in one call, or a single clip inline. ' +
        'Channels resolve by channelId / channelName / track and are created (with instrument) when named but missing.',
      inputSchema: {
        clips: z.array(clipInput).min(1).max(128).optional(),
        channelId: z.string().min(1).optional(),
        channelName: z.string().min(1).max(60).optional(),
        track: z.string().min(1).max(60).optional(),
        instrument: z.enum(INSTRUMENTS).optional(),
        section: z.enum(SECTIONS).optional(),
        startBar: z.number().int().min(0).max(512).optional(),
        lengthBars: z.number().min(0.25).max(512).optional(),
        replaceSection: z.boolean().optional().describe('Remove existing clips in the same sections first'),
      },
    },
    async (args) => {
      try {
        const requested: z.infer<typeof clipInput>[] = args.clips?.length
          ? args.clips
          : args.section
            ? [{
                channelId: args.channelId,
                channelName: args.channelName,
                track: args.track,
                instrument: args.instrument,
                section: args.section,
                startBar: args.startBar ?? 0,
                lengthBars: args.lengthBars ?? 4,
              }]
            : [];
        if (!requested.length) return errorResult(new Error('Provide clips[] or a single clip (channel + section + startBar).'));

        const created: Channel[] = [];
        const resolved = requested.map((clip) => {
          const ref = clip.channelId || clip.channelName || clip.track;
          if (!ref) throw new Error('Each clip needs channelId, channelName or track.');
          return {
            clip,
            channel: ensureChannel(store, ref, (clip.instrument ?? 'Keys') as Instrument, created),
          };
        });

        const placed: { id: string; channelId: string; channelName: string; section: string; startBar: number; lengthBars: number }[] = [];
        const result = store.commit((s) => {
          for (const c of created) if (!s.channels.some((x) => x.id === c.id)) s.channels.push(c);
          if (args.replaceSection) {
            const sections = new Set(requested.map((c) => c.section ?? 'Verse'));
            s.timeline = s.timeline.filter((c) => !sections.has(c.section));
          }
          for (const { clip, channel } of resolved) {
            const target = s.channels.find((c) => c.id === channel.id)!;
            const record = {
              id: `clip-${crypto.randomUUID().slice(0, 8)}`,
              channelId: target.id,
              section: clip.section ?? 'Verse',
              startBar: clip.startBar,
              lengthBars: clip.lengthBars ?? 4,
            };
            s.timeline.push(record);
            placed.push({ ...record, channelName: target.name });
          }
          s.timeline.sort((a, b) => a.startBar - b.startBar);
          if (s.transport.loop.endBar < loopBars(s)) s.transport.loop.endBar = loopBars(s);
        }, 'place_timeline_block');

        return toolResult({
          ok: true,
          message: `Placed ${placed.length} clip(s); song is now ${loopBars(result)} bars.`,
          clips: placed,
          timeline: result.timeline,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'mix_track',
    {
      title: 'Mix track',
      description:
        'Adjust a track\u2019s mixer strip: volume fader 0–100, pan −50 (L) … 50 (R), low-pass filter cutoff in Hz, ' +
        'reverb and delay wet sends 0–100%. Pass fields flat or nested under levels{} (reverb/delay alias the wet sends). ' +
        'Only the fields you pass change. Channel resolves by channelId / channelName / track.',
      inputSchema: {
        channelId: z.string().min(1).optional(),
        channelName: z.string().min(1).max(60).optional(),
        track: z.string().min(1).max(60).optional(),
        volume: z.number().min(0).max(100).optional().describe('Fader 0–100'),
        pan: z.number().min(-50).max(50).optional(),
        filterCutoff: z.number().min(40).max(18000).optional().describe('Low-pass cutoff Hz (40–18000)'),
        reverbWet: z.number().min(0).max(100).optional().describe('Reverb wet %'),
        delayWet: z.number().min(0).max(100).optional().describe('Delay wet %'),
        muted: z.boolean().optional().describe('Mute the track'),
        solo: z.boolean().optional().describe('Solo the track (silences non-solo tracks)'),
        levels: z
          .object({
            volume: z.number().min(0).max(100).optional(),
            pan: z.number().min(-50).max(50).optional(),
            filterCutoff: z.number().min(40).max(18000).optional(),
            reverbWet: z.number().min(0).max(100).optional(),
            reverb: z.number().min(0).max(100).optional(),
            delayWet: z.number().min(0).max(100).optional(),
            delay: z.number().min(0).max(100).optional(),
            muted: z.boolean().optional(),
            solo: z.boolean().optional(),
          })
          .optional()
          .describe('Nested form of the levels above'),
      },
    },
    async (args) => {
      try {
        const ref = args.channelId || args.channelName || args.track;
        if (!ref) return errorResult(new Error('Provide channelId, channelName or track.'));
        const target0 = store.findChannel(ref);
        if (!target0) return errorResult(new Error(`Unknown channel "${ref}". Create it first (e.g. create_beat_pattern / add_melody_notes) or call daw_get_state.`));
        const patch = {
          volume: args.volume ?? args.levels?.volume,
          pan: args.pan ?? args.levels?.pan,
          filterCutoff: args.filterCutoff ?? args.levels?.filterCutoff,
          reverbWet: args.reverbWet ?? args.levels?.reverbWet ?? args.levels?.reverb,
          delayWet: args.delayWet ?? args.levels?.delayWet ?? args.levels?.delay,
          muted: args.muted ?? args.levels?.muted,
          solo: args.solo ?? args.levels?.solo,
        };
        if (Object.values(patch).every((v) => v === undefined)) {
          return errorResult(new Error('Provide at least one level: volume, pan, filterCutoff, reverbWet, delayWet, muted or solo.'));
        }
        const result = store.commit((s) => {
          const channel = s.channels.find((c) => c.id === target0.id)!;
          if (patch.volume !== undefined) channel.mixer.volume = patch.volume;
          if (patch.pan !== undefined) channel.mixer.pan = patch.pan;
          if (patch.filterCutoff !== undefined) channel.mixer.filterCutoff = patch.filterCutoff;
          if (patch.reverbWet !== undefined) channel.mixer.reverbWet = patch.reverbWet;
          if (patch.delayWet !== undefined) channel.mixer.delayWet = patch.delayWet;
          if (patch.muted !== undefined) channel.mixer.muted = patch.muted;
          if (patch.solo !== undefined) channel.mixer.solo = patch.solo;
        }, 'mix_track');
        const channel = result.channels.find((c) => c.id === target0.id)!;
        return toolResult({
          ok: true,
          message: `Mixed "${channel.name}": vol ${channel.mixer.volume}, pan ${channel.mixer.pan}, cutoff ${channel.mixer.filterCutoff} Hz, reverb ${channel.mixer.reverbWet}%, delay ${channel.mixer.delayWet}%.`,
          channelId: channel.id,
          channelName: channel.name,
          mixer: channel.mixer,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'transport_control',
    {
      title: 'Transport control',
      description:
        'Control playback: play, pause or stop. Optionally loop a bar range (loopStartBar/startBar … loopEndBar/endBar, ' +
        '0-based, end exclusive; loop defaults on when a range is given). Broadcasts live to daw-web over WebSocket.',
      inputSchema: {
        action: z.enum(['play', 'stop', 'pause']),
        loop: z.boolean().optional().describe('Enable looping (default true when a range is given)'),
        loopStartBar: z.number().int().min(0).max(512).optional(),
        loopEndBar: z.number().int().min(1).max(1024).optional(),
        startBar: z.number().int().min(0).max(512).optional().describe('Alias for loopStartBar'),
        endBar: z.number().int().min(1).max(1024).optional().describe('Alias for loopEndBar'),
      },
    },
    async (args) => {
      try {
        const startBar = args.loopStartBar ?? args.startBar;
        const endBar = args.loopEndBar ?? args.endBar;
        const result = store.commit((s) => {
          s.transport.action = args.action === 'play' ? 'playing' : args.action === 'pause' ? 'paused' : 'stopped';
          if (startBar !== undefined || endBar !== undefined) {
            const from = startBar ?? s.transport.loop.startBar;
            const to = Math.max(from + 1, endBar ?? s.transport.loop.endBar);
            s.transport.loop = { enabled: args.loop ?? true, startBar: from, endBar: to };
          } else if (args.loop !== undefined) {
            s.transport.loop.enabled = args.loop;
          }
        }, 'transport_control');
        return toolResult({
          ok: true,
          message: `Transport: ${result.transport.action}${result.transport.loop.enabled ? ` (loop bars ${result.transport.loop.startBar}–${result.transport.loop.endBar})` : ''} at ${result.bpm} BPM.`,
          transport: result.transport,
          bpm: result.bpm,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'daw_get_state',
    {
      title: 'Inspect DAW state',
      description:
        'Inspect the current project: BPM, key/scale, transport, every channel with step pattern, MIDI notes and mixer ' +
        'levels, plus timeline clips. Call this before editing so you never guess ids or values.',
      inputSchema: {
        channelId: z.string().min(1).optional().describe('Optional: return only this channel (id or exact name)'),
      },
    },
    async (args) => {
      try {
        const summary = store.summary();
        if (args.channelId) {
          const channel = summary.channels.find(
            (c) => c.id === args.channelId || c.name.toLowerCase() === String(args.channelId).toLowerCase(),
          );
          if (!channel) return errorResult(new Error(`Unknown channel "${args.channelId}". Call daw_get_state to list channels.`));
          return toolResult({ ok: true, channel, bpm: summary.bpm, scale: summary.scale, transport: summary.transport });
        }
        return toolResult({ ok: true, ...summary });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

// ——— Transports ———

/** stdio transport for OpenCode / Claude Code / Codex (logs to stderr only). */
export async function startStdioServer(store: ProjectStore) {
  startWsBridge(store);
  const server = createDawMcpServer(store);
  await server.connect(new StdioServerTransport());
  console.error(`[daw-mcp] ${MCP_SERVER_NAME} v${MCP_SERVER_VERSION} ready on stdio (project: ${store.filePath})`);
  return server;
}

/** Streamable HTTP (/mcp) + legacy SSE (/sse, /messages) on port 3001. */
export function startHttpServer(store: ProjectStore, port: number = HTTP_PORT) {
  startWsBridge(store);
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ ok: true, server: MCP_SERVER_NAME, version: MCP_SERVER_VERSION, port, wsPort: WS_PORT, project: store.filePath });
  });

  const sseSessions = new Map<string, { server: McpServer; transport: SSEServerTransport }>();
  const httpSessions = new Map<string, { server: McpServer; transport: StreamableHTTPServerTransport }>();

  app.get('/sse', async (_req, res) => {
    try {
      const server = createDawMcpServer(store);
      const transport = new SSEServerTransport('/messages', res);
      sseSessions.set(transport.sessionId, { server, transport });
      res.on('close', () => {
        sseSessions.delete(transport.sessionId);
        server.close().catch(() => {});
      });
      await server.connect(transport);
    } catch (error) {
      console.error('[daw-mcp] SSE session failed:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Could not open MCP SSE session.' });
    }
  });

  app.post('/messages', async (req, res) => {
    const session = sseSessions.get(String(req.query.sessionId || ''));
    if (!session) {
      return res.status(404).json({ error: 'Unknown MCP session. Reconnect via GET /sse.' });
    }
    try {
      await session.transport.handlePostMessage(req, res, req.body);
    } catch (error) {
      console.error('[daw-mcp] SSE message failed:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to deliver MCP message.' });
    }
    return undefined;
  });

  const handleStreamable = async (req: express.Request, res: express.Response) => {
    try {
      const sessionId = req.headers['mcp-session-id'] as string | undefined;
      let session = sessionId ? httpSessions.get(sessionId) : undefined;
      if (!session && isInitializeRequest(req.body)) {
        const newSessionId = crypto.randomUUID();
        const server = createDawMcpServer(store);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => newSessionId,
          enableJsonResponse: true,
        });
        transport.onclose = () => httpSessions.delete(newSessionId);
        await server.connect(transport);
        session = { server, transport };
        httpSessions.set(newSessionId, session);
      }
      if (!session) {
        return res.status(sessionId ? 404 : 400).json({
          jsonrpc: '2.0',
          error: { code: -32000, message: sessionId ? 'Session not found; send a new initialize request.' : 'No session: send an initialize request first.' },
          id: req.body?.id ?? null,
        });
      }
      return await session.transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('[daw-mcp] Streamable HTTP failed:', error);
      if (!res.headersSent) {
        return res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal MCP error.' },
          id: req.body?.id ?? null,
        });
      }
      return undefined;
    }
  };

  app.post('/mcp', handleStreamable);
  app.get('/mcp', handleStreamable);
  app.delete('/mcp', handleStreamable);

  const httpServer = app.listen(port, () => {
    console.error(`[daw-mcp] ${MCP_SERVER_NAME} v${MCP_SERVER_VERSION} HTTP on http://0.0.0.0:${port} (POST /mcp, GET /sse)`);
    console.error(`[daw-mcp] project state: ${store.filePath}`);
  });
  return httpServer;
}
