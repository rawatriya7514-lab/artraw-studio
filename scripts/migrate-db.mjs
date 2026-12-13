#!/usr/bin/env node
/**
 * Database migration + optional seed for the Artraw Studio SQLite store.
 *
 *   node scripts/migrate-db.mjs            # apply pending migrations
 *   node scripts/migrate-db.mjs --seed     # ...and ensure the local user
 *
 * DATABASE_PATH / DATA_DIR / STORAGE_DRIVER are honoured via server/config.js.
 * On a standard Linux/macOS host the same SQL can be applied with
 * `prisma migrate deploy`; this script exists because the Prisma migrate
 * engine binary cannot run on Termux/Android (glibc mismatch).
 */
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { runMigrations, closeDb, getDb } from '../server/lib/db.js';

const config = loadConfig();
const applied = runMigrations(config.databasePath, config.migrationsDir);
console.log(
  applied.length
    ? `[artraw-db] applied: ${applied.join(', ')}`
    : '[artraw-db] already up to date',
);
console.log(`[artraw-db] database: ${config.databasePath}`);

if (process.argv.includes('--seed')) {
  const db = getDb(config);
  const user = await db.user.upsert({
    where: { username: 'local-user' },
    update: {},
    create: { username: 'local-user', email: null },
  });
  console.log(`[artraw-db] local user ready: #${user.id} ${user.username}`);
  await closeDb(config.databasePath);
}
console.log(path.basename(config.databasePath));
