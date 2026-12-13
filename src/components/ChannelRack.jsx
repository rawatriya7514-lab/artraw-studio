import React, { useEffect, useRef, useState } from 'react';
import { Dices, Eraser, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { DRUM_PADS, PATTERN_PRESETS, SEQ_CHANNELS, STEP_COUNT } from '../lib/sequencerData';
import { playChannelStep, playClick, playPad } from '../audio/synth';
import { withAlpha } from '../lib/format';

/**
 * FL Studio Channel Rack: 9 synth channels × 16 steps.
 * Clicking a step toggles it and previews the sound. While the transport
 * plays, the playhead (in beats) drives the current 16th-note step and
 * the rack plays along through the built-in synth; the metronome clicks
 * on every beat when enabled in the transport.
 */
function useSequencerPlayback() {
  const playing = useDawStore((state) => state.transport.playing);
  const playhead = useDawStore((state) => state.playhead);
  const metronome = useDawStore((state) => state.metronome);
  const [currentStep, setCurrentStep] = useState(-1);
  const lastStepRef = useRef(-1);
  const lastBeatRef = useRef(-1);

  useEffect(() => {
    if (!playing) {
      lastStepRef.current = -1;
      lastBeatRef.current = -1;
      setCurrentStep(-1);
      return undefined;
    }
    const step = Math.max(0, Math.floor(playhead * 4)) % STEP_COUNT;
    const beat = Math.floor(playhead);
    if (step !== lastStepRef.current) {
      lastStepRef.current = step;
      setCurrentStep(step);
      const state = useDawStore.getState();
      SEQ_CHANNELS.forEach((channel) => {
        if (state.seqPattern[channel.id]?.[step] && !state.seqMuted[channel.id]) {
          playChannelStep(channel.id, step);
        }
      });
    }
    if (metronome && beat !== lastBeatRef.current) {
      const isBar = Math.abs(playhead - beat) < 0.25 || lastBeatRef.current === -1;
      if (isBar) playClick(beat % 4 === 0);
      lastBeatRef.current = beat;
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, playhead, metronome]);

  return currentStep;
}

function ChannelRow({ channel, steps, muted, currentStep, onToggle, onToggleMute, onPreview }) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onPreview}
        title={`${channel.name} — ${channel.instrument} (click to preview)`}
        className="flex h-6 w-[86px] shrink-0 items-center gap-1.5 rounded-md border px-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:w-[104px]"
        style={{
          borderColor: withAlpha(channel.color, 0.25),
          backgroundColor: withAlpha(channel.color, muted ? 0.02 : 0.1),
        }}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: muted ? '#3a4150' : channel.color }} />
        <span className={`min-w-0 flex-1 truncate text-[9.5px] font-bold ${muted ? 'text-white/25 line-through' : 'text-white/85'}`}>
          {channel.name}
        </span>
      </button>
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-label={muted ? `Unmute ${channel.name}` : `Mute ${channel.name}`}
        title={muted ? 'Unmute channel' : 'Mute channel'}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[9px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
          muted ? 'bg-red-500/20 text-red-300' : 'bg-white/[0.04] text-white/35 hover:text-white/70'
        }`}
      >
        {muted ? <VolumeX size={11} /> : <Volume2 size={11} className="opacity-0" />}
        <span className="sr-only">M</span>
      </button>
      <div className="flex min-w-0 flex-1 gap-[3px]" role="group" aria-label={`${channel.name} steps`}>
        {steps.map((on, index) => {
          const isCurrent = index === currentStep;
          const groupStart = index % 4 === 0;
          return (
            <button
              key={index}
              type="button"
              onClick={() => onToggle(index)}
              aria-pressed={on}
              aria-label={`${channel.name} step ${index + 1} ${on ? 'on' : 'off'}`}
              title={`${channel.name} · step ${index + 1}`}
              className={`h-6 min-w-0 flex-1 rounded-[5px] border transition-all duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                groupStart ? 'ml-[5px] first:ml-0' : ''
              } ${isCurrent ? 'scale-y-110' : ''}`}
              style={{
                borderColor: on ? withAlpha(channel.color, 0.75) : 'rgba(255,255,255,0.055)',
                background: on
                  ? `linear-gradient(180deg, ${channel.color}, ${withAlpha(channel.color, 0.55)})`
                  : isCurrent
                    ? 'rgba(255,255,255,0.1)'
                    : index % 2 === 0
                      ? 'rgba(255,255,255,0.028)'
                      : 'rgba(255,255,255,0.012)',
                boxShadow: on ? `0 0 10px ${withAlpha(channel.color, 0.35)}` : isCurrent ? 'inset 0 0 0 1px rgba(255,255,255,0.25)' : 'none',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function DrumPads({ onHit }) {
  const [lit, setLit] = useState(null);
  const timer = useRef(null);

  const hit = (pad) => {
    playPad(pad.id);
    onHit?.(pad);
    setLit(pad.id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setLit(null), 160);
  };

  return (
    <div className="shrink-0">
      <p className="mb-1.5 flex items-center justify-between text-[8px] font-bold uppercase tracking-[0.16em] text-white/30">
        <span>Trigger pads</span>
        <span className="font-mono normal-case tracking-normal text-white/20">keys 1–0 Q–Y</span>
      </p>
      <div className="grid grid-cols-4 gap-1.5">
        {DRUM_PADS.map((pad) => (
          <button
            key={pad.id}
            type="button"
            onPointerDown={() => hit(pad)}
            aria-label={`Play ${pad.label} pad`}
            className="flex h-[46px] flex-col items-center justify-center gap-0.5 px-0.5 rounded-lg border transition-all duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 active:scale-95"
            style={{
              borderColor: withAlpha(pad.color, lit === pad.id ? 0.9 : 0.22),
              background:
                lit === pad.id
                  ? `linear-gradient(180deg, ${pad.color}, ${withAlpha(pad.color, 0.6)})`
                  : `linear-gradient(180deg, ${withAlpha(pad.color, 0.14)}, rgba(10,12,17,0.6))`,
              color: lit === pad.id ? '#0a0c11' : withAlpha(pad.color, 0.95),
              boxShadow: lit === pad.id ? `0 0 18px ${withAlpha(pad.color, 0.5)}` : 'inset 0 1px 0 rgba(255,255,255,0.06)',
            }}
          >
            <span className="whitespace-nowrap text-[9px] font-bold leading-none">{pad.label}</span>
            <span className={`font-mono text-[7px] leading-none ${lit === pad.id ? 'text-black/60' : 'text-white/25'}`}>{pad.key}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ChannelRack() {
  const pattern = useDawStore((state) => state.seqPattern);
  const seqMuted = useDawStore((state) => state.seqMuted);
  const toggleSeqStep = useDawStore((state) => state.toggleSeqStep);
  const toggleSeqChannelMute = useDawStore((state) => state.toggleSeqChannelMute);
  const loadPatternPreset = useDawStore((state) => state.loadPatternPreset);
  const clearSequencer = useDawStore((state) => state.clearSequencer);
  const randomizeSequencer = useDawStore((state) => state.randomizeSequencer);
  const playing = useDawStore((state) => state.transport.playing);
  const togglePlay = useDawStore((state) => state.togglePlay);
  const seek = useDawStore((state) => state.seek);
  const bpm = useDawStore((state) => state.transport.bpm);
  const currentStep = useSequencerPlayback();

  const handleToggle = (channelId, index) => {
    toggleSeqStep(channelId, index);
    const turningOn = !pattern[channelId]?.[index];
    if (turningOn) playChannelStep(channelId, index);
  };

  const handlePlayToggle = () => {
    if (!playing) seek(0);
    togglePlay();
  };

  return (
    <div className="flex h-full min-h-0 gap-3 overflow-auto p-3 no-scrollbar">
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:min-w-[420px]">
        <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-white/35">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Pattern · {bpm} BPM
          </span>
          {Object.entries(PATTERN_PRESETS).map(([id, preset]) => (
            <button
              key={id}
              type="button"
              onClick={() => loadPatternPreset(id)}
              className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[9px] font-semibold text-white/55 transition-colors hover:border-accent/40 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {preset.label}
            </button>
          ))}
          <span className="ml-auto flex gap-1.5">
            <button
              type="button"
              onClick={clearSequencer}
              title="Clear pattern"
              aria-label="Clear pattern"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-white/45 transition-colors hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Eraser size={13} />
            </button>
            <button
              type="button"
              onClick={randomizeSequencer}
              title="Randomize pattern"
              aria-label="Randomize pattern"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-white/45 transition-colors hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Dices size={13} />
            </button>
            <button
              type="button"
              onClick={handlePlayToggle}
              aria-pressed={playing}
              className={`flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                playing ? 'bg-accent text-ink-950 shadow-glow-sm' : 'bg-mint/15 text-mint ring-1 ring-mint/30 hover:bg-mint/25'
              }`}
            >
              {playing ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
              {playing ? 'Stop' : 'Play pattern'}
            </button>
          </span>
        </div>

        <div className="flex items-center gap-1.5 pl-[118px] sm:pl-[138px]" aria-hidden="true">
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <span
              key={index}
              className={`min-w-0 flex-1 text-center font-mono text-[7px] tabular-nums ${index % 4 === 0 ? 'ml-[5px] first:ml-0 text-white/35' : 'text-white/18'} ${
                index === currentStep ? 'font-bold text-accent-300' : ''
              }`}
            >
              {index % 4 === 0 ? index / 4 + 1 : '·'}
            </span>
          ))}
        </div>

        <div className="flex flex-col gap-1">
          {SEQ_CHANNELS.map((channel) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              steps={pattern[channel.id] || []}
              muted={Boolean(seqMuted[channel.id])}
              currentStep={currentStep}
              onToggle={(index) => handleToggle(channel.id, index)}
              onToggleMute={() => toggleSeqChannelMute(channel.id)}
              onPreview={() => playChannelStep(channel.id, 0)}
            />
          ))}
        </div>
      </div>

      <div className="hidden w-[210px] shrink-0 border-l border-white/[0.06] pl-3 md:block">
        <DrumPads />
        <p className="mt-2 text-[8.5px] leading-relaxed text-white/25">
          Pads trigger the built-in synth live. Press play and the rack steps lock to the
          timeline playhead (16th notes, loop-aware).
        </p>
      </div>
    </div>
  );
}
