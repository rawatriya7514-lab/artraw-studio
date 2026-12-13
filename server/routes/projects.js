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

export function projectsRouter(config) {
  const router = express.Router();

  router.get('/', async (_req, res) => {
    res.json({ projects: await listProjects(config) });
  });

  router.post('/', async (req, res) => {
    const { name, project } = req.body || {};
    if (!project) throw badRequest('`project` is required.');
    const doc = await createProject(config, { name, project });
    res.status(201).location(`/api/projects/${doc.id}`).json(doc);
  });

  router.get('/:id', async (req, res) => {
    assertProjectId(req.params.id);
    res.json(await getProject(config, req.params.id));
  });

  router.put('/:id', async (req, res) => {
    assertProjectId(req.params.id);
    const { name, project } = req.body || {};
    if (name === undefined && project === undefined) {
      throw badRequest('Provide `name` and/or `project` to save.');
    }
    const doc = await saveProject(config, req.params.id, { name, project });
    res.json(doc);
  });

  router.delete('/:id', async (req, res) => {
    assertProjectId(req.params.id);
    await deleteProject(config, req.params.id);
    res.status(204).end();
  });

  // Small convenience endpoint for autosave UIs that only need the metadata.
  router.get('/:id/meta', async (req, res) => {
    assertProjectId(req.params.id);
    res.json(documentMeta(await getProject(config, req.params.id)));
  });

  return router;
}
