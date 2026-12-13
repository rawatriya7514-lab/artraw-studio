import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, ServerCog, ShieldCheck, X } from 'lucide-react';
import {
  AUTH_EVENT,
  fetchGoogleConfig,
  loginWithGoogleIdToken,
  renderGoogleButton,
  startNativeGoogleSignIn,
} from '../lib/auth';
import { isNativePlatform } from '../lib/serverSettings';
import { useDawStore } from '../store/useDawStore';
import { GoogleIcon } from './ui/GoogleIcon';

/**
 * Google login / sign-up dialog. Google handles both cases: the first
 * sign-in creates the Artraw account, later ones log back in — the
 * server (/api/auth/google) verifies the ID token and reports isNewUser.
 *
 * Web renders the official GIS button; the Android APK runs the OAuth
 * flow in the system browser and returns via the artrawstudio:// deep
 * link (see src/lib/auth.js). Both end in the same session.
 */
export function AuthModal({ open, onClose, onOpenServerSettings }) {
  const setEngineStatus = useDawStore((state) => state.setEngineStatus);
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const buttonRef = useRef(null);
  const native = isNativePlatform();

  const finish = useCallback(
    (session) => {
      const label = session?.user?.displayName || session?.user?.username || session?.user?.email || 'account';
      setEngineStatus(
        session?.isNewUser ? `Account created — welcome, ${label}!` : `Signed in as ${label}`,
        'ok',
      );
      onClose();
    },
    [onClose, setEngineStatus],
  );

  // Native deep-link login completes outside this component — close then.
  useEffect(() => {
    if (!open) return undefined;
    const onAuthChanged = (event) => {
      if (event.detail?.user) finish(event.detail);
    };
    window.addEventListener(AUTH_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_EVENT, onAuthChanged);
  }, [open, finish]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError('');
    setBusy(true);
    (async () => {
      try {
        const googleConfig = await fetchGoogleConfig();
        if (cancelled) return;
        setConfig(googleConfig);
        if (googleConfig.clientId && !native && buttonRef.current) {
          await renderGoogleButton(buttonRef.current, {
            clientId: googleConfig.clientId,
            onCredential: async (idToken) => {
              setBusy(true);
              setError('');
              try {
                finish(await loginWithGoogleIdToken(idToken));
              } catch (err) {
                setError(err?.message || 'Google sign-in failed. Please try again.');
              } finally {
                setBusy(false);
              }
            },
            onError: (err) => setError(err?.message || 'Google sign-in was cancelled.'),
          });
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Could not start Google sign-in.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, native, finish]);

  const handleNativeSignIn = async () => {
    setBusy(true);
    setError('');
    try {
      await startNativeGoogleSignIn();
      // The system browser is now on top; on return the deep link stores
      // the session and the AUTH_EVENT listener above closes this dialog.
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not open Google sign-in.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const configured = Boolean(config?.enabled && config?.clientId);

  // Portal to <body>: the TopBar header's backdrop-blur would otherwise
  // become the containing block for this fixed overlay and push it off-screen.
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in with Google"
        className="w-full max-w-sm animate-scale-in rounded-t-2xl border border-white/10 bg-ink-900 p-6 shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-bold text-white">
              <GoogleIcon size={18} />
              Continue with Google
            </h2>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/45">
              One tap signs you in — or creates your Artraw account if this is your first time.
              Your projects stay linked to your Google profile.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X size={15} />
          </button>
        </div>

        <div className="mt-5 flex min-h-[44px] flex-col items-center justify-center">
          {busy && !config && (
            <span className="flex items-center gap-2 text-[11px] text-white/40">
              <Loader2 size={14} className="animate-spin" /> Loading Google sign-in…
            </span>
          )}
          {configured && !native && <div ref={buttonRef} className="flex justify-center" aria-label="Sign in with Google button" />}
          {configured && native && (
            <button
              type="button"
              onClick={handleNativeSignIn}
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2.5 rounded-full bg-white text-[13px] font-semibold text-[#1f1f1f] shadow-md transition-all hover:bg-white/90 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <GoogleIcon size={18} />}
              Continue with Google
            </button>
          )}
          {!busy && config && !configured && (
            <div className="w-full rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-3 text-center">
              <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-amber-200">
                <AlertTriangle size={13} /> Google sign-in isn't set up yet
              </p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-white/50">
                On the server set <code className="rounded bg-white/[0.08] px-1 font-mono text-[10px]">GOOGLE_CLIENT_ID</code> +
                {' '}<code className="rounded bg-white/[0.08] px-1 font-mono text-[10px]">GOOGLE_CLIENT_SECRET</code> (Google Cloud → APIs &amp; Services → Credentials),
                or bake <code className="rounded bg-white/[0.08] px-1 font-mono text-[10px]">VITE_GOOGLE_CLIENT_ID</code> into the build. See README → Google sign-in.
              </p>
            </div>
          )}
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-red-400/25 bg-red-400/[0.07] px-3 py-2 text-center text-[11px] leading-relaxed text-red-200" role="alert">
            {error}
          </p>
        )}

        {error && /server/i.test(error) && onOpenServerSettings && (
          <button
            type="button"
            onClick={onOpenServerSettings}
            className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] text-[11px] font-semibold text-white/75 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <ServerCog size={14} /> Open Server settings
          </button>
        )}

        <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[9.5px] leading-relaxed text-white/30">
          <ShieldCheck size={11} className="shrink-0 text-mint/60" />
          Verified by Google on our server — we never see your Google password.
        </p>
      </div>
    </div>,
    document.body,
  );
}
