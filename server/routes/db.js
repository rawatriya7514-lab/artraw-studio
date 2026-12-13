import express from 'express';
import { badRequest } from '../lib/errors.js';
import { getDb, runMigrations } from '../lib/db.js';
import {
  createProjectRecord,
  createUser,
  deleteProjectRecord,
  getProjectRecord,
  historyView,
  listAgentHistory,
  listProjectRecords,
  listUsers,
  parseDbProjectId,
  projectDocument,
  projectMeta,
  recordAgentHistory,
  saveProjectRecord,
  undoAgentHistory,
} from '../lib/dbProjects.js';
import { dbRowToSnapshot } from '../lib/snapshot.js';

const publicUser = (user) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt,
});

/**
 * Relational (SQLite/Prisma) API under /api/db. The legacy file-backed
 * routes stay at /api/projects; with STORAGE_DRIVER=sqlite they are served
 * from the same tables, and this router adds users + agent history.
 */
export function dbRouter(config) {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    const db = getDb(config); // lazily migrates a fresh file
    const [users, projects, tracks, clips, agentHistory] = await Promise.all([
      db.user.count(),
      db.project.count(),
      db.track.count(),
      db.audioClip.count(),
      db.agentHistory.count(),
    ]);
    res.json({
      driver: 'sqlite',
      provider: 'prisma',
      migrated: true,
      storageDriver: config.storageDriver,
      counts: { users, projects, tracks, clips, agentHistory },
    });
  });

  // Re-apply pending migrations (idempotent; useful after pulling new code).
  router.post('/migrate', (_req, res) => {
    const applied = runMigrations(config.databasePath, config.migrationsDir);
    res.json({ applied });
  });

  router.post('/users', async (req, res) => {
    const user = await createUser(config, req.body || {});
    res.status(201).json(publicUser(user));
  });

  router.get('/users', async (_req, res) => {
    res.json({ users: (await listUsers(config)).map(publicUser) });
  });

  router.get('/users/:id/projects', async (req, res) => {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) throw badRequest('Invalid user id.');
    const rows = await listProjectRecords(config, { userId });
    res.json({ projects: rows.map(projectMeta) });
  });

  router.post('/projects', async (req, res) => {
    const { name, title, project, userId } = req.body || {};
    if (!project) throw badRequest('`project` is required.');
    const row = await createProjectRecord(config, { name, title, project, userId });
    res.status(201).location(`/api/db/projects/prj-${row.id}`).json(projectDocument(row));
  });

  router.get('/projects', async (req, res) => {
    const rows = await listProjectRecords(config, {
      userId: req.query.userId ? Number(req.query.userId) : undefined,
    });
    res.json({ projects: rows.map(projectMeta) });
  });

  router.get('/projects/:id', async (req, res) => {
    res.json(projectDocument(await getProjectRecord(config, req.params.id)));
  });

  // The whole DAW project as one JSON snapshot object.
  router.get('/projects/:id/snapshot', async (req, res) => {
    res.json(dbRowToSnapshot(await getProjectRecord(config, req.params.id)));
  });

  router.put('/projects/:id', async (req, res) => {
    const { name, title, project, userId } = req.body || {};
    if (name === undefined && title === undefined && project === undefined && userId === undefined) {
      throw badRequest('Provide `title` and/or `project` to save.');
    }
    const row = await saveProjectRecord(config, req.params.id, { name, title, project, userId });
    res.json(projectDocument(row));
  });

  router.delete('/projects/:id', async (req, res) => {
    await deleteProjectRecord(config, req.params.id);
    res.status(204).end();
  });

  router.post('/projects/:id/agent-history', async (req, res) => {
    const { prompt, actions, beforeProject, afterProject } = req.body || {};
    const row = parseDbProjectId(req.params.id);
    // Validate the project exists first for a clean 404.
    await getProjectRecord(config, row);
    const entry = await recordAgentHistory(config, row, { prompt, actions, beforeProject, afterProject });
    res.status(201).json(historyView(entry));
  });

  router.get('/projects/:id/agent-history', async (req, res) => {
    await getProjectRecord(config, req.params.id);
    res.json({ history: await listAgentHistory(config, req.params.id) });
  });

  router.post('/projects/:id/agent-history/:historyId/undo', async (req, res) => {
    const { project, history } = await undoAgentHistory(config, req.params.id, req.params.historyId);
    res.json({ project, undone: history });
  });

  return router;
}
