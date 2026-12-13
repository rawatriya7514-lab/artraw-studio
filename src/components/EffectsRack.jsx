import React, { useEffect, useRef, useState } from 'react';
import { Activity, Power, RotateCcw, Sliders, Timer, Wand2, Waves } from 'lucide-react';
import { createFxChain, useDawStore } from '../store/useDawStore';
import { clamp, withAlpha } from '../lib/format';
import { PLUGIN_CATALOG, PLUGIN_CATEGORIES } from '../lib/plugins';
import { Range } from './ui/Controls';

const DEFAULTS = createFxChain();

const PRESETS = [
  { name: 'Clean', fx: { eq: { on: true, low: 0, mid: 0, high: 0 }, compressor: { on: true, threshold: -16, ratio: 2 }, reverb: { on: false, mix: 16, decay: 2.2 }, delay: { on: false, time: 260, feedback: 22 } } },
  { name: 'Vocal Air', fx: { eq: { on: true, low: -2, mid: 2.5, high: 3.5, air: 3 }, compressor: { on: true, threshold: -24, ratio: 3.5 }, reverb: { on: true, mix: 16, decay: 2.7 }, delay: { on: false, time: 280, feedback: 26 } } },
  { name: 'Lo-Fi', fx: { eq: { on: true, low: 2.5, mid: -2, high: -7 }, compressor: { on: true, threshold: -28, ratio: 6 }, reverb: { on: true, mix: 30, decay: 1.7 }, delay: { on: true, time: 210, feedback: 34 } } },
  { name: 'Wide', fx: { eq: { on: true, low: 1, mid: -1.5, high: 2 }, compressor: { on: true, threshold: -18, ratio: 2.5 }, reverb: { on: true, mix: 28, decay: 4.2 }, delay: { on: true, time: 340, feedback: 32 } } },
  { name: 'Analog Drive', fx: { saturation: { on: true, drive: 42, tone: 6500, mix: 55 }, distortion: { on: true, drive: 38, tone: 4200, mix: 34 } } },
  { name: 'Lo-Fi Crush', fx: { bitcrush: { on: true, bits: 6, mix: 65 }, eq: { on: true, low: 2, mid: -1, high: -5 }, saturation: { on: true, drive: 30, tone: 5000, mix: 40 } } },
  { name: 'Wide Mod', fx: { chorus: { on: true, rate: 1.1, depth: 50, mix: 45 }, imager: { on: true, width: 135 } } },
  { name: 'Vocal Polish', fx: { gate: { on: true, threshold: -46 }, compressor: { on: true, threshold: -22, ratio: 3.5 }, limiter: { on: true, ceiling: -1.5 }, reverb: { on: true, mix: 14, decay: 2.5 } } },
  { name: 'Funk Wah', fx: { wah: { on: true, freq: 1100, rate: 1.6, depth: 65, mix: 70 }, autopan: { on: true, rate: 2.2, depth: 35 } } },
];

const CATEGORY_ICONS = { Dynamics: Activity, Space: Waves, 'Time': Timer };

function ParamVisual({ plugin, fx, color }) {
  const bars = plugin.params.slice(0, 5);
  return (
    <div className="flex h-[30px] items-end gap-[3px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25 px-2 pb-1.5 pt-1">
      {bars.map((param) => {
        const value = fx[param.key] ?? DEFAULTS[plugin.key]?.[param.key] ?? param.min;
        const frac = clamp((value - param.min) / (param.max - param.min || 1), 0.04, 1);
        return (
          <span
            key={param.key}
            className="min-w-0 flex-1 rounded-[1px]"
            style={{ height: `${frac * 100}%`, backgroundColor: withAlpha(color, 0.25 + frac * 0.6) }}
          />
        );
      })}
    </div>
  );
}

