/**
 * Artraw Studio MCP server — exposes the Autonomous AI Music Producer Agent
 * and the DAW controls to external AI agents (OpenCode, Claude, custom MCP
 * clients) over the official Model Context Protocol SDK.
 *
 * Transports (same McpServer, same tools/resources):
 *   - stdio          `node server/mcp/server.js`          (local Termux CLI)
 *   - SSE (legacy)   GET  /mcp/sse  +  POST /mcp/messages (remote/mobile)
 *   - Streamable HTTP POST /mcp                            (modern clients)
 *
 * Tools (all operate on a *saved* project and persist the result):
 *   import_audio_to_track(project_id, file_path_or_url, track_name, track_type)
 *   adjust_track_mix(project_id, track_id, volume_db, pan, mute, solo)
 *   apply_fx_preset(project_id, track_id, eq_settings, compressor_settings, reverb_mix, delay_mix [, preset, …])
 *   align_and_sync(project_id, vocal_track_id, beat_track_id, target_bpm)
 *   render_final_track(project_id, format)
 *   run_producer_prompt(project_id, prompt)   — the full producer agent loop
 *
 * Resources:
 *   daw://projects                all saved projects (SQLite or file store)
 *   daw://project/{id}/state      live state: BPM, tracks, clips, active FX
 *
 * Every mutating tool runs through the same validated producer executor the
 * REST agent uses (`executeProducerPlan` / `runProducerAgent`), so MCP edits
 * are clamped, normalised and — in sqlite mode — recorded in AgentHistory
 * with a before-snapshot (undoable via the REST undo endpoint).
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { z } from 'zod';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { executeProducerPlan, runProducerAgent } from '../lib/producer/agent.js';
import {
  formatDbProjectId,
  getProjectRecord,
  listProjectRecords,
  parseDbProjectId,
  projectMeta,
  recordAgentHistory,
  saveProjectRecord,
} from '../lib/dbProjects.js';
import { dbRowToProject } from '../lib/snapshot.js';
import { ensureDirs, probeAudio, readJson } from '../lib/files.js';
import { getProject, listProjects, saveProject } from '../lib/projects.js';
import { badRequest } from '../lib/errors.js';
import { broadcastProjectUpdate } from '../websocket/bridge.js';

export const MCP_SERVER_NAME = 'artraw-studio';
export const MCP_SERVER_VERSION = '1.0.0';
export const MCP_SSE_PATH = '/mcp/sse';
export const MCP_MESSAGES_PATH = '/mcp/messages';
export const MCP_HTTP_PATH = '/mcp';

const projectIdSchema = z
  .string()
  .min(1)
  .describe('Saved project id (e.g. "prj-3" in sqlite mode, or the file-store project id). See daw://projects.');
const trackIdSchema = z
  .string()
  .min(1)
  .describe('Track id — or the exact track name (names are resolved by the executor).');

const eqSettingsSchema = z
  .object({
    on: z.boolean().optional(),
    low: z.number().min(-12).max(12).optional().describe('Low shelf dB (~200 Hz)'),
    mid: z.number().min(-12).max(12).optional().describe('Mid bell dB; mud cut = −2…−3 (300–500 Hz), presence = +2…+3 (2–5 kHz)'),
    high: z.number().min(-12).max(12).optional().describe('High shelf dB; air = +2…+4'),
    mudDb: z.number().optional().describe('Hint: dB in the 300–500 Hz mud region'),
    presenceDb: z.number().optional().describe('Hint: dB of 2–5 kHz presence'),
    airDb: z.number().optional().describe('Hint: dB of top-end air'),
    lowCutHz: z.number().optional().describe('Hint: high-pass intent in Hz'),
  })
  .describe('EQ settings in dB per band (explicit bands win over hints)');

const compressorSettingsSchema = z
  .object({
    on: z.boolean().optional(),
    threshold: z.number().min(-60).max(0).optional().describe('Threshold dBFS (vocals −20…−24)'),
    ratio: z.number().min(1).max(20).optional().describe('Ratio (vocals 3–4:1)'),
  })
  .describe('Compressor settings');

// ——— Project storage (sqlite records or legacy JSON files) ———

async function loadStoredProject(config, projectId) {
  if (config.storageDriver === 'sqlite') {
    const dbId = parseDbProjectId(projectId);
    const row = await getProjectRecord(config, dbId);
    return { id: formatDbProjectId(row.id), project: dbRowToProject(row) };
  }
  const doc = await getProject(config, projectId);
  return { id: doc.id, project: doc.project };
}

async function saveStoredProject(config, id, project, { prompt, actions = [], beforeProject = null } = {}) {
  let historyId = null;
  if (config.storageDriver === 'sqlite') {
    await saveProjectRecord(config, id, { project });
    if (actions.length && beforeProject) {
      try {
        historyId = (await recordAgentHistory(config, id, {
          prompt, actions, beforeProject, afterProject: project,
        })).id;
      } catch {
        historyId = null; // history is best-effort; the edit already saved
      }
    }
  } else {
    await saveProject(config, id, { project });
  }
  // Live browser sync (no-op when the WS bridge has no clients).
  try { broadcastProjectUpdate(id, project, 'mcp'); } catch { /* bridge down */ }
  return historyId;
}

async function listStoredProjects(config) {
  if (config.storageDriver === 'sqlite') {
    return (await listProjectRecords(config)).map(projectMeta);
  }
  return listProjects(config);
}

