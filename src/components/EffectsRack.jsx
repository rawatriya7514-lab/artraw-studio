import React, { useEffect, useRef, useState } from 'react';
import { Activity, Power, RotateCcw, Sliders, Timer, Wand2, Waves } from 'lucide-react';
import { createFxChain, useDawStore } from '../store/useDawStore';
import { clamp, withAlpha } from '../lib/format';
import { Range } from './ui/Controls';

const PRESETS = [
  {
    name: 'Clean',
    fx: {
      eq: { on: true, low: 0, mid: 0, high: 0 },
      compressor: { on: true, threshold: -16, ratio: 2 },
      reverb: { on: false, mix: 16, decay: 2.2 },
      delay: { on: false, time: 260, feedback: 22 },
    },
  },
  {
    name: 'Vocal Air',
    fx: {
      eq: { on: true, low: -2, mid: 2.5, high: 3.5 },
      compressor: { on: true, threshold: -24, ratio: 3.5 },
      reverb: { on: true, mix: 16, decay: 2.7 },
      delay: { on: false, time: 280, feedback: 26 },
    },
  },
  {
    name: 'Lo-Fi',
    fx: {
      eq: { on: true, low: 2.5, mid: -2, high: -7 },
      compressor: { on: true, threshold: -28, ratio: 6 },
      reverb: { on: true, mix: 30, decay: 1.7 },
      delay: { on: true, time: 210, feedback: 34 },
    },
  },
  {
    name: 'Wide',
    fx: {
      eq: { on: true, low: 1, mid: -1.5, high: 2 },
      compressor: { on: true, threshold: -18, ratio: 2.5 },
      reverb: { on: true, mix: 28, decay: 4.2 },
      delay: { on: true, time: 340, feedback: 32 },
    },
  },
];

function EffectSlider({ label, value, min, max, step = 1, onChange, color, disabled, format }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-[34px] shrink-0 text-[6.5px] font-semibold uppercase tracking-[0.08em] text-white/28">
        {label}
      </span>
      <Range
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={onChange}
        color={color}
        disabled={disabled}
        label={label}
        className="range-sm min-w-0 flex-1"
      />
      <span className="w-[30px] shrink-0 text-right font-mono text-[7px] tabular-nums text-white/40">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

function EffectCard({ title, subtitle, icon: Icon, color, enabled, onToggle, children }) {
  return (
    <div
      className={`flex min-h-0 flex-col rounded-xl border p-2.5 transition-all duration-200 ${
        enabled
          ? 'border-white/[0.07] bg-white/[0.028]'
          : 'border-white/[0.035] bg-white/[0.012] opacity-55'
      }`}
    >
      <div className="flex items-center gap-2">
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
          style={{
            backgroundColor: withAlpha(color, enabled ? 0.14 : 0.06),
            borderColor: withAlpha(color, enabled ? 0.25 : 0.1),
            color: enabled ? color : 'rgba(255,255,255,0.3)',
          }}
        >
          <Icon size={12} strokeWidth={2.1} />
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[9.5px] font-semibold leading-none text-white/80">{title}</h4>
          <p className="mt-1 truncate text-[6.5px] font-medium uppercase tracking-[0.12em] text-white/25">
            {enabled ? subtitle : 'Bypassed'}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={enabled}
          aria-label={`${enabled ? 'Bypass' : 'Enable'} ${title}`}
          title={`${enabled ? 'Bypass' : 'Enable'} ${title}`}
          className="flex h-5 w-5 items-center justify-center rounded-[5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          style={{
            color: enabled ? color : 'rgba(255,255,255,0.28)',
            backgroundColor: enabled ? withAlpha(color, 0.12) : 'rgba(255,255,255,0.03)',
            boxShadow: enabled ? `inset 0 0 0 1px ${withAlpha(color, 0.25)}` : 'inset 0 0 0 1px rgba(255,255,255,0.05)',
          }}
        >
          <Power size={10} />
        </button>
      </div>
      <div className="mt-2 flex-1">{children}</div>
    </div>
  );
}

