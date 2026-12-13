import { badRequest, HttpError, notFound, tooLarge } from './errors.js';
import { getDb } from './db.js';
import {
  dbRowToProject,
  dbRowToSnapshot,
  serializeProject,
  snapshotToProject,
} from './snapshot.js';

export const formatDbProjectId = (id) => `prj-${id}`;

export function parseDbProjectId(value) {
  const match = /^prj-(\d+)$/.exec(String(value || '')) || /^(\d+)$/.exec(String(value || ''));
  if (!match) throw badRequest('Invalid project id (expected prj-<number>).');
  return Number(match[1]);
}

const iso = (date) => (date instanceof Date ? date.toISOString() : date);

export function projectDocument(row) {
  return {
    id: formatDbProjectId(row.id),
    name: row.title,
    userId: row.userId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    project: dbRowToProject(row),
  };
}

export function projectMeta(row) {
  const trackCount = row._count?.tracks ?? row.tracks?.length ?? 0;
  const clipCount =
    row._count?.clips ??
    (row.tracks || []).reduce(
      (sum, t) => sum + (t._count?.clips ?? t.clips?.length ?? 0),
      0,
    );
  return {
    id: formatDbProjectId(row.id),
    name: row.title,
    userId: row.userId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    bpm: row.bpm,
    timeSignature: row.timeSignature,
    trackCount,
    clipCount,
  };
}

export function mapDbError(error) {
  if (error instanceof HttpError) return error;
  if (error?.code === 'P2002') return new HttpError(409, 'CONFLICT', 'A record with that value already exists.');
  if (error?.code === 'P2025') return notFound('Record not found.');
  if (error?.code === 'P2003') return new HttpError(409, 'CONFLICT', 'Referenced record does not exist.');
  // The node:sqlite driver adapter surfaces raw SQLite errors instead of
  // Prisma's P20xx codes, so fall back to the message text.
  const message = String(error?.message || '');
  if (/UNIQUE constraint failed/i.test(message)) {
    return new HttpError(409, 'CONFLICT', 'A record with that value already exists.');
  }
  if (/FOREIGN KEY constraint failed/i.test(message)) {
    return new HttpError(409, 'CONFLICT', 'Referenced record does not exist.');
  }
  if (/NOT NULL constraint failed/i.test(message)) return badRequest('A required field is missing.');
  return error;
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
  if (Buffer.byteLength(JSON.stringify(project)) > config.maxProjectMb * 1024 * 1024) {
    throw tooLarge(`Project JSON exceeds ${config.maxProjectMb} MB.`);
  }
  return project;
}

const cleanText = (value, fallback, max = 200) =>
  String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max) || fallback;

const trackCreate = (snapshotTrack, clips) => ({
  clientId: snapshotTrack.clientId,
  name: snapshotTrack.name,
  type: snapshotTrack.type,
  orderIndex: snapshotTrack.orderIndex,
  volume: snapshotTrack.volume,
  pan: snapshotTrack.pan,
  isMuted: snapshotTrack.muted,
  isSolo: snapshotTrack.solo,
  isArmed: snapshotTrack.armed,
  color: snapshotTrack.color,
  fxChainJson: JSON.stringify(snapshotTrack.fx),
  clips: {
    create: clips
      .filter((c) => c.trackClientId === snapshotTrack.clientId)
      .map((c) => ({
        clientId: c.clientId,
        name: c.name,
        fileUrl: c.fileUrl,
        kind: c.kind,
        seed: c.seed,
        sourceBpm: c.sourceBpm,
        startTimeSeconds: c.startSeconds,
        offsetSeconds: c.offsetSeconds,
        durationSeconds: c.durationSeconds,
        startBeats: c.startBeats,
        lengthBeats: c.lengthBeats,
        offsetBeats: c.offsetBeats,
        sourceLengthBeats: c.sourceLengthBeats,
        waveformPeaksJson: c.peaks ? JSON.stringify(c.peaks) : null,
      })),
  },
});

