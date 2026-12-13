import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.dirname(fileURLToPath(import.meta.url));

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const list = (value, fallback) =>
  (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .length
    ? (value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : fallback;

/**
 * All runtime configuration lives here. Tests pass their own overrides so they
 * never touch the real data directory or call a paid/free LLM provider.
 */
export function loadConfig(overrides = {}) {
  const dataDir = path.resolve(overrides.dataDir || process.env.DATA_DIR || path.join(serverRoot, 'data'));
  const databasePath = path.resolve(
    overrides.databasePath || process.env.DATABASE_PATH || path.join(dataDir, 'artraw.db'),
  );
  const storageDriver = String(
    overrides.storageDriver || process.env.STORAGE_DRIVER || 'files',
  ).toLowerCase();

  const base = {
    env: process.env.NODE_ENV || 'development',
    serverRoot,
    dataDir,
    uploadsDir: path.join(dataDir, 'uploads'),
    audioMetaDir: path.join(dataDir, 'audio-meta'),
    projectsDir: path.join(dataDir, 'projects'),
    tmpDir: path.join(dataDir, 'tmp'),
    // Relational store: 'files' (legacy JSON, default) or 'sqlite' (Prisma).
    storageDriver: ['sqlite', 'files'].includes(storageDriver) ? storageDriver : 'files',
    databasePath,
    migrationsDir: overrides.migrationsDir || undefined,
    port: num(process.env.PORT, 8787),
    host: process.env.HOST || '0.0.0.0',
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    corsOrigins: list(process.env.CORS_ORIGINS, [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
      'http://127.0.0.1:4173',
    ]),
    maxUploadMb: num(process.env.MAX_UPLOAD_MB, 50),
    maxProjectMb: num(process.env.MAX_PROJECT_MB, 4),
    analysisSeconds: Math.min(180, Math.max(10, num(process.env.ANALYSIS_SECONDS, 90))),
    analysisSampleRate: 22050,
    bpmMin: 60,
    bpmMax: 200,
    uploadRateLimit: num(process.env.UPLOAD_RATE_LIMIT, 12),
    agentRateLimit: num(process.env.AGENT_RATE_LIMIT, 20),
    // Google sign-in (server/lib/auth.js + server/routes/auth.js). The client
    // id is PUBLIC (baked into the web/APK build as VITE_GOOGLE_CLIENT_ID);
    // the secret is only needed for the OAuth code-exchange/native flow.
    // AUTH_SECRET signs session tokens; override in production.
    auth: {
      googleClientId: process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '',
      googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      sessionSecret: process.env.AUTH_SECRET || process.env.JWT_SECRET || '',
      sessionTtlSeconds: num(process.env.AUTH_SESSION_TTL_SECONDS, 60 * 60 * 24 * 30),
    },
    // Update checks: the app compares its baked version against this (or the
    // newest GitHub release when unset) and notifies — tap opens downloadUrl.
    app: {
      latestVersion: process.env.APP_LATEST_VERSION || '',
      downloadUrl: process.env.APP_DOWNLOAD_URL || '',
      releaseUrl:
        process.env.APP_RELEASE_URL ||
        'https://github.com/rawatriya7514-lab/artraw-studio/releases',
    },
    // Model Context Protocol server (server/mcp/server.js): HTTP transports
    // on the Express app; stdio runs via `npm run mcp`.
    mcp: {
      enabled: String(process.env.MCP_ENABLED || 'true').toLowerCase() !== 'false',
    },
    ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobePath: process.env.FFPROBE_PATH || 'ffprobe',
    llm: {
      provider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
      timeoutMs: num(process.env.LLM_TIMEOUT_MS, 45000),
      maxTokens: num(process.env.LLM_MAX_TOKENS, 1400),
      openrouter: {
        apiKey: process.env.OPENROUTER_API_KEY || '',
        baseUrl: (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
        model: process.env.OPENROUTER_MODEL || 'meta/muse-ember-1.1:free',
        referer: process.env.PUBLIC_BASE_URL || 'https://github.com/rawatriya7514-lab/artraw-studio',
      },
      nvidia: {
        apiKey: process.env.NVIDIA_API_KEY || '',
        baseUrl: (process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/$/, ''),
        model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b',
      },
      groq: {
        apiKey: process.env.GROQ_API_KEY || '',
        baseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      },
    },
  };

  const overrideLlm = overrides.llm || {};
  return {
    ...base,
    ...overrides,
    mcp: { ...base.mcp, ...(overrides.mcp || {}) },
    auth: { ...base.auth, ...(overrides.auth || {}) },
    app: { ...base.app, ...(overrides.app || {}) },
    llm: {
      ...base.llm,
      ...overrideLlm,
      openrouter: { ...base.llm.openrouter, ...(overrideLlm.openrouter || {}) },
      groq: { ...base.llm.groq, ...(overrideLlm.groq || {}) },
      nvidia: { ...base.llm.nvidia, ...(overrideLlm.nvidia || {}) },
    },
  };
}
