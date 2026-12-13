import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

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
    console.warn(`[cadence] ffmpeg/ffprobe missing (${config.ffmpegPath}). Uploads work but analysis will fail.`);
  } else {
    console.log(`[cadence] ${ffmpeg.split(' ').slice(0, 3).join(' ')}`);
  }

  const app = await createApp(config);
  const server = app.listen(config.port, config.host, () => {
    console.log(`[cadence] API listening on http://${config.host}:${config.port}`);
    console.log(`[cadence] data: ${config.dataDir}`);
    console.log(`[cadence] AI: ${config.llm.provider} (rules fallback always on)`);
  });

  const shutdown = (signal) => {
    console.log(`[cadence] ${signal}, closing server…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

main().catch((error) => {
  console.error('[cadence] failed to start:', error);
  process.exit(1);
});
