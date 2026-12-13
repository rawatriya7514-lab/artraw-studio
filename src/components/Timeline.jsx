import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Copy,
  Magnet,
  Mic,
  Piano,
  Plus,
  Scissors,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useDawStore, getAudibleTrackIds } from '../store/useDawStore';
import { HEADER_WIDTH_CLASS, MIN_CLIP_LEN, ROW_HEIGHT, SNAP_OPTIONS } from '../lib/constants';
import { beatsPerBar, clamp, formatBarBeat, sessionBarsFromClips, snapBeats, withAlpha } from '../lib/format';
import { IconButton, Range } from './ui/Controls';
import { TrackHeader } from './TrackHeader';
import { Clip } from './Clip';

function AddTrackMenu() {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 192 });
  const triggerRef = useRef(null);
  const addTrack = useDawStore((state) => state.addTrack);

  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 192;
      setCoords({
        top: rect.bottom + 6,
        left: clamp(rect.left, 8, window.innerWidth - width - 8),
        width,
      });
    }
    setOpen(true);
  };

  const add = (type) => {
    addTrack(type);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const handleKey = (event) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('resize', close);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  return (
    <>
      <div className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (open ? setOpen(false) : openMenu())}
          aria-expanded={open}
          aria-haspopup="menu"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-2.5 text-[11px] font-semibold text-accent-300 transition-colors hover:border-accent/50 hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <Plus size={14} />
          <span className="hidden sm:inline">Add track</span>
          <ChevronDown size={11} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="Close add track menu"
              tabIndex={-1}
              className="fixed inset-0 z-[60] cursor-default"
              onClick={() => setOpen(false)}
            />
            <div
              role="menu"
              style={{ top: coords.top, left: coords.left, width: coords.width }}
              className="fixed z-[61] origin-top-left animate-scale-in overflow-hidden rounded-xl border border-white/10 bg-ink-800 p-1 shadow-card"
            >
              <p className="px-2 pb-1.5 pt-1 text-[8px] font-semibold uppercase tracking-[0.16em] text-white/25">
                New track
              </p>
              <button
                type="button"
                role="menuitem"
                onClick={() => add('audio')}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent-300">
                  <Mic size={13} />
                </span>
                <span>
                  <span className="block text-[11px] font-semibold text-white/85">Audio track</span>
                  <span className="block text-[9px] text-white/30">Mic, line or stems</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => add('midi')}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-lilac/10 text-lilac">
                  <Piano size={13} />
                </span>
                <span>
                  <span className="block text-[11px] font-semibold text-white/85">MIDI track</span>
                  <span className="block text-[9px] text-white/30">Keys, drums, synths</span>
                </span>
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

