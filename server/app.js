import express from 'express';
import cors from 'cors';
import multer from 'multer';
import crypto from 'node:crypto';
import { HttpError } from './lib/errors.js';
import { ensureDirs } from './lib/files.js';
import { configuredProviders } from './lib/llm.js';
import { audioRouter } from './routes/audio.js';
import { projectsRouter } from './routes/projects.js';
import { agentRouter } from './routes/agent.js';
import { dbRouter } from './routes/db.js';
import { authRouter } from './routes/auth.js';
import { versionRouter } from './routes/version.js';
import { createMcpHttpRouter } from './mcp/server.js';

function originAllowed(origin, config) {
  if (!origin) return true; // curl, server-to-server, same-origin
  if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) return true;
  // Dev servers, plus the Capacitor WebView origin of the Android APK
  // (https://localhost) so the standalone app can talk to a Termux-local
  // (http://localhost:3000) or LAN API server it was pointed at in Settings.
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    || origin === 'capacitor://localhost'
    || origin === 'http://localhost') {
    return true;
  }
  return false;
}

export async function createApp(config) {
  await ensureDirs(config);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.config = config;

  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(
    cors({
      origin(origin, callback) {
        if (originAllowed(origin, config)) return callback(null, true);
        return callback(new HttpError(403, 'CORS_FORBIDDEN', 'Origin is not allowed.'));
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Range', 'Authorization'],
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
    }),
  );

  app.use(express.json({ limit: `${Math.min(config.maxProjectMb + 1, 16)}mb` }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'artraw-studio-api',
      uptime: Math.round(process.uptime()),
      storage: config.storageDriver === 'sqlite' ? 'sqlite' : 'local',
      database: {
        driver: config.storageDriver,
        engine: 'sqlite',
        orm: 'prisma',
        relationalApi: '/api/db',
      },
      analysis: { engine: 'ffmpeg + js-dsp', bpm: true, key: true },
      limits: {
        uploadMb: config.maxUploadMb,
        projectMb: config.maxProjectMb,
        uploadsPerMinute: config.uploadRateLimit,
        agentPerMinute: config.agentRateLimit,
      },
      ai: {
        configured: configuredProviders(config).map((provider) => provider.name),
        preference: config.llm.provider,
        rulesFallback: true,
      },
      auth: {
        googleEnabled: Boolean(config.auth?.googleClientId),
        session: 'Bearer JWT (30d)',
      },
      updates: { endpoint: '/api/version', githubReleases: true },
      mcp: {
        enabled: config.mcp?.enabled !== false,
        server: 'artraw-studio',
        transports: ['stdio (npm run mcp)', 'SSE /mcp/sse + /mcp/messages', 'Streamable HTTP /mcp'],
        resources: ['daw://projects', 'daw://project/{id}/state'],
      },
    });
  });

  app.use(
    '/media',
    express.static(config.uploadsDir, {
      dotfiles: 'deny',
      index: false,
      fallthrough: false,
      maxAge: '1h',
      setHeaders(res) {
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=3600');
      },
    }),
  );

  app.use('/api/audio', audioRouter(config));
  app.use('/api/projects', projectsRouter(config));
  app.use('/api/agent', agentRouter(config));
  app.use('/api/db', dbRouter(config));
  app.use('/api/auth', authRouter(config));
  app.use('/api/version', versionRouter(config));

  // Model Context Protocol: SSE (/mcp/sse + /mcp/messages) and Streamable
  // HTTP (/mcp) transports for external AI agents. Disable with MCP_ENABLED=false.
  if (config.mcp?.enabled !== false) {
    app.use('/mcp', createMcpHttpRouter(config));
  }

  app.use('/api', (_req, _res, next) => {
    next(new HttpError(404, 'NOT_FOUND', 'API route not found.'));
  });

  app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    let status = error.status || 500;
    let code = error.code || 'INTERNAL_ERROR';
    let message = error.message || 'Internal server error.';

    if (error instanceof multer.MulterError) {
      status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      code = error.code === 'LIMIT_FILE_SIZE' ? 'PAYLOAD_TOO_LARGE' : 'UPLOAD_ERROR';
      message =
        error.code === 'LIMIT_FILE_SIZE'
          ? `Upload exceeds the ${config.maxUploadMb} MB limit.`
          : error.message;
    } else if (error.type === 'entity.too.large') {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'JSON body is too large.';
    } else if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Request body must be valid JSON.';
    } else if (status === 404 && code === 'ENOENT') {
      code = 'NOT_FOUND';
      message = 'Not found.';
    }

    if (status >= 500) {
      console.error(`[${req.id}] ${req.method} ${req.originalUrl}`, error);
      if (config.env === 'production') message = 'Internal server error.';
    }

    res.status(status).json({
      error: {
        code,
        message,
        ...(error.details && config.env !== 'production' ? { details: error.details } : {}),
        requestId: req.id,
      },
    });
  });

  return app;
}
