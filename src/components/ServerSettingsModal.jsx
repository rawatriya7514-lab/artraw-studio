import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CloudOff, Loader2, Server, Smartphone, X, XCircle } from 'lucide-react';
import {
  DEFAULT_LOCAL_SERVER_URL,
  checkServerHealth,
  getServerBaseUrl,
  getServerMode,
  isNativePlatform,
  normalizeServerUrl,
  setStoredServerUrl,
} from '../lib/serverSettings';

const MODE_LABELS = {
  offline: 'Offline — built-in engine only',
  custom: 'Custom server',
  'same-origin': 'Same-origin (web)',
};

/**
 * Server switcher. The APK is offline-first: with no server configured it
 * runs entirely on the built-in Web Audio engine + local producer rules.
 * Point it at a Termux-local server (http://localhost:3000, e.g.
 * `PORT=3000 npm run server` in Termux) or any remote API/MCP host to
 * unlock the backend producer, uploads and MCP from the phone.
 */
export function ServerSettingsModal({ open, onClose }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setUrl(getServerBaseUrl());
    setSavedUrl(getServerBaseUrl());
    setError('');
    setTestResult(null);
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const mode = savedUrl ? 'custom' : getServerMode();
  const native = isNativePlatform();

  const applyUrl = (value) => {
    try {
      const normalized = setStoredServerUrl(value);
      setSavedUrl(normalized);
      setError('');
      setTestResult(null);
      return normalized;
    } catch (err) {
      setError(err?.message || 'Invalid server URL.');
      return null;
    }
  };

  const handleSave = () => {
    applyUrl(url);
  };

  const handleTest = async () => {
    let target = '';
    try {
      target = normalizeServerUrl(url);
    } catch (err) {
      setError(err?.message || 'Invalid server URL.');
      return;
    }
    setError('');
    setTesting(true);
    setTestResult(await checkServerHealth(target || window.location.origin));
    setTesting(false);
  };

  const previewBase = (() => {
    try { return normalizeServerUrl(url); } catch { return savedUrl; }
  })();

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Server settings"
        className="w-full max-w-md rounded-t-2xl border border-white/10 bg-ink-900 p-5 shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-bold text-white">
              <Server size={17} className="text-accent-300" />
              Backend server
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-white/45">
              {native
                ? 'This app works standalone offline. Optionally connect a local Termux or remote server for the AI producer, uploads and MCP.'
                : 'Optionally point the AI producer at a local or remote Artraw server. Empty = same-origin (web) / offline (app).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close server settings"
            className="rounded-lg p-1.5 text-white/50 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-white/60">
            {native ? <Smartphone size={11} className="text-mint" /> : <Server size={11} className="text-mint" />}
            {native ? 'Android app' : 'Web app'}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-accent/25 bg-accent/10 px-2 py-1 font-medium text-accent-300">
            <CloudOff size={11} />
            {MODE_LABELS[mode]}
          </span>
          {savedUrl && (
            <span className="max-w-full truncate rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-white/60">
              {savedUrl}
            </span>
          )}
        </div>

        <label htmlFor="artraw-server-url" className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
          Server URL
        </label>
        <input
          id="artraw-server-url"
          ref={inputRef}
          value={url}
          onChange={(event) => { setUrl(event.target.value); setTestResult(null); }}
          onKeyDown={(event) => { if (event.key === 'Enter') handleSave(); }}
          placeholder={DEFAULT_LOCAL_SERVER_URL}
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 font-mono text-[13px] text-white placeholder:text-white/25 focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/40"
        />
        {error && <p className="mt-2 text-[11px] text-red-300">{error}</p>}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUrl(DEFAULT_LOCAL_SERVER_URL)}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-white/70 transition-colors hover:border-accent/40 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            Termux local · :3000
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-white/70 transition-colors hover:border-accent/40 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Server size={12} />}
            Test connection
          </button>
        </div>

        {testResult && (
          <p className={`mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed ${testResult.ok ? 'text-mint' : 'text-red-300'}`}>
            {testResult.ok
              ? <CheckCircle2 size={13} className="mt-px shrink-0" />
              : <XCircle size={13} className="mt-px shrink-0" />}
            <span>
              {testResult.ok
                ? `Connected to ${testResult.service} in ${testResult.latencyMs}ms${testResult.mcp ? ' · MCP on /mcp/sse' : ''}. Save to use it.`
                : testResult.error}
            </span>
          </p>
        )}

        {previewBase && (
          <p className="mt-3 font-mono text-[10px] leading-relaxed text-white/35">
            Producer: {previewBase}/api/agent/produce
            <br />
            MCP (SSE): {previewBase}/mcp/sse
          </p>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => { setUrl(''); applyUrl(''); }}
            className="rounded-lg px-2.5 py-2 text-[11px] font-medium text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {native ? 'Use offline mode' : 'Clear (same-origin)'}
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3 py-2 text-[12px] font-medium text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-accent px-3.5 py-2 text-[12px] font-bold text-ink-950 shadow-glow-sm transition-colors hover:bg-accent-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              Save server
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