function Ruler({ bars, barLength, zoom, contentWidth }) {
  const playhead = useDawStore((state) => state.playhead);
  const loop = useDawStore((state) => state.transport.loop);
  const loopStart = useDawStore((state) => state.transport.loopStart);
  const loopEnd = useDawStore((state) => state.transport.loopEnd);
  const snap = useDawStore((state) => state.snap);
  const seek = useDawStore((state) => state.seek);
  const scrubbing = useRef(false);

  const seekFromEvent = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    const beat = snapBeats(x / zoom, snap, barLength);
    seek(Math.max(0, beat));
  };

  const barWidth = barLength * zoom;
  const labelEvery = barWidth >= 76 ? 1 : barWidth >= 38 ? 2 : 4;
  const totalBeats = bars * barLength;

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Timeline playhead position"
      aria-valuemin={0}
      aria-valuemax={totalBeats}
      aria-valuenow={Math.round(playhead * 10) / 10}
      title="Click or drag to move the playhead"
      onPointerDown={(event) => {
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        scrubbing.current = true;
        seekFromEvent(event);
      }}
      onPointerMove={(event) => {
        if (!scrubbing.current) return;
        event.preventDefault();
        seekFromEvent(event);
      }}
      onPointerUp={(event) => {
        scrubbing.current = false;
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={() => {
        scrubbing.current = false;
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowRight') seek(playhead + (event.shiftKey ? barLength : 1));
        if (event.key === 'ArrowLeft') seek(Math.max(0, playhead - (event.shiftKey ? barLength : 1)));
        if (event.key === 'Home') seek(0);
      }}
      className="relative h-9 shrink-0 touch-none select-none overflow-hidden border-b border-white/[0.07] bg-[#0b0e14] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
      style={{ width: contentWidth }}
    >
      {loop && (
        <div
          className="pointer-events-none absolute top-0 h-[3px] bg-accent/80"
          style={{ left: loopStart * zoom, width: (loopEnd - loopStart) * zoom }}
          aria-hidden="true"
        >
          <span className="absolute -left-px top-0 h-[7px] w-[3px] rounded-b-sm bg-accent" />
          <span className="absolute -right-px top-0 h-[7px] w-[3px] rounded-b-sm bg-accent" />
        </div>
      )}

      {Array.from({ length: bars }, (_, index) => {
        const x = index * barLength * zoom;
        const labeled = index % labelEvery === 0;
        return (
          <React.Fragment key={index}>
            <div
              className={`pointer-events-none absolute bottom-0 top-0 border-l ${
                index % 4 === 0 ? 'border-white/[0.14]' : 'border-white/[0.06]'
              }`}
              style={{ left: x }}
            />
            {labeled && (
              <span
                className="pointer-events-none absolute top-[9px] font-mono text-[8.5px] font-medium tabular-nums text-white/30"
                style={{ left: x + 5 }}
              >
                {index + 1}
              </span>
            )}
            {labeled &&
              zoom >= 12 &&
              Array.from({ length: Math.max(0, barLength - 1) }, (_, beat) => (
                <span
                  key={beat}
                  className="pointer-events-none absolute bottom-0 h-[3px] w-px bg-white/15"
                  style={{ left: (index * barLength + beat + 1) * zoom }}
                />
              ))}
          </React.Fragment>
        );
      })}

      <div
        className="pointer-events-none absolute bottom-0 top-0 z-10"
        style={{ left: playhead * zoom }}
        aria-hidden="true"
      >
        <span className="absolute bottom-0 top-0 w-px bg-accent shadow-[0_0_8px_rgba(255,107,74,0.55)]" />
        <span className="absolute -left-[4px] top-0 h-0 w-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-accent" />
      </div>

      {loop && (
        <span
          className="pointer-events-none absolute bottom-[3px] z-10 rounded-sm border border-accent/25 bg-ink-950/80 px-1 py-px font-mono text-[7px] font-semibold tabular-nums text-accent-300/80"
          style={{ left: loopStart * zoom + 4 }}
        >
          LOOP {formatBarBeat(loopStart, barLength)}–{formatBarBeat(loopEnd, barLength)}
        </span>
      )}
    </div>
  );
}


const SONG_SECTIONS = [
  { name: 'Intro', at: 0, color: '#38BDF8' },
  { name: 'Verse', at: 0.14, color: '#34D399' },
  { name: 'Pre', at: 0.3, color: '#FBBF24' },
  { name: 'Chorus', at: 0.42, color: '#FF6B4A' },
  { name: 'Verse 2', at: 0.6, color: '#34D399' },
  { name: 'Chorus 2', at: 0.75, color: '#FF6B4A' },
  { name: 'Outro', at: 0.9, color: '#A78BFA' },
];

