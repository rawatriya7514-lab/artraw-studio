/**
 * Entrypoint.
 *   node dist/index.js            → Streamable HTTP + SSE on port 3001 (+ WS 8765)
 *   node dist/index.js --stdio    → stdio transport (+ WS 8765) for Codex / OpenCode / Claude Code
 */
import { ProjectStore } from './state.js';
import { startHttpServer, startStdioServer, HTTP_PORT } from './server.js';

const useStdio = process.argv.includes('--stdio') || process.env.MCP_TRANSPORT === 'stdio';

const store = new ProjectStore();
store.saveNow(); // ensure project.daw.json exists from first boot

if (useStdio) {
  startStdioServer(store).catch((error) => {
    console.error('[daw-studio] Failed to start (stdio):', error);
    process.exit(1);
  });
} else {
  startHttpServer(store, HTTP_PORT);
}