function EqVisual({ low, mid, high, presence = 0, air = 0, color }) {
  const y = (gain) => 15.5 - clamp(gain, -12, 12) * 0.88;
  const yLow = y(low); const yMid = y(mid); const yPres = y(presence); const yHigh = y(high); const yAir = y(air);
  const curve = `M 0 ${yLow} C 10 ${yLow}, 16 ${yMid}, 30 ${yMid} S 44 ${yPres}, 55 ${yPres} S 72 ${yHigh}, 84 ${yHigh} S 94 ${yAir}, 100 ${yAir}`;
  return (
    <div className="relative h-[30px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25">
      <svg viewBox="0 0 100 31" className="h-full w-full" preserveAspectRatio="none" aria-hidden="true">
        {[25, 50, 75].map((x) => (<line key={x} x1={x} y1="0" x2={x} y2="31" stroke="rgba(255,255,255,0.045)" strokeWidth="0.5" />))}
        <line x1="0" y1="15.5" x2="100" y2="15.5" stroke="rgba(255,255,255,0.07)" strokeWidth="0.5" strokeDasharray="2 3" />
        <path d={`${curve} L 100 31 L 0 31 Z`} fill={withAlpha(color, 0.1)} />
        <path d={curve} fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
        {[[8, yLow], [32, yMid], [55, yPres], [78, yHigh], [94, yAir]].map(([x, cy], i) => (
          <circle key={i} cx={x} cy={cy} r="1.5" fill={color} stroke="#0b0e14" strokeWidth="0.7" />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-x-1.5 bottom-0.5 flex justify-between font-mono text-[5px] uppercase tracking-wider text-white/20">
        <span>Low</span><span>Mid</span><span>Pres</span><span>High</span><span>Air</span>
      </div>
    </div>
  );
}

function ReverbVisual({ decay, color }) {
  const exponent = clamp(1.7 - decay * 0.17, 0.4, 1.6);
  return (
    <div className="flex h-[30px] items-end gap-[2px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25 px-1.5 pb-1.5 pt-1">
      {Array.from({ length: 24 }, (_, index) => {
        const height = Math.max(8, Math.pow(1 - index / 26, exponent) * 100);
        return <span key={index} className="min-w-0 flex-1 rounded-[1px]" style={{ height: `${height}%`, backgroundColor: withAlpha(color, Math.max(0.12, 0.85 - index * 0.03)) }} />;
      })}
    </div>
  );
}

function DelayVisual({ feedback, color }) {
  return (
    <div className="flex h-[30px] items-center gap-1.5 overflow-hidden rounded-md border border-white/[0.04] bg-black/25 px-2">
      <span className="h-px flex-1 bg-white/10" />
      {Array.from({ length: 6 }, (_, index) => {
        const strength = Math.pow(feedback / 100, index) * 0.9 + 0.08;
        const size = 3 + (1 - index / 7) * 4;
        return (
          <span key={index} className="flex items-center gap-1.5">
            <span className="rounded-full" style={{ width: size, height: size, backgroundColor: withAlpha(color, Math.min(0.95, strength)), boxShadow: `0 0 ${6 + (1 - strength) * 2}px ${withAlpha(color, strength * 0.35)}` }} />
            <span className="h-px w-3 bg-white/10" />
          </span>
        );
      })}
    </div>
  );
}

function CompressorVisual({ threshold, ratio, color }) {
  const t = clamp((threshold + 48) / 48, 0, 0.96);
  const points = [];
  for (let x = 0; x <= 100; x += 2) {
    const input = x / 100;
    const output = input <= t ? input : t + (input - t) / ratio;
    points.push([x, 30 - output * 28 - 1]);
  }
  const path = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  return (
    <div className="relative h-[30px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25">
      <svg viewBox="0 0 100 31" className="h-full w-full" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="30" x2="100" y2="30" stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" />
        <path d={`${path} L 100 31 L 0 31 Z`} fill={withAlpha(color, 0.07)} />
        <path d={path} fill="none" stroke={color} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={t * 100} cy={30 - t * 28 - 1} r="1.6" fill={color} stroke="#0b0e14" strokeWidth="0.7" />
      </svg>
      <span className="pointer-events-none absolute bottom-0.5 left-1.5 font-mono text-[5px] uppercase tracking-wider text-white/20">In</span>
      <span className="pointer-events-none absolute right-1.5 top-0.5 font-mono text-[5px] uppercase tracking-wider text-white/20">Out</span>
    </div>
  );
}

function PluginCard({ plugin, track, updateFx }) {
  const fx = track.fx[plugin.key] || DEFAULTS[plugin.key] || { on: false };
  const enabled = Boolean(fx.on);
  const color = plugin.color;
  const Icon = plugin.key === 'eq' ? Sliders : plugin.key === 'compressor' || plugin.key === 'limiter' || plugin.key === 'multiband' || plugin.key === 'gate'
    ? Activity : plugin.key === 'reverb' ? Waves : plugin.key === 'delay' ? Timer : CATEGORY_ICONS[plugin.category] || Wand2;

  return (
    <div className={`flex min-h-0 flex-col rounded-xl border p-2.5 transition-all duration-200 ${enabled ? 'border-white/[0.07] bg-white/[0.028]' : 'border-white/[0.035] bg-white/[0.012] opacity-55'}`}>
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border" style={{ backgroundColor: withAlpha(color, enabled ? 0.14 : 0.06), borderColor: withAlpha(color, enabled ? 0.25 : 0.1), color: enabled ? color : 'rgba(255,255,255,0.3)' }}>
          <Icon size={12} strokeWidth={2.1} />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[9.5px] font-semibold leading-none text-white/80">{plugin.title}</h4>
          <p className="mt-1 truncate text-[6.5px] font-medium uppercase tracking-[0.12em] text-white/25">{enabled ? plugin.category : 'Bypassed'}</p>
        </div>
        <button
          type="button"
          onClick={() => updateFx(track.id, plugin.key, { on: !enabled })}
          aria-pressed={enabled}
          aria-label={`${enabled ? 'Bypass' : 'Enable'} ${plugin.title}`}
          title={`${enabled ? 'Bypass' : 'Enable'} ${plugin.title}`}
          className="flex h-5 w-5 items-center justify-center rounded-[5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          style={{ color: enabled ? color : 'rgba(255,255,255,0.28)', backgroundColor: enabled ? withAlpha(color, 0.12) : 'rgba(255,255,255,0.03)', boxShadow: enabled ? `inset 0 0 0 1px ${withAlpha(color, 0.25)}` : 'inset 0 0 0 1px rgba(255,255,255,0.05)' }}
        >
          <Power size={10} />
        </button>
      </div>
      <p className="mt-1.5 truncate text-[7px] leading-tight text-white/30" title={plugin.desc}>{plugin.desc}</p>
      <div className="mt-1.5">
        {plugin.key === 'eq' && (fx.on || true) ? <EqVisual low={fx.low || 0} mid={fx.mid || 0} presence={fx.presence || 0} high={fx.high || 0} air={fx.air || 0} color={color} />
          : plugin.key === 'reverb' ? <ReverbVisual decay={fx.decay ?? 2.4} color={color} />
          : plugin.key === 'delay' ? <DelayVisual feedback={fx.feedback ?? 28} color={color} />
          : plugin.key === 'compressor' ? <CompressorVisual threshold={fx.threshold ?? -20} ratio={fx.ratio ?? 3} color={color} />
          : <ParamVisual plugin={plugin} fx={fx} color={color} />}
      </div>
      <div className="mt-1.5 space-y-1">
        {plugin.params.map((param) => {
          const value = fx[param.key] ?? DEFAULTS[plugin.key]?.[param.key] ?? param.min;
          return (
            <div key={param.key} className="flex items-center gap-2">
              <span className="w-[34px] shrink-0 text-[6.5px] font-semibold uppercase tracking-[0.08em] text-white/28">{param.label}</span>
              <Range
                value={value} min={param.min} max={param.max} step={param.step}
                onChange={(v) => updateFx(track.id, plugin.key, { [param.key]: v })}
                color={color} disabled={!enabled} label={`${plugin.title} ${param.label}`}
                className="range-sm min-w-0 flex-1"
              />
              <span className="w-[34px] shrink-0 text-right font-mono text-[7px] tabular-nums text-white/40">{param.format(value)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EffectsRack() {
  const track = useDawStore((state) => state.tracks.find((item) => item.id === state.selectedTrackId));
  const updateFx = useDawStore((state) => state.updateFx);
  const [applied, setApplied] = useState('');
  const [filter, setFilter] = useState('All');
  const timer = useRef(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const flash = (message) => {
    if (timer.current) clearTimeout(timer.current);
    setApplied(message);
    timer.current = setTimeout(() => setApplied(''), 2000);
  };

  if (!track) {
    return <div className="flex h-full items-center justify-center text-[10px] text-white/30">Select a track to open its effects rack</div>;
  }

  const activeCount = PLUGIN_CATALOG.filter((plugin) => track.fx[plugin.key]?.on).length;
  const visible = filter === 'All' ? PLUGIN_CATALOG : PLUGIN_CATALOG.filter((plugin) => plugin.category === filter);

  const applyPreset = (preset) => {
    Object.entries(preset.fx).forEach(([key, patch]) => updateFx(track.id, key, patch));
    flash(`${preset.name} preset applied`);
  };

  const resetChain = () => {
    const fresh = createFxChain();
    Object.entries(fresh).forEach(([key, patch]) => updateFx(track.id, key, patch));
    flash('Effects chain reset');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-white/[0.05] px-2.5 py-1.5 no-scrollbar sm:px-3">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: track.color }} />
          <span className="max-w-[92px] truncate text-[9px] font-semibold text-white/65">{track.name}</span>
          <span className="rounded-full border border-white/[0.06] bg-white/[0.025] px-1.5 py-px font-mono text-[6.5px] text-white/30">
            {activeCount}/{PLUGIN_CATALOG.length} active
          </span>
        </div>
        <span className="hidden h-4 w-px shrink-0 bg-white/[0.08] sm:block" />
        <span className="hidden shrink-0 items-center gap-1 text-[6.5px] font-semibold uppercase tracking-[0.14em] text-white/25 sm:flex">
          <Wand2 size={9} /> Preset
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {PRESETS.map((preset) => (
            <button key={preset.name} type="button" onClick={() => applyPreset(preset)} className="rounded-md border border-white/[0.06] bg-white/[0.025] px-1.5 py-1 text-[7.5px] font-medium text-white/45 transition-colors hover:border-accent/30 hover:bg-accent/10 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
              {preset.name}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {applied && <span className="animate-fade-in rounded-full bg-mint/10 px-2 py-0.5 text-[7px] font-medium text-mint/90">{applied}</span>}
          <button type="button" onClick={resetChain} title="Reset all effects" aria-label="Reset effects chain" className="flex h-6 w-6 items-center justify-center rounded-md text-white/30 transition-colors hover:bg-white/[0.06] hover:text-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
            <RotateCcw size={11} />
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.04] px-2.5 py-1.5 no-scrollbar sm:px-3" role="tablist" aria-label="Plugin categories">
        {['All', ...PLUGIN_CATEGORIES].map((category) => (
          <button
            key={category} type="button" role="tab" aria-selected={filter === category} onClick={() => setFilter(category)}
            className={`shrink-0 rounded-md px-2 py-1 text-[7.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${filter === category ? 'bg-accent/15 text-accent-300 ring-1 ring-inset ring-accent/30' : 'text-white/40 hover:text-white/75'}`}
          >
            {category}
          </button>
        ))}
        <span className="ml-auto hidden shrink-0 text-[7px] text-white/25 sm:inline">{PLUGIN_CATALOG.length} native plugins · BandLab-style suite</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {visible.map((plugin) => (
            <PluginCard key={plugin.key} plugin={plugin} track={track} updateFx={updateFx} />
          ))}
        </div>
      </div>
    </div>
  );
}