function EqVisual({ low, mid, high, color }) {
  const y = (gain) => 15.5 - clamp(gain, -12, 12) * 0.88;
  const yLow = y(low);
  const yMid = y(mid);
  const yHigh = y(high);
  const curve = `M 0 ${yLow} C 12 ${yLow}, 20 ${yMid}, 36 ${yMid} S 62 ${yMid}, 72 ${yMid} S 90 ${yHigh}, 100 ${yHigh}`;

  return (
    <div className="relative h-[30px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25">
      <svg viewBox="0 0 100 31" className="h-full w-full" preserveAspectRatio="none" aria-hidden="true">
        {[25, 50, 75].map((x) => (
          <line key={x} x1={x} y1="0" x2={x} y2="31" stroke="rgba(255,255,255,0.045)" strokeWidth="0.5" />
        ))}
        <line x1="0" y1="15.5" x2="100" y2="15.5" stroke="rgba(255,255,255,0.07)" strokeWidth="0.5" strokeDasharray="2 3" />
        <path d={`${curve} L 100 31 L 0 31 Z`} fill={withAlpha(color, 0.1)} />
        <path d={curve} fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
        {[
          [10, yLow],
          [50, yMid],
          [90, yHigh],
        ].map(([x, cy]) => (
          <circle key={x} cx={x} cy={cy} r="1.5" fill={color} stroke="#0b0e14" strokeWidth="0.7" />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-x-1.5 bottom-0.5 flex justify-between font-mono text-[5px] uppercase tracking-wider text-white/20">
        <span>Low</span>
        <span>Mid</span>
        <span>High</span>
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
        return (
          <span
            key={index}
            className="min-w-0 flex-1 rounded-[1px]"
            style={{
              height: `${height}%`,
              backgroundColor: withAlpha(color, Math.max(0.12, 0.85 - index * 0.03)),
            }}
          />
        );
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
            <span
              className="rounded-full"
              style={{
                width: size,
                height: size,
                backgroundColor: withAlpha(color, Math.min(0.95, strength)),
                boxShadow: `0 0 ${6 + (1 - strength) * 2}px ${withAlpha(color, strength * 0.35)}`,
              }}
            />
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
  const kneeX = t * 100;
  const kneeY = 30 - t * 28 - 1;

  return (
    <div className="relative h-[30px] overflow-hidden rounded-md border border-white/[0.04] bg-black/25">
      <svg viewBox="0 0 100 31" className="h-full w-full" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="30" x2="100" y2="30" stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" />
        <line x1="0" y1="1" x2="100" y2="1" stroke="rgba(255,255,255,0.04)" strokeWidth="0.5" />
        <line x1={kneeX} y1="0" x2={kneeX} y2="31" stroke="rgba(255,255,255,0.1)" strokeWidth="0.5" strokeDasharray="2 2" />
        <path d={`${path} L 100 31 L 0 31 Z`} fill={withAlpha(color, 0.07)} />
        <path d={path} fill="none" stroke={color} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={kneeX} cy={kneeY} r="1.6" fill={color} stroke="#0b0e14" strokeWidth="0.7" />
      </svg>
      <span className="pointer-events-none absolute bottom-0.5 left-1.5 font-mono text-[5px] uppercase tracking-wider text-white/20">
        In
      </span>
      <span className="pointer-events-none absolute right-1.5 top-0.5 font-mono text-[5px] uppercase tracking-wider text-white/20">
        Out
      </span>
    </div>
  );
}

export function EffectsRack() {
  const track = useDawStore((state) => state.tracks.find((item) => item.id === state.selectedTrackId));
  const updateFx = useDawStore((state) => state.updateFx);
  const [applied, setApplied] = useState('');
  const timer = useRef(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const flash = (message) => {
    if (timer.current) clearTimeout(timer.current);
    setApplied(message);
    timer.current = setTimeout(() => setApplied(''), 2000);
  };

  if (!track) {
    return (
      <div className="flex h-full items-center justify-center text-[10px] text-white/30">
        Select a track to open its effects rack
      </div>
    );
  }

  const { eq, reverb, delay, compressor } = track.fx;
  const activeCount = Object.values(track.fx).filter((effect) => effect.on).length;

  const applyPreset = (preset) => {
    Object.entries(preset.fx).forEach(([key, patch]) => updateFx(track.id, key, patch));
    flash(`${preset.name} preset applied`);
  };

  const resetChain = () => {
    const fresh = createFxChain();
    Object.entries(fresh).forEach(([key, patch]) => updateFx(track.id, key, patch));
    flash('Effects chain reset');
  };

  const toggle = (key) => updateFx(track.id, key, { on: !track.fx[key].on });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-white/[0.05] px-2.5 py-1.5 no-scrollbar sm:px-3">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: track.color }} />
          <span className="max-w-[92px] truncate text-[9px] font-semibold text-white/65">{track.name}</span>
          <span className="rounded-full border border-white/[0.06] bg-white/[0.025] px-1.5 py-px font-mono text-[6.5px] text-white/30">
            {activeCount}/4 active
          </span>
        </div>

        <span className="hidden h-4 w-px shrink-0 bg-white/[0.08] sm:block" />
        <span className="hidden shrink-0 items-center gap-1 text-[6.5px] font-semibold uppercase tracking-[0.14em] text-white/25 sm:flex">
          <Wand2 size={9} />
          Preset
        </span>

        <div className="flex shrink-0 items-center gap-1">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => applyPreset(preset)}
              className="rounded-md border border-white/[0.06] bg-white/[0.025] px-1.5 py-1 text-[7.5px] font-medium text-white/45 transition-colors hover:border-accent/30 hover:bg-accent/10 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {preset.name}
            </button>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {applied && (
            <span className="animate-fade-in rounded-full bg-mint/10 px-2 py-0.5 text-[7px] font-medium text-mint/90">
              {applied}
            </span>
          )}
          <button
            type="button"
            onClick={resetChain}
            title="Reset all effects"
            aria-label="Reset effects chain"
            className="flex h-6 w-6 items-center justify-center rounded-md text-white/30 transition-colors hover:bg-white/[0.06] hover:text-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <RotateCcw size={11} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <EffectCard
            title="Equalizer"
            subtitle="3-band tone shaping"
            icon={Sliders}
            color="#ff6b4a"
            enabled={eq.on}
            onToggle={() => toggle('eq')}
          >
            <EqVisual low={eq.low} mid={eq.mid} high={eq.high} color="#ff6b4a" />
            <div className="mt-1.5 space-y-1">
              <EffectSlider label="Low" value={eq.low} min={-12} max={12} onChange={(value) => updateFx(track.id, 'eq', { low: value })} color="#ff6b4a" disabled={!eq.on} format={(value) => `${value > 0 ? '+' : ''}${value}`} />
              <EffectSlider label="Mid" value={eq.mid} min={-12} max={12} onChange={(value) => updateFx(track.id, 'eq', { mid: value })} color="#ff6b4a" disabled={!eq.on} format={(value) => `${value > 0 ? '+' : ''}${value}`} />
              <EffectSlider label="High" value={eq.high} min={-12} max={12} onChange={(value) => updateFx(track.id, 'eq', { high: value })} color="#ff6b4a" disabled={!eq.on} format={(value) => `${value > 0 ? '+' : ''}${value}`} />
            </div>
          </EffectCard>

          <EffectCard
            title="Reverb"
            subtitle="Room · Studio B"
            icon={Waves}
            color="#38bdf8"
            enabled={reverb.on}
            onToggle={() => toggle('reverb')}
          >
            <ReverbVisual decay={reverb.decay} color="#38bdf8" />
            <div className="mt-1.5 space-y-1">
              <EffectSlider label="Mix" value={reverb.mix} min={0} max={100} onChange={(value) => updateFx(track.id, 'reverb', { mix: value })} color="#38bdf8" disabled={!reverb.on} format={(value) => `${value}%`} />
              <EffectSlider label="Decay" value={reverb.decay} min={0.4} max={8} step={0.1} onChange={(value) => updateFx(track.id, 'reverb', { decay: value })} color="#38bdf8" disabled={!reverb.on} format={(value) => `${value.toFixed(1)}s`} />
            </div>
          </EffectCard>

          <EffectCard
            title="Delay"
            subtitle="Tempo echo · 1/8"
            icon={Timer}
            color="#fbbf24"
            enabled={delay.on}
            onToggle={() => toggle('delay')}
          >
            <DelayVisual feedback={delay.feedback} color="#fbbf24" />
            <div className="mt-1.5 space-y-1">
              <EffectSlider label="Time" value={delay.time} min={60} max={900} step={10} onChange={(value) => updateFx(track.id, 'delay', { time: value })} color="#fbbf24" disabled={!delay.on} format={(value) => `${value}ms`} />
              <EffectSlider label="Fdbk" value={delay.feedback} min={0} max={90} onChange={(value) => updateFx(track.id, 'delay', { feedback: value })} color="#fbbf24" disabled={!delay.on} format={(value) => `${value}%`} />
            </div>
          </EffectCard>

          <EffectCard
            title="Compressor"
            subtitle="Glue · 3.5:1"
            icon={Activity}
            color="#a78bfa"
            enabled={compressor.on}
            onToggle={() => toggle('compressor')}
          >
            <CompressorVisual threshold={compressor.threshold} ratio={compressor.ratio} color="#a78bfa" />
            <div className="mt-1.5 space-y-1">
              <EffectSlider label="Thresh" value={compressor.threshold} min={-48} max={0} onChange={(value) => updateFx(track.id, 'compressor', { threshold: value })} color="#a78bfa" disabled={!compressor.on} format={(value) => `${value}dB`} />
              <EffectSlider label="Ratio" value={compressor.ratio} min={1} max={12} step={0.5} onChange={(value) => updateFx(track.id, 'compressor', { ratio: value })} color="#a78bfa" disabled={!compressor.on} format={(value) => `${value}:1`} />
            </div>
          </EffectCard>
        </div>
      </div>
    </div>
  );
}
