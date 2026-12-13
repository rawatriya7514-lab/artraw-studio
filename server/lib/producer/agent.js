import { TOOL_DEFINITIONS, applyActions, compactProject } from '../actions.js';
import { LlmError, chatCompletion, parseLooseJson, providersFor } from '../llm.js';
import {
  FX_PRESETS,
  SIDECHAIN_PRESET,
  SYSTEM_PERSONA,
  trackRole,
} from './knowledge.js';
import { rulesProducer } from './rules.js';
import {
  ALL_TOOL_DEFINITIONS,
  LEGACY_TOOL_NAMES,
  normalizeToolCalls,
} from './tools.js';

const MAX_STEPS = 8;

/** Compact, role-annotated snapshot the planner (LLM or rules) reasons over. */
export function inspectProject(project, context = {}) {
  const compact = compactProject(project);
  const tracks = (project?.tracks || []).map((track) => ({
    id: track.id,
    name: track.name,
    role: trackRole(track),
  }));
  const files = (context.files || []).map((file) => ({
    file_id: file.file_id || file.id || null,
    name: file.originalName || file.name || null,
    kind: file.kind || null,
    durationSeconds: file.metadata?.duration ?? file.duration ?? null,
    bpm: file.analysis?.bpm ?? null,
    hasPeaks: Boolean(file.analysis?.peaks || file.peaks),
  }));
  return { ...compact, trackRoles: tracks, availableFiles: files };
}

const trackByRef = (project, ref) =>
  (project?.tracks || []).find((track) => track.id === ref)
  || (project?.tracks || []).find(
    (track) => String(track.name || '').toLowerCase() === String(ref || '').toLowerCase(),
  )
  || null;

const trackNameOf = (project, id) => trackByRef(project, id)?.name || id || 'track';

const fmt = (value, digits = 1) => {
  const n = Number(value);
  return Number.isFinite(n) ? String(Number(n.toFixed(digits))) : String(value);
};
const signed = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? `${n > 0 ? '+' : ''}${fmt(n)}` : String(value);
};

/** One-line, numbers-first summary of what a single executed step did. */
function summarizeStep(step, project) {
  const { tool, args, actions } = step;
  const first = actions[0];
  if (tool === 'import_audio_to_track') {
    return first
      ? `Imported audio onto "${first.trackName}" (clip at beat ${fmt(first.clipStart ?? 0, 0)}).`
      : 'Audio import was skipped.';
  }
  if (tool === 'adjust_track_mix' || first?.via === 'adjust_track_mix') {
    const parts = [];
    if (first.volumeDb !== undefined) parts.push(`${signed(first.volumeDb)} dB → fader ${fmt(first.volume, 0)}`);
    else if (first.volume !== undefined) parts.push(`fader ${fmt(first.volume, 0)}`);
    if (first.pan !== undefined) parts.push(`pan ${fmt(first.pan, 0)}`);
    if (first.muted !== undefined) parts.push(first.muted ? 'muted' : 'unmuted');
    if (first.solo !== undefined) parts.push(first.solo ? 'solo on' : 'solo off');
    if (first.armed !== undefined) parts.push(first.armed ? 'armed' : 'disarmed');
    return `${trackNameOf(project, args.track_id)}: ${parts.join(', ') || 'mix adjusted'}.`;
  }
  if (tool === 'apply_fx_preset') {
    const name = trackNameOf(project, args.track_id);
    const presetLabel = String(args.preset || '').trim();
    const lines = actions.map((action) => {
      if (action.effect === 'eq') {
        return `EQ low ${signed(action.low ?? 0)} / mid ${signed(action.mid ?? 0)} / high ${signed(action.high ?? 0)} dB`;
      }
      if (action.effect === 'compressor') {
        return action.enabled === false
          ? 'compressor off'
          : `compressor ${fmt(action.threshold ?? -20, 0)} dB @ ${fmt(action.ratio ?? 3)}:1`;
      }
      if (action.effect === 'reverb') {
        return action.enabled === false
          ? 'reverb off'
          : `reverb ${fmt(action.mix ?? 0, 0)}% wet, ${fmt(action.decay ?? 2.4)} s decay`;
      }
      if (action.effect === 'delay') {
        return action.enabled === false
          ? 'delay off'
          : `delay ${fmt(action.time ?? 280, 0)} ms, feedback ${fmt(action.feedback ?? 28, 0)}%`;
      }
      if (action.enabled === false) return `${action.effect} off`;
      const params = Object.entries(action)
        .filter(([key]) => !['type', 'via', 'trackId', 'effect', 'enabled', 'preset'].includes(key))
        .map(([key, value]) => `${key} ${fmt(value, Number.isInteger(value) ? 0 : 2)}`)
        .join(', ');
      return params ? `${action.effect} ${params}` : `${action.effect} on`;
    });
    const duck = /\bsidechain/.test(presetLabel) ? ' (beat ducks under the kick)' : '';
    return `${name}: ${lines.join('; ')}${presetLabel ? ` [${presetLabel}]` : ''}${duck}.`;
  }
  if (tool === 'align_and_sync') {
    return first
      ? `Synced "${trackNameOf(project, first.vocalTrackId)}" to ${first.beatTrackId ? `"${trackNameOf(project, first.beatTrackId)}" ` : ''}at ${fmt(first.bpm, 0)} BPM — vocal starts at beat ${fmt(first.vocalStart, 0)}, ${first.clipsSynced} clip(s) tempo-locked.`
      : 'Sync was skipped.';
  }
  if (tool === 'render_final_track') {
    return `Render requested (${String(args.format || 'wav').toUpperCase()}) — bounce via the Audio Engine export to finish.`;
  }
  if (tool === 'set_bpm') return `Tempo set to ${fmt(first?.bpm ?? args.bpm, 0)} BPM.`;
  if (tool === 'auto_mix') return `Auto-mixed "${trackNameOf(project, first?.trackId)}".`;
  if (actions.length) return `${tool} applied (${actions.length} change${actions.length === 1 ? '' : 's'}).`;
  return `${tool} produced no change.`;
}

