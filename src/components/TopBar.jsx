import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  ChevronDown,
  Circle,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat2,
  ServerCog,
  SkipBack,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { TIME_SIGNATURES } from '../lib/constants';
import { beatsPerBar, clamp, formatTimecode } from '../lib/format';
import { IconButton, Range } from './ui/Controls';
import { ServerSettingsModal } from './ServerSettingsModal';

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

function ProjectBadge() {
  return (
    <div className="hidden min-w-0 items-center gap-2.5 border-l border-white/[0.07] pl-3.5 xl:flex">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.035]">
        <AudioWaveform size={14} className="text-white/45" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-[12px] font-semibold leading-none text-white/85">Midnight Drive</p>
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

export function TopBar() {
  const aiOpen = useDawStore((state) => state.aiOpen);
  const toggleAi = useDawStore((state) => state.toggleAi);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);

  return (
    <>
    <header className="relative z-40 shrink-0 border-b border-white/[0.06] bg-ink-900/95 backdrop-blur-xl">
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
          <MasterVolume />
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
    </>
  );
}
