import { apiUrl, isNativePlatform } from './serverSettings';
import { isNewerVersion, parseVersion, updateFromGitHubRelease } from './versioning';
import pkg from '../../package.json';

/**
 * Update detection + notification.
 *
 * Sources (first hit wins):
 *  1. The configured server's GET /api/version (APP_LATEST_VERSION /
 *     APP_DOWNLOAD_URL overrides, when that server has them set).
 *  2. The newest GitHub release (tag apk-vX.Y.Z.N, .apk asset) — this is
 *     what the APK CI publishes on every push, so updates light up
 *     automatically, no server required.
 *
 * When a newer build exists we (a) show an in-app notification banner and
 * (b) on Android post a real system notification via Capacitor Local
 * Notifications. Tapping either opens the APK download (redirect).
 */

export const CURRENT_VERSION =
  (() => {
    try {
      return import.meta.env?.VITE_APP_VERSION || '';
    } catch {
      return '';
    }
  })() || pkg.version || '0.0.0';

export const GITHUB_RELEASES_API =
  'https://api.github.com/repos/rawatriya7514-lab/artraw-studio/releases?per_page=5';

const DISMISSED_KEY = 'artraw.dismissedUpdateVersion';
const NOTIFIED_KEY = 'artraw.notifiedUpdateVersion';
export const UPDATE_NOTIFICATION_ID = 42001;

const memory = new Map();
function storageGet(key) {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch { /* fall through */ }
  return memory.has(key) ? memory.get(key) : null;
}
function storageSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return;
    }
  } catch { /* fall through */ }
  if (value === null) memory.delete(key);
  else memory.set(key, value);
}

export const getDismissedUpdateVersion = () => storageGet(DISMISSED_KEY);
export function dismissUpdateVersion(version) {
  if (version) storageSet(DISMISSED_KEY, String(version));
}

/** Latest published build from server overrides or GitHub. Never throws. */
export async function fetchLatestUpdate({ timeoutMs = 6000 } = {}) {
  const signal = AbortSignal.timeout?.(timeoutMs);
  // 1) Configured server overrides.
  const versionUrl = apiUrl('/api/version');
  if (versionUrl) {
    try {
      const res = await fetch(versionUrl, { signal });
      if (res.ok) {
        const body = await res.json();
        if (body.latestVersion && (body.downloadUrl || body.releaseUrl)) {
          return {
            version: parseVersion(body.latestVersion).join('.'),
            downloadUrl: body.downloadUrl || body.releaseUrl,
            releaseUrl: body.releaseUrl || body.downloadUrl,
            name: `ARTRAW Studio v${body.latestVersion}`,
            source: 'server',
          };
        }
      }
    } catch { /* fall through to GitHub */ }
  }
  // 2) Newest GitHub release (includes prereleases — the APK CI publishes
  //    every build as one, so /releases/latest would miss them).
  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      signal,
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const releases = await res.json();
    if (!Array.isArray(releases)) return null;
    for (const release of releases) {
      const update = updateFromGitHubRelease(release);
      if (update) return { ...update, source: 'github' };
    }
  } catch { /* offline etc. */ }
  return null;
}

/** Returns the update info when a strictly newer build exists, else null. */
export async function checkForUpdate(options) {
  const latest = await fetchLatestUpdate(options);
  if (!latest) return null;
  if (!isNewerVersion(latest.version, CURRENT_VERSION)) return null;
  return { ...latest, currentVersion: CURRENT_VERSION };
}

/** Open the download (system browser on native, new tab on web). */
export async function openUpdateDownload(update) {
  const url = update?.downloadUrl || update?.releaseUrl;
  if (!url) return false;
  if (isNativePlatform()) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return true;
    } catch { /* fall through */ }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

let notificationListenerRegistered = false;

/**
 * Post a real Android system notification for the update (once per
 * version). Tapping it redirects straight to the APK download.
 * No-op on web — the in-app banner covers that case.
 */
export async function notifyUpdateAvailable(update) {
  if (!update?.version || !isNativePlatform()) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    // Register the tap handler every session first — a notification posted
    // by a previous session still needs its tap to redirect to the download.
    if (!notificationListenerRegistered) {
      notificationListenerRegistered = true;
      await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const url = action?.notification?.extra?.url;
        if (url) openUpdateDownload({ downloadUrl: url });
      });
    }
    if (storageGet(NOTIFIED_KEY) === String(update.version)) return false;
    let permissions = await LocalNotifications.checkPermissions();
    if (permissions.display !== 'granted') {
      permissions = await LocalNotifications.requestPermissions();
    }
    if (permissions.display !== 'granted') return false;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: UPDATE_NOTIFICATION_ID,
          title: 'ARTRAW Studio update available',
          body: `Version ${update.version} is ready — tap to download the new APK.`,
          schedule: { at: new Date(Date.now() + 1500) },
          smallIcon: 'ic_launcher',
          extra: { url: update.downloadUrl || update.releaseUrl, version: update.version },
        },
      ],
    });
    storageSet(NOTIFIED_KEY, String(update.version));
    return true;
  } catch {
    return false;
  }
}

/** One-shot: check → remember dismissal → banner data + system notification. */
export async function runUpdateCheck() {
  const update = await checkForUpdate();
  if (!update) return null;
  if (getDismissedUpdateVersion() === String(update.version)) return update;
  await notifyUpdateAvailable(update);
  return update;
}
