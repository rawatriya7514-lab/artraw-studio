import React from 'react';
import { ChevronDown, ChevronUp, Cpu, SlidersHorizontal, Wand2 } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { withAlpha } from '../lib/format';
import { Mixer } from './Mixer';
import { EffectsRack } from './EffectsRack';
import { EnginePanel } from './EnginePanel';

export function BottomDrawer() {
  const open = useDawStore((state) => state.drawerOpen);
  const tab = useDawStore((state) => state.drawerTab);
  const setTab = useDawStore((state) => state.setDrawerTab);
  const toggleDrawer = useDawStore((state) => state.toggleDrawer);
  const track = useDawStore((state) => state.tracks.find((item) => item.id === state.selectedTrackId));
  const activeFx = track ? Object.values(track.fx).filter((effect) => effect.on).length : 0;

  const openFx = () => setTab('fx');

  return (
    <section
      className={`flex shrink-0 flex-col overflow-hidden border-t border-white/[0.07] bg-[#0b0e14] transition-[height] duration-300 ease-out ${
        open ? 'h-[264px] sm:h-[300px] xl:h-[322px]' : 'h-11'
      }`}
      aria-label="Mixer, effects and engine panel"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-white/[0.055] bg-[#0b0e14] px-2 sm:px-3">
        <div role="tablist" aria-label="Bottom panel views" className="flex items-center gap-1">
          <button
            role="tab"
            aria-selected={tab === 'mixer'}
            type="button"
            onClick={() => setTab('mixer')}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
              tab === 'mixer' ? 'bg-white/[0.085] text-white' : 'text-white/38 hover:bg-white/[0.04] hover:text-white/75'
            }`}
          >
            <SlidersHorizontal size={13} className={tab === 'mixer' ? 'text-accent-300' : ''} />
            Mixer
            <span className="hidden font-mono text-[8px] font-normal text-white/25 sm:inline">M</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === 'fx'}
            type="button"
            onClick={() => setTab('fx')}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
              tab === 'fx' ? 'bg-white/[0.085] text-white' : 'text-white/38 hover:bg-white/[0.04] hover:text-white/75'
            }`}
          >
            <Wand2 size={13} className={tab === 'fx' ? 'text-accent-300' : ''} />
            FX Rack
            <span className="flex h-[13px] min-w-[13px] items-center justify-center rounded-full bg-white/[0.06] px-1 font-mono text-[7px] text-white/35">
              {activeFx}
            </span>
          </button>
          <button
            role="tab"
            aria-selected={tab === 'engine'}
            type="button"
            onClick={() => setTab('engine')}
            className={`relative flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
              tab === 'engine' ? 'bg-white/[0.085] text-white' : 'text-white/38 hover:bg-white/[0.04] hover:text-white/75'
            }`}
          >
            <Cpu size={13} className={tab === 'engine' ? 'text-accent-300' : ''} />
            Engine
            <span className="hidden font-mono text-[8px] font-normal text-white/25 sm:inline">E</span>
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2">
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
            aria-label={open ? 'Collapse mixer and effects' : 'Expand mixer and effects'}
            title={open ? 'Collapse panel' : 'Expand panel'}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      <div className={`min-h-0 flex-1 ${open ? 'block' : 'hidden'}`} role="tabpanel">
        {tab === 'mixer' ? <Mixer onOpenFx={openFx} /> : tab === 'fx' ? <EffectsRack /> : <EnginePanel />}
      </div>
    </section>
  );
}