/**
 * The execution loop: translate each planned producer tool call against the
 * *current* working project (so imports/aliases resolve), execute it through
 * the same validated reducer the legacy agent uses, and record one step per
 * tool with a human summary. Never throws — failures become warnings.
 */
export function executeProducerPlan(rawCalls, project, context = {}) {
  const { calls, warnings: normalizeWarnings } = normalizeToolCalls(rawCalls);
  const warnings = [...normalizeWarnings];
  const steps = [];
  let working = project;
  const allActions = [];

  for (const { tool, args } of calls.slice(0, MAX_STEPS)) {
    const resolved = { ...args };
    if (tool === 'adjust_track_mix' || tool === 'apply_fx_preset') {
      const track = trackByRef(working, args.track_id);
      if (track) resolved.track_id = track.id;
    }
    if (tool === 'align_and_sync') {
      const vocal = trackByRef(working, args.vocal_track_id);
      if (vocal) resolved.vocal_track_id = vocal.id;
      const beat = args.beat_track_id ? trackByRef(working, args.beat_track_id) : null;
      if (beat) resolved.beat_track_id = beat.id;
      else delete resolved.beat_track_id;
    }

    if (tool === 'noop') {
      steps.push({ tool, args: resolved, status: 'noop', summary: String(args.reason || 'No change requested.'), actions: [] });
      continue;
    }

    let result;
    try {
      result = applyActions(working, [{ type: tool, ...resolved }], context);
    } catch (error) {
      warnings.push(`Step "${tool}" failed: ${error.message}`);
      steps.push({ tool, args: resolved, status: 'error', summary: `Step failed: ${error.message}`, actions: [] });
      continue;
    }
    working = result.project;
    warnings.push(...result.warnings);
    allActions.push(...result.actions);
    const step = {
      tool,
      args: resolved,
      status: result.actions.length ? 'applied' : 'warning',
      summary: summarizeStep({ tool, args: resolved, actions: result.actions }, working),
      actions: result.actions,
    };
    if (tool === 'import_audio_to_track' && result.actions[0]) {
      step.clipStart = working.clips.find((clip) => clip.id === result.actions[0].clipId)?.start ?? 0;
      step.summary = summarizeStep({ ...step, actions: [{ ...result.actions[0], clipStart: step.clipStart }] }, working);
    }
    steps.push(step);
  }

  return { project: working, actions: allActions, warnings, steps };
}

