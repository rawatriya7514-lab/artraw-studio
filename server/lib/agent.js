/**
 * Backwards-compatible entry point. The agent is now the autonomous AI
 * Music Producer (`server/lib/producer/agent.js`): persona + knowledge,
 * producer tool definitions, sequential execution loop and summary/undo.
 * `runAgent` keeps the historical name/shape for existing callers.
 */
export { runProducerAgent as runAgent, runProducerAgent, executeProducerPlan, inspectProject } from './producer/agent.js';
export { SYSTEM_PERSONA } from './producer/knowledge.js';