const projectInclude = {
  tracks: { orderBy: { orderIndex: 'asc' }, include: { clips: { orderBy: { startBeats: 'asc' } } } },
};

// ——— Users ———

export async function createUser(config, { username, email } = {}) {
  const db = getDb(config);
  const cleanUsername = cleanText(username, '', 60);
  if (!cleanUsername) throw badRequest('`username` is required.');
  const cleanEmail = email ? cleanText(email, null, 200) : null;
  if (cleanEmail && !/^[^@\s]+@[^@\s]+$/.test(cleanEmail)) throw badRequest('Invalid email address.');
  try {
    return await db.user.create({ data: { username: cleanUsername, email: cleanEmail } });
  } catch (error) {
    throw mapDbError(error);
  }
}

export async function listUsers(config) {
  return getDb(config).user.findMany({ orderBy: { id: 'asc' } });
}

/** Singleton used by the legacy file-style /api/projects routes in sqlite mode. */
export async function ensureLocalUser(config) {
  const db = getDb(config);
  const existing = await db.user.findUnique({ where: { username: 'local-user' } });
  if (existing) return existing;
  return db.user.create({ data: { username: 'local-user', email: null } });
}

// ——— Projects ———

export async function createProjectRecord(config, { name, title, project, userId } = {}) {
  assertProject(project, config);
  const db = getDb(config);
  const ownerId = userId ? Number(userId) : (await ensureLocalUser(config)).id;
  if (!Number.isInteger(ownerId) || ownerId <= 0) throw badRequest('Invalid `userId`.');
  const snapshot = serializeProject(project, { title: cleanText(title || name, 'Untitled Project'), userId: ownerId });
  try {
    return await db.project.create({
      data: {
        userId: ownerId,
        title: snapshot.title,
        bpm: snapshot.bpm,
        timeSignature: snapshot.timeSignature,
        masterVolume: snapshot.masterVolume,
        snapshotJson: JSON.stringify(snapshot),
        tracks: { create: snapshot.tracks.map((t) => trackCreate(t, snapshot.clips)) },
      },
      include: projectInclude,
    });
  } catch (error) {
    throw mapDbError(error);
  }
}

export async function getProjectRecord(config, id) {
  const dbId = parseDbProjectId(id);
  const row = await getDb(config).project.findUnique({ where: { id: dbId }, include: projectInclude });
  if (!row) throw notFound('Project not found.');
  return row;
}

export async function listProjectRecords(config, { userId } = {}) {
  return getDb(config).project.findMany({
    where: userId ? { userId: Number(userId) } : undefined,
    orderBy: { updatedAt: 'desc' },
    include: {
      _count: { select: { tracks: true, agentHistory: true } },
      tracks: { select: { _count: { select: { clips: true } } } },
    },
  });
}

export async function saveProjectRecord(config, id, { name, title, project, userId } = {}) {
  const dbId = parseDbProjectId(id);
  const db = getDb(config);
  if (project !== undefined) assertProject(project, config);
  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.project.findUnique({ where: { id: dbId } });
      if (!current) throw notFound('Project not found.');
      const nextTitle = cleanText(title ?? name, current.title);
      if (project === undefined) {
        return tx.project.update({
          where: { id: dbId },
          data: { title: nextTitle, ...(userId ? { userId: Number(userId) } : {}) },
          include: projectInclude,
        });
      }
      const snapshot = serializeProject(project, {
        title: nextTitle,
        userId: userId ? Number(userId) : current.userId,
      });
      // Replace child rows wholesale; FK cascade is also on, this is belt+braces
      // for connections where PRAGMA foreign_keys is off.
      await tx.audioClip.deleteMany({ where: { track: { projectId: dbId } } });
      await tx.track.deleteMany({ where: { projectId: dbId } });
      for (const track of snapshot.tracks) {
        await tx.track.create({ data: { projectId: dbId, ...trackCreate(track, snapshot.clips) } });
      }
      return tx.project.update({
        where: { id: dbId },
        data: {
          title: snapshot.title,
          bpm: snapshot.bpm,
          timeSignature: snapshot.timeSignature,
          masterVolume: snapshot.masterVolume,
          snapshotJson: JSON.stringify(snapshot),
          ...(userId ? { userId: Number(userId) } : {}),
        },
        include: projectInclude,
      });
    });
  } catch (error) {
    throw mapDbError(error);
  }
}