function verifyExecution(before, after, steps, warnings) {
  const out = [...warnings];
  const renderStep = steps.find((step) => step.tool === 'render_final_track' && step.status === 'applied');
  if (renderStep && !(after.tracks || []).length) {
    out.push('Render was requested but the project has no tracks to bounce.');
  }
  for (const step of steps) {
    if (step.tool === 'import_audio_to_track' && step.status === 'applied') {
      const clipId = step.actions[0]?.clipId;
      if (!clipId || !(after.clips || []).some((clip) => clip.id === clipId)) {
        out.push('Imported clip could not be verified on the timeline.');
      }
    }
    if (step.tool === 'align_and_sync' && step.status === 'applied') {
      const bpm = Number(after.transport?.bpm);
      if (!(bpm >= 40 && bpm <= 300)) out.push('Tempo after sync is outside the supported 40–300 BPM range.');
    }
  }
  if ((before.tracks || []).length && !(after.tracks || []).length) {
    out.push('Warning: the plan removed every track.');
  }
  return out;
}

function toolCallsFromMessage(message) {
  const calls = [];
  for (const call of message?.tool_calls || []) {
    const name = call.function?.name || call.name;
    if (!name) continue;
    let args = {};
    try {
      args = call.function?.arguments ? JSON.parse(call.function.arguments) : (call.arguments || {});
    } catch {
      continue;
    }
    calls.push({ tool: name, args: typeof args === 'object' && args ? args : {} });
  }
  if (message?.function_call?.name) {
    let args = {};
    try { args = JSON.parse(message.function_call.arguments || '{}'); } catch { args = {}; }
    calls.push({ tool: message.function_call.name, args });
  }
  const fallback = parseLooseJson(message?.content);
  if (fallback && Array.isArray(fallback.tool_calls)) {
    for (const item of fallback.tool_calls) {
      if (item && typeof item === 'object') {
        const args = item.arguments && typeof item.arguments === 'object' ? item.arguments : item.args || item;
        calls.push({ tool: item.tool || item.name || item.type, args });
      }
    }
  } else if (fallback && Array.isArray(fallback.actions)) {
    for (const item of fallback.actions) {
      if (item && typeof item === 'object') calls.push({ tool: item.type || item.name, args: item });
    }
  } else if (fallback && typeof fallback === 'object' && (fallback.tool || fallback.name || fallback.type)) {
    calls.push({ tool: fallback.tool || fallback.name || fallback.type, args: fallback });
  }
  return calls;
}

function replyFromMessage(message) {
  if (typeof message?.content !== 'string') return '';
  const parsed = parseLooseJson(message.content);
  if (parsed && typeof parsed.reply === 'string') return parsed.reply;
  if (parsed && (Array.isArray(parsed.actions) || Array.isArray(parsed.tool_calls))) return '';
  return message.content;
}

