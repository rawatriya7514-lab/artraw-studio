/**
 * Artraw DAW MCP server (TypeScript).
 *
 * One McpServer, three transports:
 *   - stdio           `node dist/index.js --stdio`     (Claude Code, OpenCode, Codex)
 *   - Streamable HTTP POST /mcp on port 3001           (IDE agents, remote clients)
 *   - SSE (legacy)    GET /sse + POST /messages
 *
 * Tools (strict Zod schemas — LLMs cannot hallucinate parameters):
 *   daw_get_state          inspect BPM, scale, channels, patterns, mixer
 *   daw_add_channel        add Drum / 808 / Pluck / Lead / Pad / Keys
 *   daw_program_drums      16/32-step manual or Euclidean rhythms (velocity 0–127)
 *   daw_compose_midi       melodies + chord progressions (note names or MIDI numbers)
 *   daw_arrange_timeline   place patterns on Intro/Verse/Drop/… sections
 *   daw_mix_channel        volume, pan, filter cutoff, reverb, delay
 *   daw_transport          play / stop / pause + loop bar range
 *
 * Every mutation commits through ProjectStore: in-memory state is the single
 * source of truth, auto-saved to project.daw.json, and broadcast live to
 * frontends over ws://localhost:8765.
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
  CHORD_QUALITIES,
  INSTRUMENTS,
  SECTIONS,
  ProjectStore,
  euclideanPattern,
  loopBars,
  midiToName,
  noteToMidi,
  type Instrument,
} from './state.js';
import { startWsBridge, WS_PORT } from './bridge.js';

export const MCP_SERVER_NAME = 'artraw-daw';
export const MCP_SERVER_VERSION = '1.0.0';
export const HTTP_PORT = Number(process.env.PORT) || 3001;

// ——— Schemas ———

const channelRef = z.string().min(1).describe('Channel id (from daw_add_channel) or exact channel name');

const noteSchema = z.object({
  note: z.union([z.string().min(1).max(6), z.number().int().min(0).max(127)])
    .describe('Note name ("C4", "F#3", "Bb2") or MIDI number 0–127'),
  startBeat: z.number().min(0).max(4096).describe('Start offset in beats from the loop top (4 beats = 1 bar in 4/4)'),
  durationBeats: z.number().min(0.05).max(64).optional().describe('Note length in beats (default 1)'),
  velocity: z.number().int().min(1).max(127).optional().describe('Velocity 1–127 (default 100)'),
});

const chordSchema = z.object({
  root: z.union([z.string().min(1).max(6), z.number().int().min(0).max(127)])
    .describe('Chord root note name ("F#2") or MIDI number'),
  quality: z.enum(['major', 'minor', 'maj7', 'min7', '7', 'dim', 'aug', 'sus2', 'sus4']).optional()
    .describe('Chord quality (default major)'),
  startBeat: z.number().min(0).max(4096),
  durationBeats: z.number().min(0.05).max(64).optional().describe('Chord length in beats (default 4)'),
  velocity: z.number().int().min(1).max(127).optional(),
});

// ——— Result helpers ———

function toolResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

const errorResult = (error: unknown) => toolResult({
  ok: false,
  error: String((error as Error)?.message || error || 'Unknown error'),
});

// ——— MCP server factory ———

export function createDawMcpServer(store: ProjectStore): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        'Artraw Studio AI-native DAW. Always call daw_get_state first. ' +
        'Build beats with daw_add_channel → daw_program_drums → daw_compose_midi → daw_arrange_timeline → daw_mix_channel, ' +
        'then daw_transport play. Channel references accept channel ids or exact channel names. ' +
        'Every change auto-saves to project.daw.json and syncs live to the frontend over WebSocket.',
    },
  );

  server.registerTool(
    'daw_get_state',
    {
      title: 'Inspect DAW state',
      description:
        'Inspect the current project: BPM, scale, transport, every channel with its step pattern, MIDI notes and mixer levels, ' +
        'plus timeline clips. Call this before editing so you never guess ids or values.',
      inputSchema: {
        channelId: channelRef.optional().describe('Optional: return only this channel'),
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

  server.registerTool(
    'daw_add_channel',
    {
      title: 'Add channel',
      description:
        'Add a new instrument channel: Drum (kick/snare/hat slots via patterns), 808 (sub bass), Pluck, Lead, Pad, or Keys. ' +
        'Returns the channel id to use with the other daw_* tools.',
      inputSchema: {
        name: z.string().min(1).max(60).optional().describe('Channel name, e.g. "Kick", "LoFi Keys" (defaults to "<instrument> N")'),
        instrument: z.enum(INSTRUMENTS).describe('Instrument type: Drum | 808 | Pluck | Lead | Pad | Keys'),
      },
    },
    async (args) => {
      try {
        const channel = store.newChannel(args.name || '', args.instrument as Instrument);
        store.commit((s) => { s.channels.push(channel); }, 'daw_add_channel');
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
    'daw_program_drums',
    {
      title: 'Program drum pattern',
      description:
        'Program a drum channel\u2019s step grid. Manual mode: steps[] of {step, velocity 0–127} (velocity 0 clears). ' +
        'Euclidean mode: {pulses, steps: 16|32, velocity} spreads hits evenly (e.g. 5 pulses over 16 = classic bounce). ' +
        'Both may be combined — Euclidean lays the base, manual steps override individual positions. ' +
        'gridLength 16 or 32 (default 16, one bar of 16ths / two bars).',
      inputSchema: {
        channelId: channelRef,
        gridLength: z.union([z.literal(16), z.literal(32)]).optional().describe('Grid length: 16 (default) or 32 steps'),
        steps: z.array(z.object({
          step: z.number().int().min(0).max(31).describe('Step index within the grid'),
          velocity: z.number().int().min(0).max(127).describe('Hit velocity 0–127 (0 = off)'),
        })).max(32).optional(),
        euclidean: z.object({
          pulses: z.number().int().min(0).max(32).describe('Number of hits to distribute'),
          steps: z.union([z.literal(16), z.literal(32)]).describe('Grid length for the Euclidean rhythm'),
          velocity: z.number().int().min(1).max(127).optional().describe('Velocity of every hit (default 100)'),
          rotation: z.number().int().min(0).max(31).optional().describe('Rotate the generated pattern right by N steps'),
        }).optional(),
        clear: z.boolean().optional().describe('Clear the pattern before programming'),
      },
    },
    async (args) => {
      try {
        const target = store.findChannel(args.channelId);
        if (!target) return errorResult(new Error(`Unknown channel "${args.channelId}".`));
        const length = args.gridLength ?? args.euclidean?.steps ?? target.pattern.length;
        const result = store.commit((s) => {
          const channel = s.channels.find((c) => c.id === target.id)!;
          let grid = args.clear || args.euclidean
            ? Array.from({ length }, () => 0)
            : [...channel.pattern.steps];
          while (grid.length < length) grid.push(0);
          grid = grid.slice(0, length);
          if (args.euclidean) {
            const generated = euclideanPattern(args.euclidean.pulses, args.euclidean.steps, args.euclidean.velocity ?? 100);
            const rotation = ((args.euclidean.rotation ?? 0) % args.euclidean.steps + args.euclidean.steps) % args.euclidean.steps;
            for (let i = 0; i < args.euclidean.steps && i < length; i += 1) {
              grid[(i + rotation) % length] = generated[i];
            }
          }
          for (const manual of args.steps || []) {
            if (manual.step < length) grid[manual.step] = manual.velocity;
          }
          channel.pattern = { length: length as 16 | 32, steps: grid };
        }, 'daw_program_drums');
        const channel = result.channels.find((c) => c.id === target.id)!;
        const hits = channel.pattern.steps.map((v, i) => (v > 0 ? { step: i, velocity: v } : null)).filter(Boolean);
        return toolResult({
          ok: true,
          message: `Programmed ${hits.length} hit(s) on "${channel.name}" (${channel.pattern.length}-step grid).`,
          channelId: channel.id,
          gridLength: channel.pattern.length,
          hits,
          steps: channel.pattern.steps,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'daw_compose_midi',
    {
      title: 'Compose MIDI melody / chords',
      description:
        'Write melody notes and/or chord progressions to a channel\u2019s piano roll. Note names like "C4"/"F#3" or MIDI numbers. ' +
        'chords[] expands roots into full voicings via quality intervals (major/minor/maj7/min7/7/dim/aug/sus2/sus4). ' +
        'mode "replace" (default) rewrites the channel\u2019s notes; "append" merges without duplicates.',
      inputSchema: {
        channelId: channelRef,
        notes: z.array(noteSchema).max(256).optional(),
        chords: z.array(chordSchema).max(64).optional(),
        mode: z.enum(['replace', 'append']).optional().describe('replace (default) or append'),
      },
    },
    async (args) => {
      try {
        const target = store.findChannel(args.channelId);
        if (!target) return errorResult(new Error(`Unknown channel "${args.channelId}".`));
        if (!args.notes?.length && !args.chords?.length) {
          return errorResult(new Error('Provide at least one note or chord.'));
        }
        const incoming: { pitch: number; name: string; startBeat: number; durationBeats: number; velocity: number }[] = [];
        for (const note of args.notes || []) {
          const pitch = noteToMidi(note.note);
          incoming.push({
            pitch,
            name: midiToName(pitch),
            startBeat: Number(note.startBeat),
            durationBeats: note.durationBeats ?? 1,
            velocity: note.velocity ?? 100,
          });
        }
        for (const chord of args.chords || []) {
          const root = noteToMidi(chord.root);
          const intervals = CHORD_QUALITIES[chord.quality ?? 'major'] || CHORD_QUALITIES.major;
          for (const interval of intervals) {
            const pitch = root + interval;
            if (pitch < 0 || pitch > 127) continue;
            incoming.push({
              pitch,
              name: midiToName(pitch),
              startBeat: Number(chord.startBeat),
              durationBeats: chord.durationBeats ?? 4,
              velocity: chord.velocity ?? 90,
            });
          }
        }
        const result = store.commit((s) => {
          const channel = s.channels.find((c) => c.id === target.id)!;
          const merged = args.mode === 'append' ? [...channel.notes, ...incoming] : incoming;
          const byKey = new Map<string, (typeof merged)[number]>();
          for (const n of merged) byKey.set(`${n.startBeat}:${n.pitch}`, n);
          channel.notes = [...byKey.values()].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
        }, 'daw_compose_midi');
        const channel = result.channels.find((c) => c.id === target.id)!;
        return toolResult({
          ok: true,
          message: `Wrote ${incoming.length} note(s) to "${channel.name}" (${channel.notes.length} total).`,
          channelId: channel.id,
          notes: channel.notes,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'daw_arrange_timeline',
    {
      title: 'Arrange timeline clips',
      description:
        'Place channel patterns onto the BandLab-style timeline as section clips (Intro, Verse, Chorus, Drop, Bridge, Outro). ' +
        'startBar is 0-based. Provide one clip object or a clips[] array to arrange a whole song in one call.',
      inputSchema: {
        clips: z.array(z.object({
          channelId: channelRef,
          section: z.enum(SECTIONS),
          startBar: z.number().int().min(0).max(512),
          lengthBars: z.number().min(0.25).max(512).optional().describe('Clip length in bars (default 4)'),
        })).min(1).max(128).optional(),
        channelId: channelRef.optional(),
        section: z.enum(SECTIONS).optional(),
        startBar: z.number().int().min(0).max(512).optional(),
        lengthBars: z.number().min(0.25).max(512).optional(),
        replaceSection: z.boolean().optional().describe('Remove existing clips in the same sections before placing'),
      },
    },
    async (args) => {
      try {
        const requested = args.clips?.length
          ? args.clips
          : (args.channelId && args.section
              ? [{ channelId: args.channelId, section: args.section, startBar: args.startBar ?? 0, lengthBars: args.lengthBars ?? 4 }]
              : []);
        if (!requested.length) return errorResult(new Error('Provide clips[] or channelId + section.'));
        for (const clip of requested) {
          if (!store.findChannel(clip.channelId)) return errorResult(new Error(`Unknown channel "${clip.channelId}".`));
        }
        const placed: { id: string; channelId: string; channelName: string; section: string; startBar: number; lengthBars: number }[] = [];
        const result = store.commit((s) => {
          if (args.replaceSection) {
            const sections = new Set(requested.map((c) => c.section));
            s.timeline = s.timeline.filter((c) => !sections.has(c.section));
          }
          for (const clip of requested) {
            const channel = s.channels.find((c) => c.id === clip.channelId || c.name.toLowerCase() === clip.channelId.toLowerCase())!;
            const record = {
              id: `clip-${crypto.randomUUID().slice(0, 8)}`,
              channelId: channel.id,
              section: clip.section,
              startBar: clip.startBar,
              lengthBars: clip.lengthBars ?? 4,
            };
            s.timeline.push(record);
            placed.push({ ...record, channelName: channel.name });
          }
          s.timeline.sort((a, b) => a.startBar - b.startBar);
          if (s.transport.loop.endBar < loopBars(s)) s.transport.loop.endBar = loopBars(s);
        }, 'daw_arrange_timeline');
        return toolResult({
          ok: true,
          message: `Placed ${placed.length} clip(s); song is now ${loopBars(result)} bars.`,
          clips: placed,
          sections: [...new Set(placed.map((c) => c.section))],
          timeline: result.timeline,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'daw_mix_channel',
    {
      title: 'Mix channel',
      description:
        'Adjust a channel\u2019s mixer strip: volume fader 0–100, pan −50 (L) … 50 (R), low-pass filter cutoff in Hz, ' +
        'reverb wet % and delay wet % sends. Only the fields you pass change.',
      inputSchema: {
        channelId: channelRef,
        volume: z.number().min(0).max(100).optional().describe('Fader 0–100'),
        pan: z.number().min(-50).max(50).optional(),
        filterCutoff: z.number().min(40).max(18000).optional().describe('Low-pass cutoff in Hz (40–18000)'),
        reverbWet: z.number().min(0).max(100).optional().describe('Reverb send wet %'),
        delayWet: z.number().min(0).max(100).optional().describe('Delay send wet %'),
      },
    },
    async (args) => {
      try {
        const target = store.findChannel(args.channelId);
        if (!target) return errorResult(new Error(`Unknown channel "${args.channelId}".`));
        const result = store.commit((s) => {
          const channel = s.channels.find((c) => c.id === target.id)!;
          if (args.volume !== undefined) channel.mixer.volume = args.volume;
          if (args.pan !== undefined) channel.mixer.pan = args.pan;
          if (args.filterCutoff !== undefined) channel.mixer.filterCutoff = args.filterCutoff;
          if (args.reverbWet !== undefined) channel.mixer.reverbWet = args.reverbWet;
          if (args.delayWet !== undefined) channel.mixer.delayWet = args.delayWet;
        }, 'daw_mix_channel');
        const channel = result.channels.find((c) => c.id === target.id)!;
        return toolResult({
          ok: true,
          message: `Mixed "${channel.name}": vol ${channel.mixer.volume}, pan ${channel.mixer.pan}, cutoff ${channel.mixer.filterCutoff} Hz, reverb ${channel.mixer.reverbWet}%, delay ${channel.mixer.delayWet}%.`,
          channelId: channel.id,
          mixer: channel.mixer,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'daw_transport',
    {
      title: 'Control transport',
      description:
        'Play, stop or pause playback, optionally looping a bar range (startBar/endBar are 0-based, endBar exclusive). ' +
        'Broadcast live to connected frontends over WebSocket.',
      inputSchema: {
        action: z.enum(['play', 'stop', 'pause']),
        loopStartBar: z.number().int().min(0).max(512).optional(),
        loopEndBar: z.number().int().min(1).max(1024).optional(),
        loop: z.boolean().optional().describe('Enable loop (default true when a range is given)'),
      },
    },
    async (args) => {
      try {
        const result = store.commit((s) => {
          s.transport.action = args.action === 'play' ? 'playing' : args.action === 'pause' ? 'paused' : 'stopped';
          if (args.loopStartBar !== undefined || args.loopEndBar !== undefined) {
            const startBar = args.loopStartBar ?? s.transport.loop.startBar;
            const endBar = Math.max(startBar + 1, args.loopEndBar ?? s.transport.loop.endBar);
            s.transport.loop = { enabled: args.loop ?? true, startBar, endBar };
          } else if (args.loop !== undefined) {
            s.transport.loop.enabled = args.loop;
          }
        }, 'daw_transport');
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

  return server;
}

// ——— Transports ———

/** stdio transport for Claude Code / OpenCode / Codex (logs to stderr only). */
export async function startStdioServer(store: ProjectStore) {
  await startWsBridge(store);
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
