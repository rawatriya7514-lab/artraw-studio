import express from 'express';
import path from 'node:path';
import { runProducerAgent } from '../lib/producer/agent.js';
import { badRequest } from '../lib/errors.js';
import { readJson } from '../lib/files.js';
import { configuredProviders, providersFor } from '../lib/llm.js';
import { FX_PRESETS, FREQUENCY_MAP, SIDECHAIN_PRESET } from '../lib/producer/knowledge.js';
import { PRODUCER_TOOL_DEFINITIONS } from '../lib/producer/tools.js';
import { getProject } from '../lib/projects.js';
import { getProjectRecord } from '../lib/dbProjects.js';
import { dbRowToProject } from '../lib/snapshot.js';
import { recordAgentHistory } from '../lib/dbProjects.js';
import { rateLimit } from '../lib/rateLimit.js';

const projectSize = (project) => Buffer.byteLength(JSON.stringify(project || {}));

/** Loads one uploaded-audio record (`POST /api/audio/upload` result) by id. */
async function loadUpload(config, fileId) {
  const id = String(fileId || '');
  if (!/^[a-z0-9-]{6,80}$/.test(id)) return null;
  try {
    return await readJson(path.join(config.audioMetaDir, `${id}.json`));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Resolves the `files`/`fileIds` request fields into upload records the
 * producer's `import_audio_to_track` can execute against. Entries may be raw
 * ids, `{ file_id }` / `{ id }` references, or inline `{ file_id, url, … }`
 * records (e.g. a client-side upload). Unknown ids become warnings, not 400s:
 * the rest of the plan can still run.
 */
async function resolveFiles(config, body) {
  const refs = [];
  if (Array.isArray(body.files)) refs.push(...body.files);
  if (Array.isArray(body.fileIds)) refs.push(...body.fileIds);
  if (Array.isArray(body.file_ids)) refs.push(...body.file_ids);
  const files = [];
  const warnings = [];
  const seen = new Set();
  for (const ref of refs.slice(0, 8)) {
    const fileId = typeof ref === 'string' ? ref : ref?.file_id || ref?.fileId || ref?.id;
    if (!fileId) continue;
    const key = String(fileId);
    if (seen.has(key)) continue;
    seen.add(key);
    const inline = typeof ref === 'object' && ref !== null && (ref.url || ref.path || ref.metadata || ref.analysis)
      ? ref
      : null;
    const record = inline || (await loadUpload(config, key));
    if (!record) {
      warnings.push(`Unknown uploaded file "${key}"; import step will be skipped.`);
      continue;
    }
    files.push({ ...record, file_id: String(record.id || record.file_id || key) });
  }
  return { files, warnings };
}

export function agentRouter(config) {
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 60_000,
    max: config.agentRateLimit,
    name: 'agent commands',
  });

  router.get('/providers', (_req, res) => {
    res.json({
      configured: providersFor(config).map((provider) => ({
        name: provider.name,
        model: provider.model,
      })),
      available: configuredProviders(config).map((provider) => provider.name),
      providerPreference: config.llm.provider,
      sdk: 'openai',
      rulesFallback: true,
    });
  });

  // The producer's tool catalog + knowledge base, for clients/UIs that want
  // to render "what can the agent do" without hardcoding it.
  router.get('/tools', (_req, res) => {
    res.json({
      tools: PRODUCER_TOOL_DEFINITIONS,
      presets: Object.fromEntries(
        Object.entries(FX_PRESETS).map(([name, preset]) => [name, { label: preset.label, notes: preset.notes }]),
      ),
      sidechain: { preset: 'sidechain_kick', notes: SIDECHAIN_PRESET.notes },
      frequencyMap: FREQUENCY_MAP,
    });
  });

  const handleCommand = async (req, res) => {
    const { prompt, project, projectId } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw badRequest('`prompt` is required.');
    }
    if (prompt.length > 2000) {
      throw badRequest('`prompt` must be 2000 characters or fewer.');
    }

    let current = project;
    let storedProjectId = null;
    if (!current && projectId) {
      if (config.storageDriver === 'sqlite') {
        current = dbRowToProject(await getProjectRecord(config, projectId));
      } else {
        const doc = await getProject(config, projectId);
        current = doc.project;
      }
      storedProjectId = projectId;
    }
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      throw badRequest('Provide the current DAW `project` JSON (or a `projectId`).');
    }
    if (projectSize(current) > config.maxProjectMb * 1024 * 1024) {
      throw badRequest(`Project JSON exceeds ${config.maxProjectMb} MB.`);
    }
    if (current.tracks !== undefined && !Array.isArray(current.tracks)) {
      throw badRequest('`project.tracks` must be an array.');
    }

    const { files, warnings: fileWarnings } = await resolveFiles(config, req.body || {});
    const result = await runProducerAgent({ prompt, project: current, config, context: { files } });

    // In sqlite mode an edit against a stored project is logged with full
    // before/after snapshots so it can be undone via /api/db/.../undo.
    let historyId = null;
    if (config.storageDriver === 'sqlite' && storedProjectId && result.actions.length > 0) {
      try {
        const entry = await recordAgentHistory(config, storedProjectId, {
          prompt,
          actions: result.actions,
          beforeProject: current,
          afterProject: result.project,
        });
        historyId = entry.id;
      } catch {
        historyId = null; // history is best-effort; the command already succeeded
      }
    }

    res.json({
      reply: result.reply,
      summary: result.summary,
      summaryLines: result.summaryLines,
      toolCalls: result.toolCalls,
      steps: result.steps,
      actions: result.actions,
      project: result.project,
      warnings: [...fileWarnings, ...result.warnings],
      source: result.source,
      provider: result.provider,
      model: result.model,
      degraded: result.degraded,
      ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
      ...(result.failures ? { failures: result.failures } : {}),
      ...(result.renderRequest ? { renderRequest: result.renderRequest } : {}),
      undo: {
        available: result.actions.length > 0,
        mode: historyId ? 'server_snapshot' : 'client_snapshot',
        ...(historyId ? { historyId } : {}),
        ...(historyId && storedProjectId
          ? { endpoint: `/api/db/projects/${storedProjectId}/agent-history/${historyId}/undo` }
          : {}),
      },
      latencyMs: result.latencyMs,
      ...(historyId ? { historyId } : {}),
      ...(result.usage ? { usage: result.usage } : {}),
    });
  };

  router.post('/command', limiter, handleCommand);
  // Alias with producer semantics: same inspect → plan → execute → summary loop.
  router.post('/produce', limiter, handleCommand);

  return router;
}

