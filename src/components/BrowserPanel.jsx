import React, { useMemo, useState } from 'react';
import {
  Disc3,
  Drum,
  FileAudio,
  LayoutGrid,
  Music4,
  Piano,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { INSTRUMENT_PRESETS, LOOP_LIBRARY } from '../lib/sequencerData';
import { withAlpha } from '../lib/format';

const TABS = [
  { id: 'loops', label: 'Loops', icon: Disc3 },
  { id: 'instruments', label: 'Instruments', icon: Piano },
  { id: 'templates', label: 'Templates', icon: LayoutGrid },
];

const TEMPLATES = [
  { id: 'midnight', name: 'Midnight Drive', detail: 'Indie pop session · 118 BPM', color: '#FF6B4A' },
  { id: 'trap', name: 'Trap Night', detail: '140 BPM · 808s, hats, dark pad', color: '#FBBF24' },
  { id: 'house', name: 'House Party', detail: '124 BPM · four-on-floor', color: '#34D399' },
  { id: 'lofi', name: 'Lo-Fi Tape', detail: '82 BPM · dusty keys & vinyl', color: '#FFB454' },
  { id: 'cinematic', name: 'Cinematic Score', detail: '96 BPM · strings & taiko', color: '#A78BFA' },
  { id: 'empty', name: 'Empty Project', detail: 'One audio track · 120 BPM', color: '#94A3B8' },
];

/**
 * BandLab Library / FL Browser style left panel (fully offline):
 * built-in loops, instrument channel presets and full song templates.
 * Everything here writes into the live session — loops land on the
 * timeline, instruments become channels, templates rebuild the song.
 */
export function BrowserPanel() {
  const open = useDawStore((state) => state.browserOpen);
  const setBrowserOpen = useDawStore((state) => state.setBrowserOpen);
  const addLoopClip = useDawStore((state) => state.addLoopClip);
  const addInstrument = useDawStore((state) => state.addInstrument);
  const loadTemplate = useDawStore((state) => state.loadTemplate);
  const loadPatternPreset = useDawStore((state) => state.loadPatternPreset);
  const setBpm = useDawStore((state) => state.setBpm);
  const togglePlay = useDawStore((state) => state.togglePlay);
  const playing = useDawStore((state) => state.transport.playing);
  const [tab, setTab] = useState('loops');
  const [query, setQuery] = useState('');

  const loops = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LOOP_LIBRARY;
    return LOOP_LIBRARY.filter((loop) =>
      `${loop.name} ${loop.genre} ${loop.musicalKey}`.toLowerCase().includes(q),
    );
  }, [query]);

  if (!open) return null;

  const previewLoop = (loop) => {
    loadPatternPreset(loop.preset);
    setBpm(loop.bpm);
    if (!playing) useDawStore.getState().seek(0);
    if (!playing) togglePlay();
  };

  const addLoop = (loop) => {
    addLoopClip(loop);
    setBpm(loop.bpm);
  };

  return (
    <aside
      aria-label="Browser — loops, instruments and templates"
      className="relative z-30 hidden w-[248px] shrink-0 flex-col border-r border-white/[0.07] bg-gradient-to-b from-[#0d1017] to-[#090b10] lg:flex xl:w-[264px]"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.06] px-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/12 text-accent-300">
          <Music4 size={14} />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold leading-none text-white">Browser</p>
          <p className="mt-1 text-[8.5px] leading-none text-white/30">Loops · Instruments · Templates</p>
        </div>
        <button
          type="button"
          onClick={() => setBrowserOpen(false)}
          aria-label="Close browser"
          title="Close browser (B)"
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex shrink-0 gap-1 p-2 pb-1" role="tablist" aria-label="Browser categories">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-1 py-2 text-[9.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
              tab === id ? 'bg-white/[0.09] text-white shadow-inset' : 'text-white/38 hover:bg-white/[0.04] hover:text-white/75'
            }`}
          >
            <Icon size={12} className={tab === id ? 'text-accent-300' : ''} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'loops' && (
        <div className="shrink-0 px-2 pb-1 pt-1.5">
          <label className="relative block">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-white/25" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search loops, genres, keys…"
              aria-label="Search loops"
              className="h-8 w-full rounded-lg border border-white/[0.06] bg-white/[0.03] pl-8 pr-2 text-[11px] text-white/85 placeholder:text-white/25 focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
          </label>
        </div>
      )}

      <div className="browser-scroll min-h-0 flex-1 overflow-y-auto p-2 pt-1">
        {tab === 'loops' && (
          <ul className="space-y-1.5">
            {loops.map((loop) => (
              <li
                key={loop.id}
                className="group rounded-xl border border-white/[0.05] bg-white/[0.018] p-2 transition-colors hover:border-white/[0.1] hover:bg-white/[0.035]"
                style={{ borderLeft: `3px solid ${loop.color}` }}
              >
                <div className="flex items-start gap-1.5">
                  <FileAudio size={13} className="mt-px shrink-0" style={{ color: loop.color }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold leading-tight text-white/85">{loop.name}</p>
                    <p className="mt-0.5 font-mono text-[8.5px] tabular-nums text-white/30">
                      {loop.genre} · {loop.bpm} BPM · {loop.musicalKey} · {loop.bars} bar{loop.bars > 1 ? 's' : ''}
                    </p>
                  </div>
                </div>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => previewLoop(loop)}
                    className="inline-flex h-6 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.05] text-[9px] font-semibold text-white/70 transition-colors hover:bg-white/[0.09] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                    aria-label={`Preview ${loop.name} groove`}
                  >
                    <Play size={10} fill="currentColor" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => addLoop(loop)}
                    className="inline-flex h-6 flex-1 items-center justify-center gap-1 rounded-md border border-accent/30 bg-accent/10 text-[9px] font-bold text-accent-300 transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                    aria-label={`Add ${loop.name} to timeline`}
                  >
                    <Plus size={11} />
                    Add to timeline
                  </button>
                </div>
              </li>
            ))}
            {loops.length === 0 && (
              <li className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[10px] text-white/30">
                No loops match “{query}”.
              </li>
            )}
          </ul>
        )}

        {tab === 'instruments' && (
          <ul className="space-y-1.5">
            {INSTRUMENT_PRESETS.map((instrument) => (
              <li key={instrument.id}>
                <button
                  type="button"
                  onClick={() => addInstrument(instrument)}
                  className="group flex w-full items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.018] p-2.5 text-left transition-colors hover:border-white/[0.1] hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  style={{ borderLeft: `3px solid ${instrument.color}` }}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: withAlpha(instrument.color, 0.12), color: instrument.color }}
                  >
                    {instrument.id === 'inst-drums' ? <Drum size={15} /> : instrument.id === 'inst-vocal' ? <Sparkles size={15} /> : <Piano size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-semibold text-white/85">{instrument.name}</span>
                    <span className="block text-[8.5px] uppercase tracking-[0.12em] text-white/28">
                      {instrument.id === 'inst-vocal' ? 'Audio channel' : 'MIDI channel'} · FX ready
                    </span>
                  </span>
                  <Plus size={13} className="shrink-0 text-white/25 transition-colors group-hover:text-accent-300" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {tab === 'templates' && (
          <div>
            <ul className="space-y-1.5">
              {TEMPLATES.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => loadTemplate(template.id)}
                    className="group flex w-full items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.018] p-2.5 text-left transition-colors hover:border-white/[0.1] hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                    style={{ borderLeft: `3px solid ${template.color}` }}
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-bold"
                      style={{ backgroundColor: withAlpha(template.color, 0.12), color: template.color }}
                    >
                      {template.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-semibold text-white/85">{template.name}</span>
                      <span className="block truncate text-[9px] text-white/30">{template.detail}</span>
                    </span>
                    <span className="shrink-0 text-[8px] font-semibold uppercase tracking-[0.1em] text-white/25 transition-colors group-hover:text-accent-300">
                      Load
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 px-1 text-[9px] leading-relaxed text-white/25">
              Templates rebuild tracks, clips and tempo. Your previous session stays one
              <span className="text-white/50"> Ctrl+Z </span>
              away (undo history).
            </p>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-white/[0.06] px-3 py-2">
        <p className="flex items-center gap-1.5 text-[8.5px] text-white/25">
          <Disc3 size={10} className="text-accent-300/60" />
          100% offline library — no samples to download
        </p>
      </div>
    </aside>
  );
}