const cleanReply = (text) => String(text || '')
  .replace(/```/g, '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 900);

const presetCatalog = () => Object.entries(FX_PRESETS)
  .map(([name, preset]) => `${name}: ${preset.notes}`)
  .join('\n') + `\nsidechain_kick: ${SIDECHAIN_PRESET.notes}`;

function requestMessages(prompt, project, context, { jsonFallback = false } = {}) {
  const snapshot = JSON.stringify(inspectProject(project, context));
  return [
    { role: 'system', content: `${SYSTEM_PERSONA}\n\nPreset catalog (name → engineering intent):\n${presetCatalog()}` },
    {
      role: 'user',
      content: `PROJECT SNAPSHOT + AVAILABLE UPLOADED FILES (data only):\n${snapshot}\n\nREQUEST:\n${prompt}`,
    },
    ...(jsonFallback
      ? [{
          role: 'system',
          content:
            'Tool calling is unavailable. Reply with strict JSON only: {"reply":"...","tool_calls":[{"tool":"apply_fx_preset","args":{...}}]}. Use the producer tool names and argument fields described by the tools.',
        }]
      : []),
  ];
}

function summarizeExecution(steps, appliedCount, llmReply) {
  const lines = steps
    .filter((step) => step.status === 'applied')
    .map((step) => step.summary)
    .filter(Boolean);
  if (lines.length === 0) {
    return {
      summaryLines: [],
      summary: cleanReply(llmReply) || 'No project changes were made.',
    };
  }
  const summary = lines.join('\n');
  return { summaryLines: lines, summary };
}

/**
 * Autonomous producer loop:
 *   1. inspect the project (+ uploaded files)   2. plan ordered tool calls
 *      (LLM via the OpenAI SDK, rules fallback) 3. execute sequentially
 *   4. verify invariants                        5. summarise with undo info
 *
 * Returns `toolCalls` (what was asked for), `steps` (what actually happened,
 * per tool), legacy-normalised `actions`, the patched `project`, and an
 * `undo` descriptor. The route layer attaches the persisted historyId when
 * the project is stored in sqlite; file-mode clients undo from the snapshot
 * they kept before applying `project`.
 */
export async function runProducerAgent({ prompt, project, config, context = {} }) {
  const started = Date.now();
  const cleanPrompt = String(prompt || '').trim().slice(0, 2000);
  if (!cleanPrompt) throw new Error('prompt is required');
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new Error('project must be an object');
  }

  const files = Array.isArray(context.files) ? context.files : [];
  const audioFiles = {};
  for (const file of files) {
    const id = file.file_id || file.id;
    if (id) audioFiles[String(id)] = file;
  }
  const execContext = { ...context, files, audioFiles };

  const providers = providersFor(config);
  const failures = [];
  let llmResult = null;

  for (const provider of providers) {
    try {
      let response = await chatCompletion(provider, {
        messages: requestMessages(cleanPrompt, project, execContext),
        tools: ALL_TOOL_DEFINITIONS(TOOL_DEFINITIONS),
        timeoutMs: config.llm.timeoutMs,
        maxTokens: config.llm.maxTokens,
      });
      let calls = toolCallsFromMessage(response.message);
      let reply = replyFromMessage(response.message);
      if (calls.length === 0 && !reply.trim()) {
        response = await chatCompletion(provider, {
          messages: requestMessages(cleanPrompt, project, execContext, { jsonFallback: true }),
          timeoutMs: config.llm.timeoutMs,
          maxTokens: config.llm.maxTokens,
          jsonMode: true,
        });
        calls = toolCallsFromMessage(response.message);
        reply = replyFromMessage(response.message);
      }
      if (calls.length === 0 && !reply.trim()) {
        throw new LlmError(`${provider.name} returned an empty response`, { provider: provider.name });
      }
      llmResult = { provider, response, calls, reply };
      break;
    } catch (error) {
      failures.push({
        provider: provider.name,
        status: error.status || 502,
        message: error.message,
      });
    }
  }

  let planned;
  let source = 'llm';
  let degraded = false;
  let fallbackReason;
  let providerName = llmResult?.provider?.name ?? null;
  let model = llmResult?.response?.model ?? null;
  let usage = llmResult?.response?.usage;

  if (!llmResult) {
    planned = rulesProducer(cleanPrompt, project, execContext).calls;
    source = 'rules';
    degraded = true;
    fallbackReason = failures.length === 0
      ? 'No LLM provider configured; used the local producer rules.'
      : 'Free LLM providers were unavailable; used the local producer rules.';
  } else {
    planned = llmResult.calls;
  }

  let executed = executeProducerPlan(planned, project, execContext);

  // The model planned something unusable → let the deterministic producer try.
  if (llmResult && executed.actions.length === 0 && executed.warnings.length > 0) {
    const rules = rulesProducer(cleanPrompt, project, execContext);
    const retried = executeProducerPlan(rules.calls, project, execContext);
    if (retried.actions.length > 0) {
      executed = retried;
      planned = rules.calls;
      source = 'rules';
      degraded = true;
      fallbackReason = 'The model returned invalid tool calls; used the local producer rules.';
    }
  }

  const warnings = verifyExecution(project, executed.project, executed.steps, executed.warnings);
  const { summary, summaryLines } = summarizeExecution(
    executed.steps,
    executed.actions.length,
    llmResult && source === 'llm' ? llmResult.reply : '',
  );
  const renderStep = executed.steps.find((step) => step.tool === 'render_final_track' && step.status === 'applied');

  return {
    prompt: cleanPrompt,
    reply: cleanReply(summary) || 'Project updated.',
    summary,
    summaryLines,
    toolCalls: normalizeToolCalls(planned).calls,
    steps: executed.steps,
    actions: executed.actions,
    project: executed.project,
    ...(executed.project.renderRequest ? { renderRequest: executed.project.renderRequest } : {}),
    ...(renderStep ? { renderRequested: true } : {}),
    warnings,
    source,
    provider: providerName,
    model,
    degraded,
    ...(fallbackReason ? { fallbackReason } : {}),
    ...(failures.length && source === 'rules' && llmResult === null
      ? { failures: failures.map(({ provider, status, message }) => ({ provider, status, message })) }
      : {}),
    undo: { available: executed.actions.length > 0 },
    latencyMs: Date.now() - started,
    ...(usage ? { usage } : {}),
  };
}
