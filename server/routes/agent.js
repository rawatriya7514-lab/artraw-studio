import express from 'express';
import { runAgent } from '../lib/agent.js';
import { badRequest } from '../lib/errors.js';
import { providersFor } from '../lib/llm.js';
import { getProject } from '../lib/projects.js';
import { rateLimit } from '../lib/rateLimit.js';

const projectSize = (project) => Buffer.byteLength(JSON.stringify(project || {}));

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
      providerPreference: config.llm.provider,
      rulesFallback: true,
    });
  });

  router.post('/command', limiter, async (req, res) => {
    const { prompt, project, projectId } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw badRequest('`prompt` is required.');
    }
    if (prompt.length > 2000) {
      throw badRequest('`prompt` must be 2000 characters or fewer.');
    }

    let current = project;
    if (!current && projectId) {
      const doc = await getProject(config, projectId);
      current = doc.project;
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

    const result = await runAgent({ prompt, project: current, config });
    // `runAgent` returns the patched project; the client can apply it directly.
    res.json({
      reply: result.reply,
      actions: result.actions,
      project: result.project,
      warnings: result.warnings,
      source: result.source,
      provider: result.provider,
      model: result.model,
      degraded: result.degraded,
      ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
      ...(result.failures ? { failures: result.failures } : {}),
      latencyMs: result.latencyMs,
      ...(result.usage ? { usage: result.usage } : {}),
    });
  });

  return router;
}
