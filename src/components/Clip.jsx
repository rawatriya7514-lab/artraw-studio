import React from 'react';
import { Music2, Piano } from 'lucide-react';
import { WaveformCanvas } from './WaveformCanvas';
import { mixColor, withAlpha } from '../lib/format';

export const Clip = React.memo(function Clip({
  clip,
  track,
  selected,
  audible,
  zoom,
  dragging,
  trimming,
  onPointerDown,
  onTrimStart,
  onDoubleClick,
}) {
  const left = clip.start * zoom;
  const width = Math.max(16, clip.length * zoom);
  const dimmed = !audible;
  const Icon = clip.kind === 'midi' ? Piano : Music2;

  return (
    <div
      className={`group/clip absolute top-[7px] z-10 h-[calc(100%-14px)] touch-none select-none ${
        dragging ? 'z-30 cursor-grabbing' : 'cursor-grab'
      }`}
      style={{ left, width }}
      onPointerDown={(event) => onPointerDown(event, clip)}
      onDoubleClick={onDoubleClick ? (event) => onDoubleClick(event, clip) : undefined}
      data-clip-id={clip.id}
    >
      <div
        className={`relative flex h-full flex-col overflow-hidden rounded-[7px] border transition-shadow duration-150 ${
          selected ? 'shadow-[0_8px_26px_-12px_rgba(0,0,0,0.9)]' : 'hover:border-white/25'
        }`}
        style={{
          background: `linear-gradient(180deg, ${withAlpha(track.color, selected ? 0.22 : 0.15)} 0%, ${withAlpha(
            track.color,
            0.07,
          )} 68%, rgba(8,10,14,0.55) 100%)`,
          borderColor: selected ? withAlpha(track.color, 0.8) : withAlpha(track.color, 0.32),
          boxShadow: selected ? `0 0 0 1px ${withAlpha(track.color, 0.35)}, inset 0 1px 0 rgba(255,255,255,0.08)` : undefined,
          opacity: dimmed ? 0.6 : 1,
        }}
      >
        <div
          className="flex h-[20px] shrink-0 items-center gap-1.5 border-b px-1.5"
          style={{
            borderColor: withAlpha(track.color, 0.2),
            background: `linear-gradient(90deg, ${withAlpha(track.color, 0.2)}, transparent)`,
          }}
        >
          <Icon size={9} style={{ color: mixColor(track.color, 0.45) }} className="shrink-0" />
          <span
            className="min-w-0 flex-1 truncate text-[9px] font-semibold tracking-[0.01em]"
            style={{ color: mixColor(track.color, 0.62) }}
          >
            {clip.name}
          </span>
          {dimmed && (
            <span className="rounded-[3px] bg-black/30 px-1 text-[6px] font-bold uppercase tracking-wider text-white/40">
              Muted
            </span>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          <WaveformCanvas clip={clip} color={track.color} dimmed={dimmed} />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/10 via-transparent to-black/10" />
        </div>

        <button
          type="button"
          aria-label={`Trim start of ${clip.name}`}
          title="Drag to trim clip start"
          onPointerDown={(event) => onTrimStart(event, clip, 'left')}
          className={`absolute inset-y-0 left-0 z-20 w-[9px] cursor-ew-resize items-center justify-start focus-visible:outline-none ${
            selected ? 'flex' : 'hidden group-hover/clip:flex'
          }`}
        >
          <span
            className="ml-[2px] h-8 w-[3px] rounded-full bg-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          aria-label={`Trim end of ${clip.name}`}
          title="Drag to trim clip end"
          onPointerDown={(event) => onTrimStart(event, clip, 'right')}
          className={`absolute inset-y-0 right-0 z-20 w-[9px] cursor-ew-resize items-center justify-end focus-visible:outline-none ${
            selected ? 'flex' : 'hidden group-hover/clip:flex'
          }`}
        >
          <span
            className="mr-[2px] h-8 w-[3px] rounded-full bg-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
            aria-hidden="true"
          />
        </button>

        {trimming && (
          <div className="pointer-events-none absolute inset-0 rounded-[7px] ring-1 ring-inset ring-white/30" />
        )}
      </div>
    </div>
  );
});
