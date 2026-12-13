#!/usr/bin/env node
/** Regenerates the Prisma client into server/generated/prisma-js.
 *  Runs on install (postinstall); safe to re-run any time with npm run db:generate.
 *  Uses the JS CLI entry directly so it works on Termux (no shebang resolution). */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
if (!fs.existsSync(cli)) {
  console.warn('[artraw-db] prisma CLI not installed; skipping client generation (npm install -D prisma).');
  process.exit(0);
}
const result = spawnSync(process.execPath, [cli, 'generate', '--schema', path.join(root, 'prisma', 'schema.prisma')], {
  stdio: 'inherit',
  cwd: root,
});
if (result.status !== 0) {
  console.warn('[artraw-db] Prisma client generation failed; run `npm run db:generate` manually.');
  process.exit(0); // never break `npm install` for a codegen step
}
