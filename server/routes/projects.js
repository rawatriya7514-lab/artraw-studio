import express from 'express';
import { badRequest } from '../lib/errors.js';
import {
  assertProjectId,
  createProject,
  deleteProject,
  documentMeta,
  getProject,
  listProjects,
  saveProject,
} from '../lib/projects.js';
import {
  createProjectRecord,
  deleteProjectRecord,
  getProjectRecord,
  listProjectRecords,
  projectDocument,
  projectMeta,
  saveProjectRecord,
} from '../lib/dbProjects.js';

export function projectsRouter(config) {
  const router = express.Router();
  const sqlite = config.storageDriver === 'sqlite';

  router.get('/', async (_req, res) => {
    if (sqlite) {
      const rows = await listProjectRecords(config);
      return res.json({ projects: rows.map(projectMeta) });
    }
    res.json({ projects: await listProjects(config) });
  });

  router.post('/', async (req, res) => {
    const { name, project } = req.body || {};
    if (!project) throw badRequest('`project` is required.');
    if (sqlite) {
      const row = await createProjectRecord(config, { name, project });
      const doc = projectDocument(row);
      return res.status(201).location(`/api/projects/${doc.id}`).json(doc);
    }
    const doc = await createProject(config, { name, project });
    res.status(201).location(`/api/projects/${doc.id}`).json(doc);
  });

  router.get('/:id', async (req, res) => {
    if (sqlite) return res.json(projectDocument(await getProjectRecord(config, req.params.id)));
    assertProjectId(req.params.id);
    res.json(await getProject(config, req.params.id));
  });

  router.put('/:id', async (req, res) => {
    const { name, project } = req.body || {};
    if (name === undefined && project === undefined) {
      throw badRequest('Provide `name` and/or `project` to save.');
    }
    if (sqlite) {
      const row = await saveProjectRecord(config, req.params.id, { name, project });
      return res.json(projectDocument(row));
    }
    assertProjectId(req.params.id);
    const doc = await saveProject(config, req.params.id, { name, project });
    res.json(doc);
  });

  router.delete('/:id', async (req, res) => {
    if (sqlite) {
      await deleteProjectRecord(config, req.params.id);
      return res.status(204).end();
    }
    assertProjectId(req.params.id);
    await deleteProject(config, req.params.id);
    res.status(204).end();
  });

  // Small convenience endpoint for autosave UIs that only need the metadata.
  router.get('/:id/meta', async (req, res) => {
    if (sqlite) return res.json(projectMeta(await getProjectRecord(config, req.params.id)));
    assertProjectId(req.params.id);
    res.json(documentMeta(await getProject(config, req.params.id)));
  });

  return router;
}
