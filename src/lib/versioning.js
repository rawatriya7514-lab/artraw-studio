/**
 * Version parsing/comparison for update checks.
 * Versions look like "1.0.0" (package.json), "1.0.0.6" (APK build-stamp
 * from the CI workflow) or tags like "apk-v1.0.0.6" / "v1.2.3".
 */

export function parseVersion(value) {
  const text = String(value ?? '');
  const match = text.match(/(\d+(?:\.\d+)+)/);
  if (!match) {
    const single = text.match(/(\d+)/);
    return single ? [Number(single[1])] : [0];
  }
  return match[1].split('.').map((part) => Number.parseInt(part, 10) || 0);
}

/** -1 / 0 / 1 — compares segment-wise, missing segments count as 0. */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export const isNewerVersion = (latest, current) => compareVersions(latest, current) > 0;

/** Normalize a GitHub release object into { version, downloadUrl, releaseUrl, name }. */
export function updateFromGitHubRelease(release) {
  if (!release) return null;
  const versionMatch = String(release.tag_name || '').match(/(\d+(?:\.\d+)+)/);
  if (!versionMatch) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const apk = assets.find((asset) => /\.apk$/i.test(asset.name || ''));
  return {
    version: versionMatch[1],
    tag: release.tag_name,
    name: release.name || release.tag_name,
    downloadUrl: apk?.browser_download_url || release.html_url || null,
    releaseUrl: release.html_url || null,
    publishedAt: release.published_at || null,
  };
}
