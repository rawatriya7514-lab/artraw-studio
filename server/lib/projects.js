import fs from 'node:fs/promises';
import path from 'node:path';
import { badRequest, notFound, tooLarge } from './errors.js';
import { newId, readJson, writeJsonAtomic } from './files.js';

const ID_PATTERN = /^[a-z0-9-]{8,64}$/;
const MAX_NAME = 120;
const queues = new Map();

const withLock = async (id, task) => {
  const previous = queues.get(id) || Promise.resolve();
  const next = previous.then(task, task);
  queues.set(id, next.finally(() => queues.delete(id)));
  return next;
};

export function assertProjectId(id) {
  if (!ID_PATTERN.test(String(id || ''))) throw badRequest('Invalid project id.');
  return id;
}

function projectPath(config, id) {
  return path.join(config.projectsDir, `${assertProjectId(id)}.json`);
}

function cleanName(name) {
  return String(name || 'Untitled Project')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NAME) || 'Untitled Project';
}

function assertProject(project, config) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw badRequest('`project` must be a JSON object.');
  }
  if (project.tracks !== undefined && !Array.isArray(project.tracks)) {
    throw badRequest('`project.tracks` must be an array.');
  }
  if (project.clips !== undefined && !Array.isArray(project.clips)) {
    throw badRequest('`project.clips` must be an array.');
  }
  if ((project.tracks?.length || 0) > 128) throw badRequest('A project can contain at most 128 tracks.');
  if ((project.clips?.length || 0) > 5000) throw badRequest('A project can contain at most 5000 clips.');
  const bytes = Buffer.byteLength(JSON.stringify(project));
  if (bytes > config.maxProjectMb * 1024 * 1024) {
    throw tooLarge(`Project JSON exceeds ${config.maxProjectMb} MB.`);
  }
  return project;
}

function documentMeta(doc) {
  const transport = doc.project?.transport || {};
  return {
    id: doc.id,
    name: doc.name,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    bpm: Number(transport.bpm) || null,
    timeSignature: transport.timeSignature || null,
    trackCount: Array.isArray(doc.project?.tracks) ? doc.project.tracks.length : 0,
    clipCount: Array.isArray(doc.project?.clips) ? doc.project.clips.length : 0,
  };
}

export async function listProjects(config) {
  const entries = await fs.readdir(config.projectsDir, { withFileTypes: true }).catch(() => []);
  const documents = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map(async (entry) => {
        try {
          const doc = await readJson(path.join(config.projectsDir, entry.name));
          return doc && doc.id ? documentMeta(doc) : null;
        } catch {
          return null;
        }
      }),
  );
  return documents
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function createProject(config, { name, project } = {}) {
  assertProject(project, config);
  const now = new Date().toISOString();
  const doc = {
    id: newId('prj'),
    name: cleanName(name),
    createdAt: now,
    updatedAt: now,
    project,
  };
  await writeJsonAtomic(projectPath(config, doc.id), doc);
  return doc;
}

export async function getProject(config, id) {
  try {
    return await readJson(projectPath(config, id));
  } catch (error) {
    if (error.code === 'ENOENT') throw notFound('Project not found.');
    throw error;
  }
}

export async function saveProject(config, id, { name, project } = {}) {
  assertProjectId(id);
  return withLock(id, async () => {
    const current = await getProject(config, id);
    if (project !== undefined) assertProject(project, config);
    const doc = {
      ...current,
      name: name === undefined ? current.name : cleanName(name),
      updatedAt: new Date().toISOString(),
      project: project === undefined ? current.project : project,
    };
    await writeJsonAtomic(projectPath(config, id), doc);
    return doc;
  });
}

export async function deleteProject(config, id) {
  assertProjectId(id);
  const file = projectPath(config, id);
  try {
    await fs.unlink(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw notFound('Project not found.');
    throw error;
  }
  return true;
}

export { documentMeta };
