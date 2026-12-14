import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  ChevronDown,
  Circle,
  CircleHelp,
  LibraryBig,
  Minus,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat2,
  ServerCog,
  SkipBack,
  Sparkles,
  Square,
  Timer,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { audioEngine } from '../audio/engine';
import { useDawStore } from '../store/useDawStore';
import { TIME_SIGNATURES } from '../lib/constants';
import { beatsPerBar, clamp, formatTimecode } from '../lib/format';
import { IconButton, Range } from './ui/Controls';
import { ServerSettingsModal } from './ServerSettingsModal';
import { AuthModal } from './AuthModal';
import { AUTH_EVENT, getSession, signOut } from '../lib/auth';
import { GoogleIcon } from './ui/GoogleIcon';

function Brand() {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent-400 to-accent-600 shadow-glow">
        <AudioWaveform size={19} strokeWidth={2.6} className="text-ink-950" />
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border-2 border-ink-900 bg-mint" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[15px] font-bold leading-none tracking-tight text-white">Artraw</span>
          <span className="hidden rounded-[4px] bg-white/[0.06] px-1 py-[2px] text-[7px] font-semibold tracking-[0.2em] text-white/40 sm:inline">
            STUDIO
          </span>
        </div>
        <p className="mt-1 hidden text-[9px] font-medium tracking-wide text-white/30 sm:block">
          AI music workspace
        </p>
      </div>
    </div>
  );
}

function McpStatusBadge() {
  const mcpStatus = useDawStore((state) => state.mcpStatus);
  const config = {
    live: { dot: 'bg-mint', text: 'text-mint', label: 'MCP Live', title: 'MCP bridge connected (ws://localhost:8765) — agent changes sync live' },
    connecting: { dot: 'bg-amber-300 animate-pulse-soft', text: 'text-amber-300', label: 'MCP…', title: 'Connecting to the MCP WebSocket bridge…' },
    offline: { dot: 'bg-white/25', text: 'text-white/40', label: 'MCP Off', title: 'MCP bridge offline — start the server (npm run server) for live agent sync' },
  }[mcpStatus] || { dot: 'bg-white/25', text: 'text-white/40', label: 'MCP Off', title: '' };
  return (
    <span
      title={config.title}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.035] px-2.5"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      <span className={`hidden text-[11px] font-semibold xl:inline ${config.text}`}>{config.label}</span>
    </span>
  );
}

