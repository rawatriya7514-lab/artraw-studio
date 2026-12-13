import React from 'react';
import { Mic, Piano, X } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { HEADER_WIDTH_CLASS } from '../lib/constants';
import { dbFromFader, withAlpha } from '../lib/format';
import { Knob, Range } from './ui/Controls';

const STATE_BUTTONS = [
  { key: 'muted', letter: 'M', label: 'Mute', activeClass: 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40' },
  { key: 'solo', letter: 'S', label: 'Solo', activeClass: 'bg-sky-400/20 text-sky-300 ring-1 ring-sky-400/40' },
  { key: 'armed', letter: 'R', label: 'Arm record', activeClass: 'bg-red-500/20 text-red-300 ring-1 ring-red-400/40' },
];

export function TrackHeader({ track, index, selected }) {
  const selectTrack = useDawStore((state) => state.selectTrack);
  const updateTrack = useDawStore((state) => state.updateTrack);
  const removeTrack = useDawStore((state) => state.removeTrack);
  const setVolume = useDawStore((state) => state.setVolume);
  const setPan = useDawStore((state) => state.setPan);

  const activeFx = Object.values(track.fx).filter((effect) => effect.on).length;
  const TypeIcon = track.type === 'audio' ? Mic : Piano;

  const toggleState = (key) => {
    selectTrack(track.id);
    updateTrack(track.id, { [key]: !track[key] });
  };

  return (
    <div
      onClick={() => selectTrack(track.id)}
      className={`group relative flex h-full shrink-0 cursor-default flex-col justify-between overflow-hidden border-b border-r border-white/[0.065] px-2.5 py-2 transition-colors sm:px-3 ${HEADER_WIDTH_CLASS} ${
        selected ? 'bg-[#151a25]' : 'bg-[#0c0f15] hover:bg-[#10151d]'
      }`}
      style={selected ? { backgroundImage: `linear-gradient(90deg, ${withAlpha(track.color, 0.055)}, transparent 65%)` } : undefined}
      aria-label={`${track.name} track`}
    >
      <span
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{
          backgroundColor: track.muted ? '#3a4150' : track.color,
          boxShadow: selected && !track.muted ? `0 0 16px ${withAlpha(track.color, 0.7)}` : 'none',
          opacity: selected ? 1 : 0.6,
        }}
      />

      <div className="flex min-w-0 items-center gap-2 pl-0.5">
        <div
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border"
          style={{
            backgroundColor: withAlpha(track.color, 0.12),
            borderColor: withAlpha(track.color, 0.18),
            color: track.muted ? '#7a8294' : track.color,
          }}
        >
          <TypeIcon size={12} strokeWidth={2.2} />
        </div>

        <div className="min-w-0 flex-1">
          <input
            value={track.name}
            aria-label={`Rename ${track.name}`}
            onFocus={() => selectTrack(track.id)}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => updateTrack(track.id, { name: event.target.value })}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            className={`w-full cursor-text truncate rounded-sm border-b border-transparent bg-transparent text-[12px] font-semibold leading-tight outline-none transition-colors focus:border-white/20 ${
              track.muted ? 'text-white/35' : selected ? 'text-white' : 'text-white/80'
            }`}
          />
          <div className="mt-[3px] flex items-center gap-1.5 text-[7.5px] font-semibold uppercase tracking-[0.13em] text-white/28">
            <span className="font-mono text-white/20">{String(index + 1).padStart(2, '0')}</span>
            <span className="h-[2px] w-[2px] rounded-full bg-white/20" />
            <span>{track.type === 'audio' ? 'Audio' : 'MIDI'}</span>
            <span className="h-[2px] w-[2px] rounded-full bg-white/20" />
            <span className="truncate">{track.type === 'audio' ? 'Stereo' : 'Ch 1'}</span>
            {activeFx > 0 && (
              <span className="ml-auto shrink-0 rounded-[3px] border border-white/[0.06] bg-white/[0.035] px-1 py-px text-[6.5px] tracking-[0.12em] text-white/35">
                {activeFx} FX
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            removeTrack(track.id);
          }}
          title="Delete track"
          aria-label={`Delete ${track.name}`}
          className="rounded-md p-1 text-white/25 opacity-40 transition-all hover:bg-red-500/10 hover:text-red-300 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/50 sm:opacity-0 sm:group-hover:opacity-100"
        >
          <X size={11} />
        </button>
      </div>

      <div className="mt-2 flex items-center gap-1.5 pl-0.5">
        {STATE_BUTTONS.map((state) => {
          const isActive = track[state.key];
          return (
            <button
              key={state.key}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggleState(state.key);
              }}
              aria-label={`${state.label} ${track.name}`}
              aria-pressed={isActive}
              title={`${state.label} ${track.name}`}
              className={`flex h-[19px] w-[21px] shrink-0 items-center justify-center rounded-[4px] border text-[8.5px] font-bold leading-none ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                isActive
                  ? `${state.activeClass} border-transparent`
                  : 'border-white/[0.06] bg-white/[0.025] text-white/35 hover:border-white/15 hover:text-white/75'
              }`}
            >
              {state.letter}
            </button>
          );
        })}

        <div className="ml-0.5 flex min-w-0 flex-1 items-center gap-1.5">
          <Range
            value={track.volume}
            onChange={(value) => setVolume(track.id, value)}
            color={track.color}
            label={`${track.name} volume`}
            className="range-sm min-w-[28px] flex-1"
          />
          <span className="w-[24px] shrink-0 text-right font-mono text-[7.5px] tabular-nums text-white/30">
            {dbFromFader(track.volume)}
          </span>
        </div>

        <div className="shrink-0">
          <Knob
            value={track.pan}
            onChange={(value) => setPan(track.id, value)}
            size={25}
            color={track.color}
            label={`${track.name} pan`}
            showValue={false}
          />
        </div>
      </div>
    </div>
  );
}