/** Compact, FX-complete view of a project for resource/tool responses. */
function projectStateView(id, project) {
  return {
    id,
    bpm: project?.transport?.bpm ?? null,
    timeSignature: project?.transport?.timeSignature ?? null,
    master: project?.transport?.master ?? null,
    loop: Boolean(project?.transport?.loop),
    loopStart: project?.transport?.loopStart ?? 0,
    loopEnd: project?.transport?.loopEnd ?? 0,
    selectedTrackId: project?.selectedTrackId ?? null,
    selectedClipId: project?.selectedClipId ?? null,
    trackCount: (project?.tracks || []).length,
    clipCount: (project?.clips || []).length,
    tracks: (project?.tracks || []).map((track) => ({
      id: track.id,
      name: track.name,
      type: track.type,
      volume: track.volume,
      pan: track.pan,
      muted: Boolean(track.muted),
      solo: Boolean(track.solo),
      armed: Boolean(track.armed),
      color: track.color,
      fx: track.fx || {},
    })),
    clips: (project?.clips || []).map((clip) => ({
      id: clip.id,
      trackId: clip.trackId,
      name: clip.name,
      start: clip.start,
      length: clip.length,
      offset: clip.offset,
      kind: clip.kind,
      sourceBpm: clip.sourceBpm ?? null,
      fileUrl: clip.fileUrl ?? null,
      hasPeaks: Array.isArray(clip.peaks) && clip.peaks.length > 0,
    })),
    ...(project?.sidechain ? { sidechain: project.sidechain } : {}),
    ...(project?.renderRequest ? { renderRequest: project.renderRequest } : {}),
  };
}

// ——— Audio source resolution for import_audio_to_track ———

/**
 * Resolves `file_path_or_url` into an upload-style record the producer
 * executor understands. Accepted forms, in order:
 *   1. an upload id from POST /api/audio/upload (metadata + analysis/peaks)
 *   2. an http(s) URL (recorded as the clip fileUrl)
 *   3. a /media/<stored-name> URL served by this API
 *   4. a local audio file path (absolute, or relative to the server cwd /
 *      data dir) — probed with ffprobe for duration
 */
