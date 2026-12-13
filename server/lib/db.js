import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaNodeSQLite } from 'prisma-adapter-node-sqlite';
import { PrismaClient } from '../generated/prisma-js/index.js';
import { unavailable } from './errors.js';

const serverRoot = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(serverRoot, '..', '..', 'prisma', 'migrations');

const clients = new Map();

const migrationFiles = (migrationsDir) =>
  fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      sql: fs.readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8'),
    }))
    .filter((migration) => migration.sql.trim());

/**
 * Applies every pending migration in prisma/migrations/<name>/migration.sql
 * exactly once (tracked in _artraw_migrations). This is the migration script
 * for Termux/Android, where the Prisma migrate engine binary (glibc) cannot
 * run; on standard Linux/macOS `prisma migrate deploy` applies the same SQL.
 */
export function runMigrations(databasePath, migrationsDir = MIGRATIONS_DIR) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    // Pre-rename databases tracked migrations in _cadence_migrations; carry
    // that history over so applied migrations are not re-run.
    const tables = new Set(
      db
        .prepare(`SELECT "name" FROM "sqlite_master" WHERE "type" = 'table'`)
        .all()
        .map((row) => row.name),
    );
    if (tables.has('_cadence_migrations') && !tables.has('_artraw_migrations')) {
      db.exec('ALTER TABLE "_cadence_migrations" RENAME TO "_artraw_migrations";');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS "_artraw_migrations" (
        "name" TEXT PRIMARY KEY,
        "applied_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    const applied = new Set(
      db.prepare('SELECT "name" FROM "_artraw_migrations"').all().map((row) => row.name),
    );
    const pending = migrationFiles(migrationsDir).filter((m) => !applied.has(m.name));
    for (const migration of pending) {
      db.exec('BEGIN IMMEDIATE;');
      try {
        db.exec(migration.sql);
        db.prepare('INSERT INTO "_artraw_migrations" ("name") VALUES (?)').run(migration.name);
        db.exec('COMMIT;');
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }
    }
    return pending.map((m) => m.name);
  } finally {
    db.close();
  }
}

/** Lazily creates (and migrates) the Prisma client for a database path. */
export function getDb(config) {
  const databasePath = config.databasePath;
  if (!databasePath) throw unavailable('No database path configured (DATABASE_PATH).');
  const existing = clients.get(databasePath);
  if (existing) return existing;

  try {
    runMigrations(databasePath, config.migrationsDir);
  } catch (error) {
    throw unavailable(`Database migration failed: ${error.message}`);
  }

  const adapter = new PrismaNodeSQLite({ url: `file:${databasePath}` });
  const prisma = new PrismaClient({ adapter });
  // Single underlying connection: set pragmas once so FK cascades + WAL apply.
  Promise.all([
    prisma.$executeRawUnsafe('PRAGMA journal_mode=WAL;'),
    prisma.$executeRawUnsafe('PRAGMA foreign_keys=ON;'),
  ]).catch(() => {});

  clients.set(databasePath, prisma);
  return prisma;
}

export async function closeDb(databasePath) {
  const targets = databasePath
    ? [clients.get(databasePath)].filter(Boolean)
    : [...clients.values()];
  if (databasePath) clients.delete(databasePath);
  else clients.clear();
  await Promise.all(targets.map((c) => c.$disconnect().catch(() => {})));
}
