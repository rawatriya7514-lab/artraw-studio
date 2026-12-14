import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { startWsBridge } from './websocket/bridge.js';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('Could not load .env:', error.message);
}

const config = loadConfig();

const checkBinary = async (binary, args = ['-version']) => {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout: 8000 });
    return stdout.split('\n')[0].trim();
  } catch {
    return null;
  }
};

const main = async () => {
  const [ffmpeg, ffprobe] = await Promise.all([
    checkBinary(config.ffmpegPath),
    checkBinary(config.ffprobePath, ['-version']),
  ]);
  if (!ffmpeg || !ffprobe) {
    console.warn(`[artraw] ffmpeg/ffprobe missing (${config.ffmpegPath}). Uploads work but analysis will fail.`);
  } else {
    console.log(`[artraw] ${ffmpeg.split(' ').slice(0, 3).join(' ')}`);
  }

  const app = await createApp(config);
  const server = app.listen(config.port, config.host, () => {
    console.log(`[artraw] API listening on http://${config.host}:${config.port}`);
    console.log(`[artraw] data: ${config.dataDir}`);
    console.log(`[artraw] AI: ${config.llm.provider} (rules fallback always on)`);
  });

  // Live browser ↔ MCP/agent sync bridge (ws://localhost:8765 by default).
  const wsPort = Number(process.env.WS_PORT) || 8765;
  const wsServer = startWsBridge({ port: wsPort, host: config.host === '0.0.0.0' ? '0.0.0.0' : config.host });

  const shutdown = (signal) => {
    console.log(`[artraw] ${signal}, closing server…`);
    try { wsServer.close(); } catch { /* noop */ }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

main().catch((error) => {
  console.error('[artraw] failed to start:', error);
  process.exit(1);
});