async function resolveAudioSource(config, ref) {
  const value = String(ref || '').trim();
  if (!value) throw badRequest('`file_path_or_url` is required.');

  // 1) Upload id
  if (/^[a-z0-9-]{6,80}$/.test(value)) {
    try {
      const record = await readJson(path.join(config.audioMetaDir, `${value}.json`));
      return { file_id: value, record: { ...record, file_id: value } };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // fall through: it may be a bare filename
    }
  }

  // 2) Remote URL
  if (/^https?:\/\//i.test(value)) {
    const syntheticId = `url-${crypto.createHash('sha256').update(value).digest('hex').slice(0, 16)}`;
    let name = 'remote-audio';
    try { name = path.basename(new URL(value).pathname) || name; } catch { /* keep default */ }
    return {
      file_id: syntheticId,
      record: {
        file_id: syntheticId, kind: 'audio', originalName: name,
        path: value, url: value, metadata: null, analysis: null,
      },
    };
  }

  // 3) /media/<storedName>
  const mediaMatch = /^\/media\/([^/?#]+)/.exec(value);
  const candidates = [];
  if (mediaMatch) {
    const storedName = decodeURIComponent(mediaMatch[1]);
    candidates.push(path.join(config.uploadsDir, storedName));
    if (/^[a-z0-9-]{6,80}$/.test(storedName)) {
      candidates.push(path.join(config.audioMetaDir, `${storedName}.json`));
    }
  }

  // 4) Local path (absolute, cwd-relative, or data-dir-relative)
  const isPathLike = /[\\/]/.test(value) || /\.(wav|mp3|ogg|oga)$/i.test(value);
  if (isPathLike) {
    const resolved = path.isAbsolute(value) ? path.resolve(value) : path.resolve(value);
    candidates.push(resolved);
    candidates.push(path.resolve(config.dataDir, value));
    candidates.push(path.resolve(config.uploadsDir, path.basename(value)));
  }

  for (const candidate of candidates) {
    try {
      if (candidate.endsWith('.json')) {
        const record = await readJson(candidate);
        const id = String(record.id || path.basename(candidate, '.json'));
        return { file_id: id, record: { ...record, file_id: id } };
      }
      await fs.access(candidate);
      const metadata = await probeAudio(candidate, config).catch(() => null);
      const syntheticId = `file-${crypto.createHash('sha256').update(candidate).digest('hex').slice(0, 16)}`;
      const storedName = path.basename(candidate);
      return {
        file_id: syntheticId,
        record: {
          file_id: syntheticId, kind: 'audio', originalName: storedName,
          path: `/media/${encodeURIComponent(storedName)}`, url: null,
          storedName, metadata, analysis: null,
        },
      };
    } catch {
      // try next candidate
    }
  }

  throw badRequest(
    `Unknown audio source "${value}". Use an upload id from POST /api/audio/upload, an http(s) URL, a /media/… URL, or a local audio file path.`,
  );
}

// ——— Tool execution core ———

function toolResult(payload) {
  const ok = payload.ok !== false;
  return {
    isError: !ok,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

const errorResult = (error) => toolResult({
  ok: false,
  error: String(error?.message || error || 'Unknown error'),
  ...(error?.status ? { status: error.status } : {}),
});

async function runSingleProducerTool(config, { project_id, tool, args, promptLabel }) {
  try {
    const { id, project } = await loadStoredProject(config, project_id);
    const context = { files: [], audioFiles: {} };
    const resolvedArgs = { ...args };

    if (tool === 'import_audio_to_track') {
      const { file_id, record } = await resolveAudioSource(config, args.file_path_or_url);
      context.files = [record];
      context.audioFiles = { [file_id]: record };
      resolvedArgs.file_id = file_id;
      delete resolvedArgs.file_path_or_url;
    }

    const executed = executeProducerPlan([{ tool, args: resolvedArgs }], project, context);
    let historyId = null;
    let saved = false;
    if (executed.actions.length > 0) {
      historyId = await saveStoredProject(config, id, executed.project, {
        prompt: promptLabel || `MCP ${tool}`,
        actions: executed.actions,
        beforeProject: project,
      });
      saved = true;
    }
    const ok = executed.actions.length > 0;
    return toolResult({
      ok,
      project_id: id,
      tool,
      saved,
      ...(historyId ? { historyId } : {}),
      actions: executed.actions,
      steps: executed.steps.map((step) => ({
        tool: step.tool, status: step.status, summary: step.summary, actions: step.actions,
      })),
      summary: executed.steps.map((step) => step.summary).join('\n'),
      warnings: executed.warnings,
      ...(executed.project.renderRequest ? { renderRequest: executed.project.renderRequest } : {}),
      project: projectStateView(id, executed.project),
    });
  } catch (error) {
    return errorResult(error);
  }
}

async function runProducerPrompt(config, { project_id, prompt, file_path_or_url }) {
  try {
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) throw badRequest('`prompt` is required.');
    const { id, project } = await loadStoredProject(config, project_id);

    const context = { files: [], audioFiles: {} };
    if (file_path_or_url) {
      const { record } = await resolveAudioSource(config, file_path_or_url);
      context.files = [record];
    }

    const result = await runProducerAgent({ prompt: cleanPrompt, project, config, context });
    let historyId = null;
    let saved = false;
    if (result.actions.length > 0) {
      historyId = await saveStoredProject(config, id, result.project, {
        prompt: cleanPrompt,
        actions: result.actions,
        beforeProject: project,
      });
      saved = true;
    }
    return toolResult({
      ok: result.actions.length > 0,
      project_id: id,
      tool: 'run_producer_prompt',
      prompt: cleanPrompt,
      saved,
      ...(historyId ? { historyId } : {}),
      summary: result.summary,
      summaryLines: result.summaryLines,
      toolCalls: result.toolCalls,
      steps: result.steps.map((step) => ({
        tool: step.tool, status: step.status, summary: step.summary, actions: step.actions,
      })),
      actions: result.actions,
      warnings: result.warnings,
      source: result.source,
      provider: result.provider,
      model: result.model,
      degraded: result.degraded,
      ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
      ...(result.renderRequest ? { renderRequest: result.renderRequest } : {}),
      undo: {
        available: result.actions.length > 0,
        ...(historyId ? { historyId } : {}),
        ...(historyId ? { endpoint: `/api/db/projects/${id}/agent-history/${historyId}/undo` } : {}),
      },
      project: projectStateView(id, result.project),
    });
  } catch (error) {
    return errorResult(error);
  }
}

// ——— DAW-direct tool helpers (step sequencer / piano roll / transport) ———

const SEQ_CHANNEL_IDS = ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'bass', 'keys', 'pluck'];

const findTrackByRef = (project, ref) =>
  (project?.tracks || []).find((t) => t.id === ref)
  || (project?.tracks || []).find((t) => String(t.name || '').toLowerCase() === String(ref || '').toLowerCase())
  || null;

async function runDirectProjectTool(config, { project_id, tool, mutate, promptLabel }) {
  try {
    const { id, project } = await loadStoredProject(config, project_id);
    const before = structuredClone(project);
    const result = mutate(project) || {};
    const actions = result.actions || [];
    let historyId = null;
    let saved = false;
    if (actions.length > 0) {
      historyId = await saveStoredProject(config, id, project, {
        prompt: promptLabel || `MCP ${tool}`,
        actions,
        beforeProject: before,
      });
      saved = true;
    }
    return toolResult({
      ok: actions.length > 0,
      project_id: id,
      tool,
      saved,
      ...(historyId ? { historyId } : {}),
      ...(result.summary ? { summary: result.summary } : {}),
      ...(result.extra || {}),
      actions,
      project: projectStateView(id, project),
    });
  } catch (error) {
    return errorResult(error);
  }
}

// ——— MCP server factory ———

export function createMcpServer(config) {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    {
      capabilities: { resources: {}, tools: {} },
      instructions:
        'Artraw Studio DAW control. Read daw://projects to find a project_id, ' +
        'then daw://project/{id}/state for live tracks/BPM/FX before editing. ' +
        'All mutating tools persist to the saved project; track_id also accepts exact track names. ' +
        'For natural-language production requests use run_producer_prompt.',
    },
  );

  const text = (payload) => ({
    contents: [{ uri: payload.uri, mimeType: 'application/json', text: payload.text }],
  });

  server.registerResource(
    'projects',
    'daw://projects',
    {
      title: 'Saved DAW projects',
      description: 'Lists every saved project (SQLite store, or the file store when STORAGE_DRIVER=files).',
      mimeType: 'application/json',
    },
    async (uri) => {
      const projects = await listStoredProjects(config);
      return text({
        uri: uri.href,
        text: JSON.stringify({ storage: config.storageDriver, count: projects.length, projects }, null, 2),
      });
    },
  );

  server.registerResource(
    'project-state',
    new ResourceTemplate('daw://project/{id}/state', { list: undefined }),
    {
      title: 'Project state',
      description: 'Live JSON state of one saved project: BPM, transport, tracks, clips and active FX.',
      mimeType: 'application/json',
    },
    async (uri, { id }) => {
      const loaded = await loadStoredProject(config, String(id));
      return text({
        uri: uri.href,
        text: JSON.stringify(projectStateView(loaded.id, loaded.project), null, 2),
      });
    },
  );

  server.registerTool(
    'import_audio_to_track',
    {
      title: 'Import audio to track',
      description:
        'Import an audio file onto a new (or name-matched) track of a saved project and persist it. ' +
        'file_path_or_url accepts: an upload id from POST /api/audio/upload, an http(s) URL, a /media/… URL, ' +
        'or a local audio file path. track_type: vocal | beat | instrumental | audio | midi.',
      inputSchema: {
        project_id: projectIdSchema,
        file_path_or_url: z.string().min(1).describe('Upload id, http(s) URL, /media/… URL, or local audio path'),
        track_name: z.string().max(120).optional().describe('Track to create or reuse (matched case-insensitively)'),
        track_type: z.enum(['vocal', 'instrumental', 'beat', 'audio', 'midi']).optional(),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'import_audio_to_track',
      args: {
        file_path_or_url: args.file_path_or_url,
        track_name: args.track_name,
        track_type: args.track_type,
      },
      promptLabel: `MCP import_audio_to_track: ${args.file_path_or_url}`,
    }),
  );

  server.registerTool(
    'adjust_track_mix',
    {
      title: 'Adjust track mix',
      description:
        'Adjust a track\u2019s mix in a saved project: volume_db is a relative dB change (−24…+12, engine gain law (fader/76)^2), ' +
        'or volume is the absolute 0–100 fader; pan −50…50; mute/solo booleans.',
      inputSchema: {
        project_id: projectIdSchema,
        track_id: trackIdSchema,
        volume_db: z.number().min(-24).max(12).optional().describe('Relative level change in dB'),
        volume: z.number().min(0).max(100).optional().describe('Absolute fader 0–100 (alternative to volume_db)'),
        pan: z.number().min(-50).max(50).optional(),
        mute: z.boolean().optional(),
        solo: z.boolean().optional(),
        armed: z.boolean().optional(),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'adjust_track_mix',
      args: {
        track_id: args.track_id, volume_db: args.volume_db, volume: args.volume,
        pan: args.pan, mute: args.mute, solo: args.solo, armed: args.armed,
      },
    }),
  );

  server.registerTool(
    'apply_fx_preset',
    {
      title: 'Apply FX preset',
      description:
        'Apply an EQ/compressor/reverb/delay preset to a track. Name a preset (clean_vocal, crisp_vocals, ' +
        'remove_muddiness, radio_vocal, warm, bright, punch_drums, hall_reverb, room_reverb, plate_reverb, ' +
        'slap_delay, lofi, sidechain_kick) and/or give explicit eq_settings (dB), compressor_settings ' +
        '{threshold, ratio}, reverb_mix (% wet), delay_mix (% wet).',
      inputSchema: {
        project_id: projectIdSchema,
        track_id: trackIdSchema,
        preset: z.string().max(200).optional().describe('Preset name (space-separated names compose)'),
        eq_settings: eqSettingsSchema.optional(),
        compressor_settings: compressorSettingsSchema.optional(),
        reverb_mix: z.number().min(0).max(100).optional().describe('Reverb wet % (slight hall ≈20)'),
        reverb_decay: z.number().min(0.2).max(10).optional(),
        delay_mix: z.number().min(0).max(100).optional(),
        delay_time_ms: z.number().min(20).max(1000).optional(),
        delay_feedback: z.number().min(0).max(90).optional(),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'apply_fx_preset',
      args: {
        track_id: args.track_id, preset: args.preset,
        eq_settings: args.eq_settings, compressor_settings: args.compressor_settings,
        reverb_mix: args.reverb_mix, reverb_decay: args.reverb_decay,
        delay_mix: args.delay_mix, delay_time_ms: args.delay_time_ms,
        delay_feedback: args.delay_feedback,
      },
    }),
  );

  server.registerTool(
    'align_and_sync',
    {
      title: 'Align and sync to beat',
      description:
        'Sync a vocal/lead track to the beat track: sets project tempo (target_bpm, or the beat\u2019s analysed BPM), ' +
        'snaps the vocal clip(s) to the beat track\u2019s start, and tempo-locks clip source BPM.',
      inputSchema: {
        project_id: projectIdSchema,
        vocal_track_id: trackIdSchema,
        beat_track_id: trackIdSchema.optional().describe('Beat/instrumental track to sync against'),
        target_bpm: z.number().min(40).max(300).optional(),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'align_and_sync',
      args: {
        vocal_track_id: args.vocal_track_id,
        beat_track_id: args.beat_track_id,
        target_bpm: args.target_bpm,
      },
    }),
  );

  server.registerTool(
    'render_final_track',
    {
      title: 'Render final track',
      description:
        'Request a render/bounce of the saved project. Sets project.renderRequest; the web Audio Engine ' +
        'bounces WAV via window.artraw.exportMix (other formats deliver a WAV master).',
      inputSchema: {
        project_id: projectIdSchema,
        format: z.enum(['wav', 'mp3', 'ogg', 'flac']).default('wav'),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'render_final_track',
      args: { format: args.format || 'wav' },
    }),
  );

  server.registerTool(
    'run_producer_prompt',
    {
      title: 'Run producer prompt',
      description:
        'Hand a natural-language production instruction (e.g. "Mix my vocals cleanly over this beat with a ' +
        'slight hall reverb and export") to the built-in Autonomous AI Music Producer Agent. It inspects the ' +
        'saved project, plans ordered tool calls, executes them, persists the result, and returns a ' +
        'numbers-first summary with undo info.',
      inputSchema: {
        project_id: projectIdSchema,
        prompt: z.string().min(1).max(2000),
        file_path_or_url: z.string().optional()
          .describe('Optional audio to import as part of the prompt (same forms as import_audio_to_track)'),
      },
    },
    async (args) => runProducerPrompt(config, args),
  );

  // ——— Spec tools: project settings / channels / sequencer / timeline / transport ———

  server.registerTool(
    'set_project_settings',
    {
      title: 'Set project settings',
      description:
        'Set project tempo, meter and key/scale. bpm 40–300; timeSignature like "4/4" or "3/4"; ' +
        'keyScale like "C major", "A minor", "G# minor" (stored on the project for the piano roll).',
      inputSchema: {
        project_id: projectIdSchema,
        bpm: z.number().min(40).max(300).optional(),
        timeSignature: z.string().min(3).max(7).optional().describe('e.g. "4/4", "3/4", "6/8"'),
        keyScale: z.string().max(40).optional().describe('e.g. "C major", "A minor"'),
      },
    },
    async (args) => runDirectProjectTool(config, {
      project_id: args.project_id,
      tool: 'set_project_settings',
      promptLabel: `MCP set_project_settings bpm=${args.bpm} sig=${args.timeSignature} key=${args.keyScale}`,
      mutate: (project) => {
        const actions = [];
        project.transport = project.transport || {};
        if (args.bpm !== undefined) {
          project.transport.bpm = Math.round(Number(args.bpm) * 10) / 10;
          actions.push({ type: 'set_bpm', bpm: project.transport.bpm });
        }
        if (args.timeSignature !== undefined && /^\d{1,2}\/\d{1,2}$/.test(args.timeSignature)) {
          project.transport.timeSignature = args.timeSignature;
          actions.push({ type: 'set_time_signature', timeSignature: args.timeSignature });
        }
        if (args.keyScale !== undefined) {
          project.keyScale = String(args.keyScale).slice(0, 40);
          actions.push({ type: 'set_key_scale', keyScale: project.keyScale });
        }
        return {
          actions,
          summary: actions.map((a) => a.type === 'set_bpm' ? `BPM ${a.bpm}` : a.type === 'set_time_signature' ? `Meter ${a.timeSignature}` : `Key ${a.keyScale}`).join('; '),
        };
      },
    }),
  );

  server.registerTool(
    'create_track_or_channel',
    {
      title: 'Create track or channel',
      description:
        'Create a new track/channel in a saved project. instrumentType maps: synth|sampler → audio track, ' +
        'drum → midi (drum) track, bass → audio track. Returns the new track id/name.',
      inputSchema: {
        project_id: projectIdSchema,
        name: z.string().min(1).max(80),
        instrumentType: z.enum(['synth', 'drum', 'bass', 'sampler']),
      },
    },
    async (args) => runSingleProducerTool(config, {
      project_id: args.project_id,
      tool: 'add_track',
      args: {
        type: args.instrumentType === 'drum' ? 'midi' : 'audio',
        label: args.name,
        instrumentType: args.instrumentType,
      },
      promptLabel: `MCP create_track_or_channel: ${args.name} (${args.instrumentType})`,
    }),
  );

  server.registerTool(
    'write_step_pattern',
    {
      title: 'Write step pattern',
      description:
        'Write a 16-step pattern for a Channel Rack channel (kick|snare|clap|hat|ohat|crash|bass|keys|pluck). ' +
        'steps: array of 16 values (0/1 or true/false) or {step, on} entries; velocities: optional array of 16 velocity values 1–127.',
      inputSchema: {
        project_id: projectIdSchema,
        channelId: z.enum(SEQ_CHANNEL_IDS),
        steps: z.array(z.union([z.number(), z.boolean(), z.object({ step: z.number(), on: z.boolean().optional(), velocity: z.number().optional() })])).min(1).max(64),
        velocities: z.array(z.number().min(1).max(127)).max(64).optional(),
      },
    },
    async (args) => runDirectProjectTool(config, {
      project_id: args.project_id,
      tool: 'write_step_pattern',
      promptLabel: `MCP write_step_pattern: ${args.channelId}`,
      mutate: (project) => {
        project.seqPattern = project.seqPattern && typeof project.seqPattern === 'object' ? project.seqPattern : {};
        const row = Array.isArray(project.seqPattern[args.channelId]) ? [...project.seqPattern[args.channelId]] : Array(16).fill(0);
        while (row.length < 16) row.push(0);
        const isEntry = (v) => v && typeof v === 'object';
        if (args.steps.every(isEntry)) {
          for (const entry of args.steps) {
            const idx = Math.round(Number(entry.step));
            if (idx >= 0 && idx < 16) row[idx] = entry.on === false ? 0 : 1;
          }
        } else {
          args.steps.slice(0, 16).forEach((v, i) => { row[i] = v === true || v === 1 ? 1 : 0; });
        }
        project.seqPattern[args.channelId] = row.slice(0, 16);
        let velocityRow = null;
        if (Array.isArray(args.velocities) && args.velocities.length) {
          velocityRow = Array(16).fill(100);
          args.velocities.slice(0, 16).forEach((v, i) => { velocityRow[i] = Math.round(Number(v)); });
          project.seqVelocities = { ...(project.seqVelocities || {}), [args.channelId]: velocityRow };
        }
        const hits = project.seqPattern[args.channelId].filter(Boolean).length;
        return {
          actions: [{ type: 'write_step_pattern', channelId: args.channelId, hits }],
          summary: `${args.channelId}: ${hits}/16 steps on${velocityRow ? ' (velocities set)' : ''}.`,
          extra: { channelId: args.channelId, steps: project.seqPattern[args.channelId], ...(velocityRow ? { velocities: velocityRow } : {}) },
        };
      },
    }),
  );

  server.registerTool(
    'write_midi_notes',
    {
      title: 'Write MIDI notes',
      description:
        'Write notes to a track\u2019s clip (piano roll). channelId/trackId: track id or exact name. ' +
        'notes: [{pitch (MIDI 0–127), startTime (beats from clip start), duration (beats), velocity (1–127)}]. ' +
        'Creates a MIDI clip on the track when none exists.',
      inputSchema: {
        project_id: projectIdSchema,
        channelId: z.string().min(1),
        notes: z.array(z.object({
          pitch: z.number().min(0).max(127),
          startTime: z.number().min(0).max(4096),
          duration: z.number().min(0.05).max(64).optional(),
          velocity: z.number().min(1).max(127).optional(),
        })).max(512),
        clipId: z.string().optional(),
        replace: z.boolean().optional().describe('Replace existing notes instead of merging (default true)'),
      },
    },
    async (args) => runDirectProjectTool(config, {
      project_id: args.project_id,
      tool: 'write_midi_notes',
      promptLabel: `MCP write_midi_notes: ${args.channelId} (${args.notes.length} notes)`,
      mutate: (project) => {
        const track = findTrackByRef(project, args.channelId);
        if (!track) throw badRequest(`Unknown channel/track "${args.channelId}".`);
        let clip = args.clipId
          ? (project.clips || []).find((c) => c.id === args.clipId && c.trackId === track.id)
          : (project.clips || []).find((c) => c.trackId === track.id && (c.kind === 'midi' || track.type === 'midi'));
        if (!clip) {
          clip = {
            id: `clip-${crypto.randomUUID()}`,
            trackId: track.id,
            name: track.name,
            start: 0,
            length: 16,
            offset: 0,
            sourceLength: 16,
            kind: 'midi',
            sourceBpm: project.transport?.bpm || 120,
            notes: [],
          };
          project.clips = [...(project.clips || []), clip];
        }
        const incoming = args.notes.map((n) => ({
          pitch: Math.round(Number(n.pitch)),
          step: Math.floor(Number(n.startTime)),
          duration: Math.max(1, Math.round(Number(n.duration ?? 1))),
          velocity: Math.round(Math.min(127, Math.max(1, Number(n.velocity ?? 100)))),
        }));
        const merged = args.replace === false
          ? [...(clip.notes || []), ...incoming]
          : incoming;
        // Dedupe by (step, pitch), last wins.
        const byKey = new Map();
        for (const n of merged) byKey.set(`${n.step}:${n.pitch}`, n);
        clip.notes = [...byKey.values()].sort((a, b) => a.step - b.step || a.pitch - b.pitch);
        return {
          actions: [{ type: 'write_midi_notes', trackId: track.id, clipId: clip.id, noteCount: clip.notes.length }],
          summary: `${track.name}: ${clip.notes.length} note(s) written to clip "${clip.name}".`,
          extra: { trackId: track.id, clipId: clip.id, notes: clip.notes },
        };
      },
    }),
  );

  server.registerTool(
    'arrange_clip_on_timeline',
    {
      title: 'Arrange clip on timeline',
      description:
        'Place a clip (pattern) on the timeline. trackId: track id or exact name. ' +
        'startBar/lengthBars are in bars (converted with the project time signature). ' +
        'patternId optionally names the pattern/clip to copy from.',
      inputSchema: {
        project_id: projectIdSchema,
        trackId: z.string().min(1),
        patternId: z.string().optional(),
        startBar: z.number().min(0).max(4096),
        lengthBars: z.number().min(0.25).max(4096).optional(),
      },
    },
    async (args) => runDirectProjectTool(config, {
      project_id: args.project_id,
      tool: 'arrange_clip_on_timeline',
      promptLabel: `MCP arrange_clip_on_timeline: ${args.trackId} @ bar ${args.startBar}`,
      mutate: (project) => {
        const track = findTrackByRef(project, args.trackId);
        if (!track) throw badRequest(`Unknown track "${args.trackId}".`);
        const sig = String(project.transport?.timeSignature || '4/4');
        const beatsPerBarNum = Number(sig.split('/')[0]) || 4;
        const start = Math.round(Number(args.startBar) * beatsPerBarNum * 100) / 100;
        const length = Math.round(Number(args.lengthBars ?? 4) * beatsPerBarNum * 100) / 100;
        const source = args.patternId
          ? (project.clips || []).find((c) => c.id === args.patternId) || (project.clips || []).find((c) => String(c.name || '').toLowerCase() === String(args.patternId).toLowerCase())
          : null;
        const clip = {
          id: `clip-${crypto.randomUUID()}`,
          trackId: track.id,
          name: source?.name || args.patternId || `${track.name} Pattern`,
          start,
          length,
          offset: 0,
          sourceLength: length,
          kind: source?.kind || (track.type === 'midi' ? 'midi' : 'audio'),
          sourceBpm: source?.sourceBpm ?? project.transport?.bpm ?? 120,
          fileUrl: source?.fileUrl || null,
          peaks: source?.peaks ?? null,
          ...(source?.notes ? { notes: source.notes.map((n) => ({ ...n })) } : {}),
          bufferId: null,
          hasAudio: Boolean(source?.fileUrl),
        };
        project.clips = [...(project.clips || []), clip];
        project.selectedClipId = clip.id;
        return {
          actions: [{ type: 'add_clip', trackId: track.id, clipId: clip.id, start, length }],
          summary: `Clip "${clip.name}" placed on "${track.name}" at bar ${args.startBar} (${length} beats).`,
          extra: { clipId: clip.id, trackId: track.id, start, length },
        };
      },
    }),
  );

  server.registerTool(
    'update_mixer',
    {
      title: 'Update mixer channel',
      description:
        'Update a mixer channel: volumeDb (relative dB, engine law (fader/76)^2) or volumeDM (absolute 0–100), ' +
        'pan −50…50, mute, solo, reverbWet (% wet 0–100, enables the reverb send).',
      inputSchema: {
        project_id: projectIdSchema,
        channelId: z.string().min(1),
        volumeDb: z.number().min(-24).max(12).optional(),
        volumeDM: z.number().min(0).max(100).optional().describe('Absolute fader 0–100 (alternative to volumeDb)'),
        pan: z.number().min(-50).max(50).optional(),
        mute: z.boolean().optional(),
        solo: z.boolean().optional(),
        reverbWet: z.number().min(0).max(100).optional(),
      },
    },
    async (args) => {
      // Reuse the producer executor: adjust_track_mix for level/pan/mute/solo,
      // apply_fx_preset for the reverb wet send. Both persist + history.
      const calls = [];
      const mixArgs = { track_id: args.channelId };
      if (args.volumeDb !== undefined) mixArgs.volume_db = args.volumeDb;
      if (args.volumeDM !== undefined) mixArgs.volume = args.volumeDM;
      if (args.pan !== undefined) mixArgs.pan = args.pan;
      if (args.mute !== undefined) mixArgs.mute = args.mute;
      if (args.solo !== undefined) mixArgs.solo = args.solo;
      if (Object.keys(mixArgs).length > 1) calls.push({ tool: 'adjust_track_mix', args: mixArgs });
      if (args.reverbWet !== undefined) {
        calls.push({ tool: 'apply_fx_preset', args: { track_id: args.channelId, reverb_mix: args.reverbWet } });
      }
      if (!calls.length) return toolResult({ ok: false, error: 'No mixer fields given.' });
      try {
        const { id, project } = await loadStoredProject(config, args.project_id);
        const executed = executeProducerPlan(calls, project, { files: [], audioFiles: {} });
        let historyId = null;
        let saved = false;
        if (executed.actions.length > 0) {
          historyId = await saveStoredProject(config, id, executed.project, {
            prompt: `MCP update_mixer: ${args.channelId}`,
            actions: executed.actions,
            beforeProject: project,
          });
          saved = true;
        }
        return toolResult({
          ok: executed.actions.length > 0,
          project_id: id,
          tool: 'update_mixer',
          saved,
          ...(historyId ? { historyId } : {}),
          actions: executed.actions,
          steps: executed.steps.map((s) => ({ tool: s.tool, status: s.status, summary: s.summary })),
          summary: executed.steps.map((s) => s.summary).join('\n'),
          warnings: executed.warnings,
          project: projectStateView(id, executed.project),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'control_transport',
    {
      title: 'Control transport',
      description:
        'Control playback: play | stop | pause. Transport state is session-local to the browser/engine, so this ' +
        'records the intent on the project and (when a browser is connected over the WebSocket bridge) pushes it live.',
      inputSchema: {
        project_id: projectIdSchema,
        action: z.enum(['play', 'stop', 'pause']),
      },
    },
    async (args) => runDirectProjectTool(config, {
      project_id: args.project_id,
      tool: 'control_transport',
      promptLabel: `MCP control_transport: ${args.action}`,
      mutate: (project) => {
        project.transport = project.transport || {};
        project.transport.playing = args.action === 'play';
        project.transport.transportCommand = { action: args.action, at: new Date().toISOString() };
        return {
          actions: [{ type: 'control_transport', action: args.action }],
          summary: `Transport: ${args.action}.`,
        };
      },
    }),
  );

  server.registerTool(
    'get_project_state',
    {
      title: 'Get project state',
      description:
        'Full JSON state of a saved project: BPM, meter, key scale, tracks, clips (with MIDI notes), FX, ' +
        'step-sequencer pattern and velocities.',
      inputSchema: {
        project_id: projectIdSchema,
      },
    },
    async (args) => {
      try {
        const { id, project } = await loadStoredProject(config, args.project_id);
        return toolResult({
          ok: true,
          project_id: id,
          tool: 'get_project_state',
          project: {
            ...projectStateView(id, project),
            keyScale: project.keyScale ?? null,
            seqPattern: project.seqPattern ?? null,
            seqVelocities: project.seqVelocities ?? null,
            clips: (project.clips || []).map((clip) => ({
              id: clip.id,
              trackId: clip.trackId,
              name: clip.name,
              start: clip.start,
              length: clip.length,
              offset: clip.offset,
              kind: clip.kind,
              sourceBpm: clip.sourceBpm ?? null,
              fileUrl: clip.fileUrl ?? null,
              notes: clip.notes || [],
            })),
          },
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'export_project_json',
    {
      title: 'Export project JSON',
      description:
        'Export a saved project as JSON: returns the full snapshot inline, and when path is given also writes ' +
        'it to that file (relative to the server data dir) returning the written path.',
      inputSchema: {
        project_id: projectIdSchema,
        path: z.string().max(500).optional(),
      },
    },
    async (args) => {
      try {
        const loaded = await loadStoredProject(config, args.project_id);
        const { serializeProject } = await import('../lib/snapshot.js');
        const snapshot = serializeProject(loaded.project, { title: loaded.project?.projectName || 'Artraw Project' });
        let writtenPath = null;
        if (args.path) {
          const target = path.isAbsolute(args.path)
            ? path.resolve(args.path)
            : path.resolve(config.dataDir, args.path);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, JSON.stringify(snapshot, null, 2), 'utf8');
          writtenPath = target;
        }
        return toolResult({
          ok: true,
          project_id: loaded.id,
          tool: 'export_project_json',
          ...(writtenPath ? { path: writtenPath } : {}),
          snapshot,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

// ——— HTTP transports (SSE + Streamable HTTP) ———

/**
 * Express router exposing:
 *   GET  /sse      legacy SSE transport (per-session McpServer + transport)
 *   POST /messages feeds the SSE session named by ?sessionId=
 *   *    /         Streamable HTTP transport (POST/GET/DELETE /mcp)
 * Mount at `/mcp` in app.js. The global express.json() in app.js has already
 * parsed bodies, so handlers pass `req.body` through.
 */
export function createMcpHttpRouter(config) {
  const router = express.Router();
  const sseSessions = new Map(); // sessionId -> { server, transport }
  const httpSessions = new Map(); // sessionId -> { server, transport }

  router.get('/sse', async (req, res) => {
    try {
      const server = createMcpServer(config);
      const transport = new SSEServerTransport(MCP_MESSAGES_PATH, res);
      sseSessions.set(transport.sessionId, { server, transport });
      res.on('close', () => {
        sseSessions.delete(transport.sessionId);
        server.close().catch(() => {});
      });
      await server.connect(transport);
    } catch (error) {
      console.error('[artraw-mcp] SSE session failed:', error);
      if (!res.headersSent) res.status(500).json({ error: { code: 'MCP_SSE_FAILED', message: 'Could not open MCP SSE session.' } });
    }
  });

  router.post('/messages', async (req, res) => {
    const sessionId = String(req.query.sessionId || '');
    const session = sessionId ? sseSessions.get(sessionId) : null;
    if (!session) {
      return res.status(404).json({ error: { code: 'MCP_SESSION_NOT_FOUND', message: 'Unknown MCP session. Reconnect via GET /mcp/sse.' } });
    }
    try {
      await session.transport.handlePostMessage(req, res, req.body);
    } catch (error) {
      console.error('[artraw-mcp] SSE message failed:', error);
      if (!res.headersSent) res.status(500).json({ error: { code: 'MCP_MESSAGE_FAILED', message: 'Failed to deliver MCP message.' } });
    }
    return undefined;
  });

  const handleStreamable = async (req, res) => {
    try {
      const sessionId = req.headers['mcp-session-id'];
      let session = sessionId ? httpSessions.get(String(sessionId)) : null;
      if (!session && isInitializeRequest(req.body)) {
        // Pre-mint the session id so the session is findable by the time the
        // client's follow-up `notifications/initialized` arrives.
        const newSessionId = crypto.randomUUID();
        const server = createMcpServer(config);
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
      console.error('[artraw-mcp] Streamable HTTP failed:', error);
      if (!res.headersSent) {
        return res.status(500).json({
          jsonrpc: '2.0', error: { code: -32603, message: 'Internal MCP error.' }, id: req.body?.id ?? null,
        });
      }
      return undefined;
    }
  };

  router.post('/', handleStreamable);
  router.get('/', handleStreamable);
  router.delete('/', handleStreamable);

  return router;
}

// ——— stdio entrypoint (`node server/mcp/server.js`) ———

export async function startStdioMcpServer(config) {
  await ensureDirs(config);
  const server = createMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr only — stdout is the MCP JSON-RPC channel.
  console.error(`[artraw-mcp] ${MCP_SERVER_NAME} v${MCP_SERVER_VERSION} ready on stdio (storage=${config.storageDriver})`);
  return server;
}

const isMain = (() => {
  try {
    return process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  const { loadConfig } = await import('../config.js');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  try {
    process.loadEnvFile(path.join(root, '.env'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[artraw-mcp] Could not load .env:', error.message);
  }
  const config = loadConfig();
  startStdioMcpServer(config).catch((error) => {
    console.error('[artraw-mcp] Failed to start:', error);
    process.exit(1);
  });
}
