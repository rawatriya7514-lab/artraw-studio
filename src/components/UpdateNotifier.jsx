import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import {
  dismissUpdateVersion,
  getDismissedUpdateVersion,
  openUpdateDownload,
  runUpdateCheck,
} from '../lib/updateCheck';

/**
 * Update notification surface:
 *  - checks for a newer build on launch, on window focus, and every
 *    30 minutes while open (throttled to 10 min between focus checks);
 *  - shows an in-app banner — tapping "Update" (or the banner itself)
 *    redirects to the APK download;
 *  - runUpdateCheck also posts an Android system notification whose tap
 *    lands on the same download (see src/lib/updateCheck.js).
 * Dismissing is remembered per version.
 */
export function UpdateNotifier() {
  const [update, setUpdate] = useState(null);
  const lastCheckRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const check = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckRef.current < 10 * 60 * 1000) return;
      lastCheckRef.current = now;
      const found = await runUpdateCheck().catch(() => null);
      if (cancelled || !found) return;
      if (getDismissedUpdateVersion() === String(found.version)) {
        setUpdate(null);
        return;
      }
      setUpdate(found);
    };

    check(true);
    const interval = setInterval(() => check(true), 30 * 60 * 1000);
    const onFocus = () => check(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check(false);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!update) return null;

  const handleUpdate = () => {
    openUpdateDownload(update);
  };
  const handleDismiss = () => {
    dismissUpdateVersion(update.version);
    setUpdate(null);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-3 z-[80] mx-auto w-auto max-w-md animate-scale-in sm:inset-x-auto sm:right-4 sm:bottom-4 sm:mx-0 sm:w-[360px]"
    >
      <div className="overflow-hidden rounded-2xl border border-accent/35 bg-ink-900/95 shadow-2xl backdrop-blur-xl">
        <div className="h-[3px] bg-gradient-to-r from-accent via-accent-400 to-mint" />
        <button
          type="button"
          onClick={handleUpdate}
          title={`Download ARTRAW Studio v${update.version}`}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-ink-950 shadow-glow-sm">
            <ArrowDownToLine size={18} strokeWidth={2.5} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-bold leading-tight text-white">
              Update available — v{update.version}
            </span>
            <span className="mt-0.5 block text-[10.5px] leading-snug text-white/45">
              You're on v{update.currentVersion} — tap to download the new APK.
            </span>
          </span>
          <span className="shrink-0 rounded-lg bg-accent px-2.5 py-1.5 text-[10px] font-bold text-ink-950">
            Update
          </span>
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={`Dismiss update v${update.version}`}
          className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md text-white/35 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}