function ProjectBadge() {
  const projectName = useDawStore((state) => state.projectName);
  const setProjectName = useDawStore((state) => state.setProjectName);
  return (
    <div className="hidden min-w-0 items-center gap-2.5 border-l border-white/[0.07] pl-3.5 xl:flex">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.035]">
        <AudioWaveform size={14} className="text-white/45" />
      </div>
      <div className="min-w-0">
        <input
          value={projectName}
          aria-label="Project name"
          onChange={(event) => setProjectName(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          className="w-[150px] cursor-text truncate border-b border-transparent bg-transparent text-[12px] font-semibold leading-none text-white/85 outline-none transition-colors placeholder:text-white/25 focus:border-accent/60"
        />
        <div className="mt-1 flex items-center gap-1.5">
          <span className="h-1 w-1 rounded-full bg-mint" />
          <span className="text-[9px] font-medium text-white/30">All changes saved</span>
        </div>
      </div>
    </div>
  );
}

function TransportControls() {
  const playing = useDawStore((state) => state.transport.playing);
  const recording = useDawStore((state) => state.transport.recording);
  const loop = useDawStore((state) => state.transport.loop);
  const togglePlay = useDawStore((state) => state.togglePlay);
  const stop = useDawStore((state) => state.stop);
  const seek = useDawStore((state) => state.seek);
  const toggleRecord = useDawStore((state) => state.toggleRecord);
  const toggleLoop = useDawStore((state) => state.toggleLoop);
  const metronome = useDawStore((state) => state.metronome);
  const toggleMetronome = useDawStore((state) => state.toggleMetronome);

  return (
    <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/[0.06] bg-white/[0.022] p-1 shadow-inset">
      <IconButton label="Return to start (Home)" onClick={() => seek(0)}>
        <SkipBack size={15} fill="currentColor" strokeWidth={1.5} />
      </IconButton>
      <IconButton label="Stop (Enter)" onClick={stop}>
        <Square size={13} fill="currentColor" strokeWidth={1.5} />
      </IconButton>
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause (Space)' : 'Play (Space)'}
        aria-pressed={playing}
        title={playing ? 'Pause (Space)' : 'Play (Space)'}
        className={`relative mx-0.5 flex h-9 w-11 items-center justify-center rounded-[9px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 ${
          playing
            ? 'bg-accent text-ink-950 shadow-glow-sm'
            : 'bg-accent text-ink-950 hover:bg-accent-400 shadow-glow-sm'
        }`}
      >
        {playing ? (
          <Pause size={17} fill="currentColor" strokeWidth={2.5} />
        ) : (
          <Play size={17} fill="currentColor" strokeWidth={2} className="ml-0.5" />
        )}
      </button>
      <button
        type="button"
        onClick={toggleRecord}
        aria-label={recording ? 'Stop recording (R)' : 'Record (R)'}
        aria-pressed={recording}
        title={recording ? 'Stop recording (R)' : 'Record (R)'}
        className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 ${
          recording
            ? 'animate-record-pulse bg-red-500/20 text-red-300'
            : 'text-white/50 hover:bg-white/[0.06] hover:text-white'
        }`}
      >
        <Circle size={15} fill={recording ? 'currentColor' : 'none'} strokeWidth={2} />
      </button>
      <IconButton label="Toggle loop (L)" active={loop} onClick={toggleLoop} aria-pressed={loop}>
        <Repeat2 size={15} />
      </IconButton>
      <IconButton
        label="Metronome"
        active={metronome}
        onClick={toggleMetronome}
        aria-pressed={metronome}
        title="Metronome — clicks on every beat while playing"
      >
        <Timer size={15} />
      </IconButton>
    </div>
  );
}

function BpmControl() {
  const bpm = useDawStore((state) => state.transport.bpm);
  const setBpm = useDawStore((state) => state.setBpm);
  const [draft, setDraft] = useState(String(bpm));
  const inputRef = useRef(null);

  useEffect(() => {
    setDraft(String(bpm));
  }, [bpm]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed)) setBpm(clamp(parsed, 40, 240));
    else setDraft(String(bpm));
  };

  return (
    <div
      className="flex h-10 shrink-0 items-center rounded-xl border border-white/[0.06] bg-white/[0.022] px-0.5 shadow-inset"
      title="Project tempo"
    >
      <IconButton label="Decrease BPM" size="sm" onClick={() => setBpm(bpm - 1)}>
        <Minus size={13} />
      </IconButton>
      <div className="flex w-11 flex-col items-center justify-center">
        <input
          ref={inputRef}
          value={draft}
          inputMode="numeric"
          aria-label="Tempo in beats per minute"
          onChange={(event) => {
            const next = event.target.value.replace(/[^\d]/g, '').slice(0, 3);
            setDraft(next);
            if (next && Number(next) >= 40 && Number(next) <= 240) setBpm(Number(next));
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
              commit();
              event.currentTarget.blur();
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setBpm(bpm + 1);
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setBpm(bpm - 1);
            }
          }}
          className="w-full bg-transparent text-center font-mono text-[13px] font-semibold leading-none text-white outline-none focus:text-accent-300"
        />
        <span className="mt-1 text-[7px] font-semibold tracking-[0.22em] text-white/30">BPM</span>
      </div>
      <IconButton label="Increase BPM" size="sm" onClick={() => setBpm(bpm + 1)}>
        <Plus size={13} />
      </IconButton>
    </div>
  );
}

function TimeSignatureControl() {
  const timeSignature = useDawStore((state) => state.transport.timeSignature);
  const setTimeSignature = useDawStore((state) => state.setTimeSignature);

  return (
    <div className="relative shrink-0" title="Time signature">
      <select
        aria-label="Time signature"
        value={timeSignature}
        onChange={(event) => setTimeSignature(event.target.value)}
        className="h-10 appearance-none rounded-xl border border-white/[0.06] bg-white/[0.022] pl-2.5 pr-6 font-mono text-[12px] font-semibold text-white/75 shadow-inset outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {TIME_SIGNATURES.map((signature) => (
          <option key={signature} value={signature} className="bg-ink-800">
            {signature}
          </option>
        ))}
      </select>
      <ChevronDown
        size={11}
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-white/35"
      />
    </div>
  );
}

function Timecode() {
  const timeSignature = useDawStore((state) => state.transport.timeSignature);
  const playhead = useDawStore((state) => state.playhead);
  const barLength = beatsPerBar(timeSignature);
  const tc = formatTimecode(playhead, barLength);

  return (
    <div
      role="timer"
      aria-label={`Timecode: bar ${tc.bar}, beat ${tc.beat}, tick ${tc.ticks}`}
      title="Timecode — Bars : Beats : Ticks (960 PPQ)"
      className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/[0.07] bg-[#06070a] px-2.5 shadow-inner"
    >
      <span className="hidden h-5 w-px bg-white/10 sm:block" />
      <div className="leading-none">
        <div className="flex items-baseline gap-[3px] font-mono text-[14px] font-semibold tabular-nums tracking-tight">
          <span className="text-white">{tc.bar}</span>
          <span className="text-white/25">:</span>
          <span className="text-white">{tc.beat}</span>
          <span className="text-white/25">:</span>
          <span className="text-accent-300">{tc.ticks}</span>
        </div>
        <div className="mt-[3px] flex items-center justify-between gap-1 text-[6.5px] font-semibold tracking-[0.16em] text-white/25">
          <span>BAR</span>
          <span>BEAT</span>
          <span className="text-accent/70">TICK</span>
        </div>
      </div>
    </div>
  );
}

function CompactTimecode() {
  const timeSignature = useDawStore((state) => state.transport.timeSignature);
  const playhead = useDawStore((state) => state.playhead);
  const tc = formatTimecode(playhead, beatsPerBar(timeSignature));

  return (
    <div
      role="timer"
      aria-label={`Timecode: bar ${tc.bar}, beat ${tc.beat}, tick ${tc.ticks}`}
      title="Bars : Beats : Ticks"
      className="flex h-8 shrink-0 items-center rounded-lg border border-white/[0.07] bg-[#06070a] px-1.5 font-mono text-[9.5px] font-semibold tabular-nums shadow-inner"
    >
      <span className="text-white/80">{tc.bar}</span>
      <span className="px-[1px] text-white/40">:</span>
      <span className="text-white/80">{tc.beat}</span>
      <span className="px-[1px] text-white/40">:</span>
      <span className="text-accent-300">{tc.ticks}</span>
    </div>
  );
}

function MasterMeter() {
  const playing = useDawStore((state) => state.transport.playing);
  const recording = useDawStore((state) => state.transport.recording);
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!playing && !recording) {
      setLevel(0);
      return undefined;
    }
    const timer = setInterval(() => setLevel(audioEngine.getLevels().master || 0), 90);
    return () => clearInterval(timer);
  }, [playing, recording]);

  const bars = [0.92, 1.25, 0.7, 1.1];
  return (
    <div
      className="hidden h-10 shrink-0 items-end gap-[3px] rounded-xl border border-white/[0.06] bg-white/[0.022] px-2.5 pb-[9px] shadow-inset 2xl:flex"
      title="Master level"
      aria-label={`Master level ${Math.round(level * 100)} percent`}
    >
      {bars.map((factor, index) => (
        <span
          key={index}
          className="w-[3px] rounded-full bg-gradient-to-t from-mint via-amber to-red-400 transition-[height] duration-100"
          style={{ height: `${4 + Math.min(1, level * factor) * 20}px`, opacity: playing || recording ? 1 : 0.3 }}
        />
      ))}
    </div>
  );
}

function MasterVolume() {
  const master = useDawStore((state) => state.transport.master);
  const setMaster = useDawStore((state) => state.setMaster);

  return (
    <div className="hidden h-10 shrink-0 items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.022] px-2.5 shadow-inset xl:flex">
      <Volume2 size={14} className="shrink-0 text-white/40" />
      <Range
        label="Master volume"
        value={master}
        onChange={setMaster}
        color="#ff6b4a"
        className="range-sm w-20 2xl:w-28"
      />
      <span className="w-7 text-right font-mono text-[9px] tabular-nums text-white/35">{master}%</span>
    </div>
  );
}


const SHORTCUTS = [
  ['Space', 'Play / pause'],
  ['Enter', 'Stop'],
  ['R', 'Record'],
  ['L', 'Loop on/off'],
  ['Home', 'Return to start'],
  ['← →', 'Move playhead (Shift = bar)'],
  ['S', 'Split clip at playhead'],
  ['Ctrl+D', 'Duplicate clip'],
  ['Delete', 'Delete selected clip'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
  ['Ctrl+S', 'Save project locally'],
  ['B', 'Browser (loops & templates)'],
  ['G', 'Channel Rack'],
  ['P', 'Piano Roll'],
  ['M', 'Mixer'],
  ['F', 'FX Rack'],
  ['E', 'Engine panel'],
  ['?', 'This shortcuts list'],
];

function ShortcutsModal() {
  const open = useDawStore((state) => state.shortcutsOpen);
  const setShortcutsOpen = useDawStore((state) => state.setShortcutsOpen);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setShortcutsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setShortcutsOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={() => setShortcutsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="w-full max-w-md animate-scale-in rounded-t-2xl border border-white/10 bg-ink-900 p-5 shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[14px] font-bold text-white">
            <CircleHelp size={16} className="text-accent-300" />
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            aria-label="Close shortcuts"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X size={15} />
          </button>
        </div>
        <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {SHORTCUTS.map(([key, label]) => (
            <li key={key} className="flex items-center justify-between gap-3 text-[11px]">
              <span className="text-white/55">{label}</span>
              <kbd className="rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white/75 shadow-inset">
                {key}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const initialsOf = (user) => {
  const source = user?.displayName || user?.username || user?.email || '?';
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || '?';
};

/** Google sign-in button / signed-in avatar menu (top-right cluster). */
function AuthButton({ onOpenServerSettings }) {
  const [session, setSessionState] = useState(() => getSession());
  const [menuOpen, setMenuOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const setEngineStatus = useDawStore((state) => state.setEngineStatus);

  useEffect(() => {
    const onAuthChanged = () => {
      setSessionState(getSession());
      setMenuOpen(false);
    };
    window.addEventListener(AUTH_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_EVENT, onAuthChanged);
  }, []);

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut();
    setSessionState(null);
    setEngineStatus('Signed out. See you soon!', 'ok');
  };

  if (!session?.user) {
    return (
      <>
        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          aria-label="Sign in with Google"
          title="Sign in or create an account with Google"
          className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white px-2.5 text-[#1f1f1f] shadow-sm transition-all hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 sm:px-3"
        >
          <GoogleIcon size={16} />
          <span className="hidden text-[11px] font-semibold xl:inline">Sign in</span>
        </button>
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onOpenServerSettings={() => {
            setAuthOpen(false);
            onOpenServerSettings?.();
          }}
        />
      </>
    );
  }

  const user = session.user;
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Account menu for ${user.displayName || user.username || user.email}`}
        title={user.displayName || user.email || user.username}
        className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] py-1 pl-1 pr-1.5 text-white/75 transition-all hover:border-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 sm:pr-2.5"
      >
        {user.avatarUrl ? (
          <img src={user.avatarUrl} alt="" className="h-8 w-8 rounded-lg object-cover" referrerPolicy="no-referrer" />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/20 text-[11px] font-bold text-accent-300">
            {initialsOf(user)}
          </span>
        )}
        <span className="hidden max-w-[110px] truncate text-[11px] font-semibold xl:inline">
          {user.displayName || user.username}
        </span>
        <ChevronDown size={13} className={`hidden text-white/40 transition-transform sm:block ${menuOpen ? 'rotate-180' : ''}`} />
      </button>

      {menuOpen && (
        <>
          <button
            type="button"
            aria-label="Close account menu"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setMenuOpen(false)}
          />
          <div
            role="menu"
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-[240px] animate-scale-in rounded-2xl border border-white/10 bg-ink-900 p-2 shadow-2xl"
          >
            <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2.5">
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt="" className="h-9 w-9 rounded-xl object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/20 text-[12px] font-bold text-accent-300">
                  {initialsOf(user)}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-bold text-white">
                  {user.displayName || user.username}
                </span>
                <span className="block truncate text-[10px] text-white/40">{user.email || ''}</span>
              </span>
              {user.provider === 'google' && (
                <span className="flex items-center gap-1 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[8px] font-semibold text-white/55">
                  <GoogleIcon size={10} /> Google
                </span>
              )}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className="mt-1.5 flex h-9 w-full items-center gap-2 rounded-lg px-3 text-[11px] font-semibold text-red-300/90 transition-colors hover:bg-red-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function TopBar() {
  const aiOpen = useDawStore((state) => state.aiOpen);
  const toggleAi = useDawStore((state) => state.toggleAi);
  const canUndo = useDawStore((state) => state.undoStack.length > 0);
  const canRedo = useDawStore((state) => state.redoStack.length > 0);
  const undo = useDawStore((state) => state.undo);
  const redo = useDawStore((state) => state.redo);
  const browserOpen = useDawStore((state) => state.browserOpen);
  const toggleBrowser = useDawStore((state) => state.toggleBrowser);
  const setShortcutsOpen = useDawStore((state) => state.setShortcutsOpen);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);

  return (
    <>
    <header className="relative z-40 shrink-0 border-b border-white/[0.06] bg-gradient-to-b from-[#10141e] via-ink-900/95 to-ink-900/95 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-20 left-10 h-40 w-80 rounded-full bg-accent/[0.055] blur-3xl" />
      </div>

      <div className="relative flex h-14 items-center gap-3 px-3 sm:px-4 lg:h-[66px] lg:gap-4">
        <Brand />
        <ProjectBadge />

        <div className="hidden flex-1 items-center justify-center gap-2 lg:flex">
          <TransportControls />
          <BpmControl />
          <TimeSignatureControl />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div className="sm:hidden">
            <CompactTimecode />
          </div>
          <div className="hidden lg:block">
            <Timecode />
          </div>
          <MasterMeter />
          <MasterVolume />
          <div className="hidden items-center gap-1 md:flex">
            <IconButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}>
              <Undo2 size={15} />
            </IconButton>
            <IconButton label="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo}>
              <Redo2 size={15} />
            </IconButton>
            <IconButton label="Browser: loops, instruments, templates (B)" active={browserOpen} onClick={toggleBrowser} aria-pressed={browserOpen}>
              <LibraryBig size={15} />
            </IconButton>
            <IconButton label="Keyboard shortcuts (?)" onClick={() => setShortcutsOpen(true)}>
              <CircleHelp size={15} />
            </IconButton>
          </div>
          <McpStatusBadge />
          <AuthButton onOpenServerSettings={() => setServerSettingsOpen(true)} />
          <button
            type="button"
            onClick={() => setServerSettingsOpen(true)}
            aria-label="Backend server settings"
            title="Server settings — offline or connect a Termux/remote server"
            className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-2.5 text-white/55 transition-all duration-150 hover:border-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900"
          >
            <ServerCog size={16} />
            <span className="hidden text-[11px] font-semibold xl:inline">Server</span>
          </button>
          <button
            type="button"
            onClick={toggleAi}
            aria-label="Toggle AI co-producer"
            aria-pressed={aiOpen}
            title="AI Co-Producer"
            className={`group flex h-10 items-center gap-2 rounded-xl border px-2.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 ${
              aiOpen
                ? 'border-accent/40 bg-accent/15 text-accent-300'
                : 'border-white/[0.08] bg-white/[0.035] text-white/55 hover:border-white/15 hover:text-white'
            }`}
          >
            <Sparkles size={16} className={aiOpen ? 'text-accent-300' : 'group-hover:text-accent-300'} />
            <span className="hidden text-[11px] font-semibold xl:inline">AI Co-Producer</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${aiOpen ? 'bg-mint' : 'bg-white/20'}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div className="relative flex items-center gap-2 overflow-x-auto px-3 pb-2.5 pt-0.5 no-scrollbar lg:hidden">
        <TransportControls />
        <BpmControl />
        <TimeSignatureControl />
        <div className="ml-auto shrink-0 pl-1 hidden sm:block">
          <Timecode />
        </div>
      </div>
    </header>
    <ServerSettingsModal open={serverSettingsOpen} onClose={() => setServerSettingsOpen(false)} />
    <ShortcutsModal />
    </>
  );
}