export async function deleteProjectRecord(config, id) {
  const dbId = parseDbProjectId(id);
  const db = getDb(config);
  try {
    await db.$transaction(async (tx) => {
      const current = await tx.project.findUnique({ where: { id: dbId } });
      if (!current) throw notFound('Project not found.');
      await tx.agentHistory.deleteMany({ where: { projectId: dbId } });
      await tx.audioClip.deleteMany({ where: { track: { projectId: dbId } } });
      await tx.track.deleteMany({ where: { projectId: dbId } });
      await tx.project.delete({ where: { id: dbId } });
    });
  } catch (error) {
    throw mapDbError(error);
  }
  return true;
}

// ——— Agent history / undo ———

export async function recordAgentHistory(config, projectId, { prompt, actions = [], beforeProject, afterProject } = {}) {
  const dbId = parseDbProjectId(projectId);
  if (!prompt || !String(prompt).trim()) throw badRequest('`prompt` is required.');
  const db = getDb(config);
  try {
    return await db.agentHistory.create({
      data: {
        projectId: dbId,
        userPrompt: String(prompt).slice(0, 2000),
        agentActionsJson: JSON.stringify(actions),
        beforeSnapshotJson: beforeProject ? JSON.stringify(serializeProject(beforeProject)) : null,
        afterSnapshotJson: afterProject ? JSON.stringify(serializeProject(afterProject)) : null,
      },
    });
  } catch (error) {
    throw mapDbError(error);
  }
}

export function historyView(row) {
  let actions = [];
  try {
    actions = JSON.parse(row.agentActionsJson || '[]');
  } catch {
    actions = [];
  }
  return {
    id: row.id,
    projectId: formatDbProjectId(row.projectId),
    prompt: row.userPrompt,
    actions,
    hasBeforeSnapshot: Boolean(row.beforeSnapshotJson),
    hasAfterSnapshot: Boolean(row.afterSnapshotJson),
    timestamp: iso(row.timestamp),
  };
}

export async function listAgentHistory(config, projectId) {
  const dbId = parseDbProjectId(projectId);
  const rows = await getDb(config).agentHistory.findMany({
    where: { projectId: dbId },
    orderBy: { timestamp: 'desc' },
  });
  return rows.map(historyView);
}

/**
 * Undo = restore the pre-edit snapshot stored with the history entry, then
 * record a compensating entry so the undo itself is visible/traceable.
 */
export async function undoAgentHistory(config, projectId, historyId) {
  const dbId = parseDbProjectId(projectId);
  const db = getDb(config);
  const entry = await db.agentHistory.findUnique({ where: { id: Number(historyId) } });
  if (!entry || entry.projectId !== dbId) throw notFound('Agent history entry not found.');
  if (!entry.beforeSnapshotJson) {
    throw new HttpError(409, 'NOTHING_TO_UNDO', 'This history entry has no before-snapshot to restore.');
  }
  const restored = snapshotToProject(JSON.parse(entry.beforeSnapshotJson));
  const currentRow = await getProjectRecord(config, dbId);
  const currentProject = dbRowToProject(currentRow);
  const saved = await saveProjectRecord(config, dbId, { project: restored });
  await recordAgentHistory(config, dbId, {
    prompt: `Undo: ${entry.userPrompt}`,
    actions: [{ type: 'undo_agent_history', historyId: entry.id }],
    beforeProject: currentProject,
    afterProject: restored,
  }).catch(() => {});
  return { project: dbRowToProject(saved), history: historyView(entry) };
}

export { dbRowToSnapshot, snapshotToProject };
