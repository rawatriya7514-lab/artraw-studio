import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function packageVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * GET /api/version — what the update notifier compares against.
 * Env overrides (APP_LATEST_VERSION / APP_DOWNLOAD_URL / APP_RELEASE_URL)
 * win; otherwise the newest GitHub release is the source of newer builds.
 */
export function versionRouter(config) {
  const router = express.Router();

  router.get('/', (_req, res) => {
    res.json({
      currentPackageVersion: packageVersion(),
      latestVersion: config.app?.latestVersion || null,
      downloadUrl: config.app?.downloadUrl || null,
      releaseUrl:
        config.app?.releaseUrl ||
        'https://github.com/rawatriya7514-lab/artraw-studio/releases',
      releasesApi: 'https://api.github.com/repos/rawatriya7514-lab/artraw-studio/releases?per_page=5',
    });
  });

  return router;
}
