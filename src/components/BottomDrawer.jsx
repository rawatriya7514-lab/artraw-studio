import React from 'react';
import { ChevronDown, ChevronUp, Cpu, LayoutGrid, Piano, SlidersHorizontal, Wand2 } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { withAlpha } from '../lib/format';
import { Mixer } from './Mixer';
import { EffectsRack } from './EffectsRack';
import { EnginePanel } from './EnginePanel';
import { ChannelRack } from './ChannelRack';
import { PianoRoll } from './PianoRoll';

const TABS = [
  { id: 'rack', label: 'Channel Rack', icon: LayoutGrid, hint: 'G' },
  { id: 'piano', label: 'Piano Roll', icon: Piano, hint: 'P' },
  { id: 'mixer', label: 'Mixer', icon: SlidersHorizontal, hint: 'M' },
  { id: 'fx', label: 'FX Rack', icon: Wand2, hint: 'F' },
  { id: 'engine', label: 'Engine', icon: Cpu, hint: 'E' },
];

export function BottomDrawer() {
  const open = useDawStore((state) => state.drawerOpen);
  const tab = useDawStore((state) => state.drawerTab);
  const setTab = useDawStore((state) => state.setDrawerTab);
  const toggleDrawer = useDawStore((state) => state.toggleDrawer);
  const track = useDawStore((state) => state.tracks.find((item) => item.id === state.selectedTrackId));
  const activeFx = track ? Object.values(track.fx).filter((effect) => effect.on).length : 0;
  const noteCount = useDawStore((state) => {
    const clip = state.clips.find((item) => item.id === state.selectedClipId && item.kind === 'midi');
    return clip?.notes?.length || 0;
  });

  return (
    <section
      className={`flex shrink-0 flex-col overflow-hidden border-t border-white/[0.07] bg-[#0b0e14] transition-[height] duration-300 ease-out ${
        open
          ? tab === 'mixer'
            ? 'h-[368px] sm:h-[400px] xl:h-[424px]'
            : 'h-[300px] sm:h-[332px] xl:h-[352px]'
          : 'h-11'
      }`}
      aria-label="Channel rack, piano roll, mixer, effects and engine panel"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-white/[0.055] bg-gradient-to-b from-white/[0.025] to-transparent px-2 sm:px-3">
        <div role="tablist" aria-label="Bottom panel views" className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {TABS.map(({ id, label, icon: Icon, hint }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setTab(id)}
                className={`relative flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                  active
                    ? 'bg-gradient-to-b from-white/[0.12] to-white/[0.05] text-white shadow-inset'
                    : 'text-white/38 hover:bg-white/[0.04] hover:text-white/75'
                }`}
              >
                <Icon size={13} className={active ? 'text-accent-300' : ''} />
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{label.split(' ')[0]}</span>
                {id === 'fx' && (
                  <span className="flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-white/[0.06] px-1 font-mono text-[7px] text-white/35">
                    {activeFx}
                  </span>
                )}
                {id === 'piano' && noteCount > 0 && (
                  <span className="flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-lilac/20 px-1 font-mono text-[7px] text-lilac">
                    {noteCount}
                  </span>
                )}
                <span className="hidden font-mono text-[8px] font-normal text-white/25 lg:inline">{hint}</span>
                {active && <span className="absolute inset-x-2.5 -bottom-[5px] h-[2px] rounded-full bg-accent" />}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {track && (
            <div
              className="hidden items-center gap-1.5 rounded-full border px-2 py-1 sm:flex"
              style={{
                borderColor: withAlpha(track.color, 0.22),
                backgroundColor: withAlpha(track.color, 0.07),
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: track.color }} />
              <span className="max-w-[110px] truncate text-[8.5px] font-medium text-white/55">{track.name}</span>
              <span className="font-mono text-[7px] text-white/25">selected</span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleDrawer}
            aria-expanded={open}
            aria-label={open ? 'Collapse bottom panel' : 'Expand bottom panel'}
            title={open ? 'Collapse panel' : 'Expand panel'}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      <div className={`min-h-0 flex-1 ${open ? 'block' : 'hidden'}`} role="tabpanel">
        {tab === 'rack' ? (
          <ChannelRack />
        ) : tab === 'piano' ? (
          <PianoRoll />
        ) : tab === 'mixer' ? (
          <Mixer onOpenFx={() => setTab('fx')} />
        ) : tab === 'fx' ? (
          <EffectsRack />
        ) : (
          <EnginePanel />
        )}
      </div>
    </section>
  );
}