/** BandLab/FL-style song-section markers above the ruler — click to jump. */
function SectionMarkers({ bars, barLength, contentWidth }) {
  const seek = useDawStore((state) => state.seek);
  const playhead = useDawStore((state) => state.playhead);
  if (!bars || bars < 4) return null;
  return (
    <div className="sticky left-0 z-40 flex h-[22px]" aria-label="Song sections">
      <div
        className={`sticky left-0 z-50 flex h-full shrink-0 items-center border-b border-r border-white/[0.07] bg-[#0b0e14] px-3 ${HEADER_WIDTH_CLASS}`}
      >
        <span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-white/30">Sections</span>
      </div>
      <div className="relative h-full shrink-0" style={{ width: contentWidth }}>
        {SONG_SECTIONS.map((section, index) => {
          const startBar = Math.floor(section.at * bars);
          const endBar = index + 1 < SONG_SECTIONS.length ? Math.floor(SONG_SECTIONS[index + 1].at * bars) : bars;
          if (endBar <= startBar) return null;
          const active = playhead >= startBar * barLength && playhead < endBar * barLength;
          return (
            <button
              key={section.name}
              type="button"
              onClick={() => seek(startBar * barLength)}
              title={`${section.name} — bar ${startBar + 1}`}
              aria-label={`Jump to ${section.name}, bar ${startBar + 1}`}
              className="group absolute inset-y-[3px] overflow-hidden rounded-[5px] border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              style={{
                left: `calc(${(startBar / bars) * 100}% + 1px)`,
                width: `calc(${((endBar - startBar) / bars) * 100}% - 2px)`,
                borderColor: withAlpha(section.color, active ? 0.65 : 0.28),
                background: `linear-gradient(180deg, ${withAlpha(section.color, active ? 0.3 : 0.14)}, ${withAlpha(section.color, 0.05)})`,
              }}
            >
              <span
                className="flex h-full items-center gap-1 px-1.5 text-[8px] font-bold uppercase tracking-[0.1em]"
                style={{ color: active ? section.color : withAlpha(section.color, 0.75) }}
              >
                <span className="h-1 w-1 rounded-full" style={{ backgroundColor: section.color }} />
                <span className="truncate">{section.name}</span>
                <span className="hidden font-mono font-normal text-white/30 xl:inline">{startBar + 1}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LanePlayhead({ zoom }) {
  const playhead = useDawStore((state) => state.playhead);
  return (
    <div
      className="pointer-events-none absolute bottom-0 top-0 z-30 w-px -translate-x-1/2 bg-accent/80"
      style={{ left: playhead * zoom }}
      aria-hidden="true"
    />
  );
}

export function Timeline() {
  const tracks = useDawStore((state) => state.tracks);
  const clips = useDawStore((state) => state.clips);
  const selectedTrackId = useDawStore((state) => state.selectedTrackId);
  const selectedClipId = useDawStore((state) => state.selectedClipId);
  const signature = useDawStore((state) => state.transport.timeSignature);
  const zoom = useDawStore((state) => state.zoom);
  const snap = useDawStore((state) => state.snap);
  const setZoom = useDawStore((state) => state.setZoom);
  const setSnap = useDawStore((state) => state.setSnap);
  const addTrack = useDawStore((state) => state.addTrack);
  const addClip = useDawStore((state) => state.addClip);
  const updateClip = useDawStore((state) => state.updateClip);
  const selectClip = useDawStore((state) => state.selectClip);
  const deselectClip = useDawStore((state) => state.deselectClip);
  const selectTrack = useDawStore((state) => state.selectTrack);
  const seek = useDawStore((state) => state.seek);
  const splitAtPlayhead = useDawStore((state) => state.splitAtPlayhead);
  const deleteSelectedClip = useDawStore((state) => state.deleteSelectedClip);
  const duplicateSelectedClip = useDawStore((state) => state.duplicateSelectedClip);

  const scrollRef = useRef(null);
  const rowsRef = useRef(null);
  const noticeTimer = useRef(null);
  const trackCountRef = useRef(tracks.length);
  const [activeDrag, setActiveDrag] = useState(null);
  const [notice, setNotice] = useState('');

  const barLength = beatsPerBar(signature);
  const bars = useMemo(() => sessionBarsFromClips(clips, barLength), [clips, barLength]);
  const contentWidth = Math.max(720, bars * barLength * zoom);
  const audibleIds = useMemo(() => getAudibleTrackIds(tracks), [tracks]);
  const selectedTrack = tracks.find((track) => track.id === selectedTrackId);

  const flash = useCallback((message) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(''), 2400);
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  // Keep a newly added/imported channel in view without jumping on first mount.
  useEffect(() => {
    const previous = trackCountRef.current;
    trackCountRef.current = tracks.length;
    if (tracks.length > previous && scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [tracks.length]);

  const clampTrackForPointer = useCallback(
    (clientY) => {
      if (!rowsRef.current || tracks.length === 0) return null;
      const rect = rowsRef.current.getBoundingClientRect();
      const index = clamp(Math.floor((clientY - rect.top) / ROW_HEIGHT), 0, tracks.length - 1);
      return tracks[index];
    },
    [tracks],
  );

  const beginClipDrag = useCallback(
    (event, clip) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();
      selectClip(clip.id);

      const startX = event.clientX;
      const startY = event.clientY;
      const origin = { ...clip };
      setActiveDrag({ id: clip.id, mode: 'move' });

      const onMove = (moveEvent) => {
        moveEvent.preventDefault();
        const deltaBeats = (moveEvent.clientX - startX) / zoom;
        const nextStart = Math.max(0, snapBeats(origin.start + deltaBeats, snap, barLength));
        const targetTrack = clampTrackForPointer(moveEvent.clientY);
        const nextTrackId = targetTrack?.id || origin.trackId;

        const state = useDawStore.getState();
        const current = state.clips.find((item) => item.id === clip.id);
        if (current) {
          const patch = {};
          if (current.start !== nextStart) patch.start = nextStart;
          if (current.trackId !== nextTrackId) patch.trackId = nextTrackId;
          if (Object.keys(patch).length > 0) {
            state.updateClip(clip.id, patch);
            if (nextTrackId !== state.selectedTrackId) {
              useDawStore.setState({ selectedTrackId: nextTrackId, selectedClipId: clip.id });
            }
          }
        }
      };

      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        setActiveDrag(null);
        const latest = useDawStore.getState().clips.find((item) => item.id === clip.id);
        if (latest) useDawStore.setState({ selectedClipId: latest.id, selectedTrackId: latest.trackId });
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [barLength, clampTrackForPointer, selectClip, snap, zoom],
  );

  const beginTrim = useCallback(
    (event, clip, edge) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();
      selectClip(clip.id);

      const startX = event.clientX;
      const origin = { ...clip };
      setActiveDrag({ id: clip.id, mode: 'trim', edge });

      const onMove = (moveEvent) => {
        moveEvent.preventDefault();
        const delta = (moveEvent.clientX - startX) / zoom;
        const state = useDawStore.getState();
        const current = state.clips.find((item) => item.id === clip.id);
        if (!current) return;

        if (edge === 'left') {
          const minStart = Math.max(0, origin.start - origin.offset);
          const nextStart = clamp(
            snapBeats(origin.start + delta, snap, barLength),
            minStart,
            origin.start + origin.length - MIN_CLIP_LEN,
          );
          const shift = nextStart - origin.start;
          if (Math.abs(current.start - nextStart) < 0.001 && Math.abs(current.offset - (origin.offset + shift)) < 0.001) {
            return;
          }
          state.updateClip(clip.id, {
            start: nextStart,
            length: origin.length - shift,
            offset: origin.offset + shift,
          });
        } else {
          const newEnd = snapBeats(origin.start + origin.length + delta, snap, barLength);
          const nextLength = Math.max(MIN_CLIP_LEN, newEnd - origin.start);
          if (Math.abs(current.length - nextLength) < 0.001) return;
          state.updateClip(clip.id, { length: nextLength });
        }
      };

      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        setActiveDrag(null);
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [barLength, selectClip, snap, zoom],
  );

  const handleLanePointerDown = (event, track) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const beat = (event.clientX - rect.left) / zoom;
    selectTrack(track.id);
    deselectClip();
    seek(Math.max(0, snapBeats(beat, snap, barLength)));
  };

  const handleLaneDoubleClick = (event, track) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const beat = Math.max(0, snapBeats((event.clientX - rect.left) / zoom, snap, barLength));
    const length = barLength * 2;
    addClip(track.id, {
      name: track.type === 'audio' ? 'New Audio Clip' : 'New MIDI Clip',
      start: beat,
      length,
      sourceLength: length,
      kind: track.type === 'audio' ? 'audio' : 'midi',
    });
    flash('Clip added — drag to move, drag edges to trim');
  };

  const handleSplit = () => {
    if (splitAtPlayhead()) flash('Clip split at playhead');
    else flash('Move the playhead inside a clip to split it');
  };

  const handleDelete = () => {
    if (deleteSelectedClip()) flash('Clip deleted');
    else flash('Select a clip first');
  };

  const handleDuplicate = () => {
    if (duplicateSelectedClip()) flash('Clip duplicated');
    else flash('Select a clip first');
  };

  const handleAddTrack = () => {
    addTrack('audio');
  };

  return (
    <section className="relative flex min-h-0 flex-1 flex-col bg-[#080a0e]" aria-label="Arrangement timeline">
      <div className="flex h-11 shrink-0 items-center gap-2 overflow-x-auto border-b border-white/[0.06] bg-[#0b0e14]/90 px-2.5 no-scrollbar sm:h-12 sm:px-3">
        <div className="hidden shrink-0 items-center gap-2 md:flex">
          <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-white/35">Arrangement</span>
          <span className="rounded-full border border-white/[0.06] bg-white/[0.03] px-1.5 py-px font-mono text-[8px] tabular-nums text-white/30">
            {tracks.length}
          </span>
        </div>
        <span className="hidden h-5 w-px shrink-0 bg-white/[0.08] md:block" />

        <AddTrackMenu />

        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label="Split clip at playhead (S)" onClick={handleSplit} size="sm">
            <Scissors size={14} />
          </IconButton>
          <IconButton
            label="Duplicate clip (Ctrl+D)"
            onClick={handleDuplicate}
            size="sm"
            disabled={!selectedClipId}
          >
            <Copy size={13} />
          </IconButton>
          <IconButton
            label="Delete selected clip (Delete)"
            onClick={handleDelete}
            size="sm"
            disabled={!selectedClipId}
          >
            <Trash2 size={13} />
          </IconButton>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2 pl-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.022] px-2 py-1.5 text-white/40">
            <Magnet size={11} />
            <span className="hidden text-[8px] font-semibold uppercase tracking-[0.12em] sm:inline">Snap</span>
          </div>
          <div className="relative">
            <select
              aria-label="Snap clips to grid"
              value={snap}
              onChange={(event) => setSnap(event.target.value)}
              className="h-8 appearance-none rounded-lg border border-white/[0.06] bg-white/[0.022] pl-2 pr-6 font-mono text-[10px] font-semibold text-white/65 outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {SNAP_OPTIONS.map((option) => (
                <option key={option.id} value={option.id} className="bg-ink-800">
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={10}
              className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-white/30"
            />
          </div>

          <span className="hidden h-5 w-px bg-white/[0.08] sm:block" />

          <div className="hidden items-center gap-0.5 sm:flex">
            <IconButton label="Zoom out" size="sm" onClick={() => setZoom(zoom - 4)} disabled={zoom <= 10}>
              <ZoomOut size={13} />
            </IconButton>
            <Range
              value={zoom}
              min={10}
              max={64}
              onChange={setZoom}
              color="#ff6b4a"
              label="Timeline zoom"
              className="range-sm w-16 xl:w-20"
            />
            <IconButton label="Zoom in" size="sm" onClick={() => setZoom(zoom + 4)} disabled={zoom >= 64}>
              <ZoomIn size={13} />
            </IconButton>
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="timeline-scroll relative min-h-0 flex-1 overflow-auto bg-[#080a0e]"
      >
        <div className="relative min-w-max">
          <SectionMarkers bars={bars} barLength={barLength} contentWidth={contentWidth} />
          <div className="sticky top-0 z-40 flex h-9">
            <div
              className={`sticky left-0 z-50 flex h-full shrink-0 items-center justify-between border-b border-r border-white/[0.07] bg-[#0b0e14] px-3 ${HEADER_WIDTH_CLASS}`}
            >
              <span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-white/30">Bars</span>
              <span className="font-mono text-[8px] tabular-nums text-white/25">{signature}</span>
            </div>
            <Ruler bars={bars} barLength={barLength} zoom={zoom} contentWidth={contentWidth} />
          </div>

          <div ref={rowsRef} className="relative">
            {tracks.map((track, index) => {
              const trackClips = clips.filter((clip) => clip.trackId === track.id);
              const audible = audibleIds.includes(track.id) && !track.muted;
              return (
                <div key={track.id} className="flex" style={{ height: ROW_HEIGHT }}>
                  <TrackHeader track={track} index={index} selected={track.id === selectedTrackId} />
                  <div
                    className="relative h-full shrink-0 overflow-hidden border-b border-white/[0.055]"
                    style={{
                      width: contentWidth,
                      backgroundColor: track.id === selectedTrackId ? withAlpha(track.color, 0.018) : index % 2 === 0 ? '#090b10' : '#0a0d13',
                      backgroundImage:
                        'linear-gradient(to right, rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(to right, rgba(255,255,255,0.02) 1px, transparent 1px)',
                      backgroundSize: `${barLength * zoom}px 100%, ${zoom}px 100%`,
                    }}
                    onPointerDown={(event) => handleLanePointerDown(event, track)}
                    onDoubleClick={(event) => handleLaneDoubleClick(event, track)}
                    aria-label={`${track.name} lane`}
                  >
                    {trackClips.map((clip) => (
                      <Clip
                        key={clip.id}
                        clip={clip}
                        track={track}
                        selected={clip.id === selectedClipId}
                        audible={audible}
                        zoom={zoom}
                        dragging={activeDrag?.id === clip.id && activeDrag.mode === 'move'}
                        trimming={activeDrag?.id === clip.id && activeDrag.mode === 'trim'}
                        onPointerDown={beginClipDrag}
                        onTrimStart={beginTrim}
                        onDoubleClick={
                          clip.kind === 'midi'
                            ? (event) => {
                                event.stopPropagation();
                                selectClip(clip.id);
                                useDawStore.getState().setDrawerTab('piano');
                              }
                            : undefined
                        }
                      />
                    ))}
                    <LanePlayhead zoom={zoom} />
                  </div>
                </div>
              );
            })}

            {tracks.length === 0 && (
              <div className="flex" style={{ minHeight: 300 }}>
                <div
                  className={`sticky left-0 z-30 flex shrink-0 items-center justify-center border-b border-r border-white/[0.065] bg-[#0c0f15] ${HEADER_WIDTH_CLASS}`}
                >
                  <span className="text-[10px] text-white/25">No tracks yet</span>
                </div>
                <div className="flex flex-1 items-center justify-center border-b border-white/[0.055] bg-[#090b10]" style={{ width: contentWidth }}>
                  <button
                    type="button"
                    onClick={() => addTrack('audio')}
                    className="flex items-center gap-2 rounded-xl border border-dashed border-white/15 px-4 py-3 text-[12px] font-medium text-white/45 transition-colors hover:border-accent/50 hover:text-accent-300"
                  >
                    <Plus size={16} />
                    Add your first track
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex h-16">
            <div
              className={`sticky left-0 z-30 flex shrink-0 items-center border-b border-r border-white/[0.065] bg-[#0a0d13] px-3 ${HEADER_WIDTH_CLASS}`}
            >
              <button
                type="button"
                onClick={handleAddTrack}
                className="flex items-center gap-1 text-[10px] font-semibold text-white/35 transition-colors hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <Plus size={12} />
                Add audio track
              </button>
            </div>
            <div
              className="flex items-center border-b border-white/[0.035] bg-[#080a0e] px-3"
              style={{ width: contentWidth }}
            >
              <span className="flex items-center gap-2 text-[9px] text-white/20">
                <span className="rounded border border-white/[0.06] bg-white/[0.02] px-1.5 py-0.5 font-mono text-[8px]">Double-click</span>
                any lane to create a clip · double-click a MIDI clip for Piano Roll
                <span className="mx-1 text-white/10">·</span>
                <span className="rounded border border-white/[0.06] bg-white/[0.02] px-1.5 py-0.5 font-mono text-[8px]">Space</span>
                play
              </span>
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute left-1/2 top-[58px] z-50 w-fit -translate-x-1/2 animate-fade-up rounded-full border border-white/10 bg-ink-800/95 px-3.5 py-1.5 text-[10px] font-medium text-white/75 shadow-card backdrop-blur"
        >
          {notice}
        </div>
      )}

      {selectedTrack && (
        <div className="pointer-events-none absolute bottom-2 right-3 hidden items-center gap-2 rounded-full border border-white/[0.07] bg-ink-950/80 px-2.5 py-1 text-[9px] text-white/35 backdrop-blur 2xl:flex">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: selectedTrack.color }} />
          <span className="max-w-[140px] truncate">{selectedTrack.name}</span>
          <span className="text-white/15">selected</span>
        </div>
      )}
    </section>
  );
}
