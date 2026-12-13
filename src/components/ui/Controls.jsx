import React, { useRef } from 'react';
import { clamp, panLabel } from '../../lib/format';

const ICON_SIZES = {
  xs: 'h-6 w-6',
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-9 w-9',
};

const TONES = {
  default: 'text-white/55 hover:bg-white/[0.07] hover:text-white',
  quiet: 'text-white/35 hover:bg-white/[0.06] hover:text-white/80',
  accent: 'bg-accent/15 text-accent-300 ring-1 ring-inset ring-accent/30 hover:bg-accent/20',
  danger: 'bg-red-500/15 text-red-300 ring-1 ring-inset ring-red-400/30 hover:bg-red-500/20',
  active: 'bg-white/[0.09] text-white ring-1 ring-inset ring-white/10',
};

export function IconButton({
  label,
  active = false,
  tone = 'default',
  size = 'md',
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 disabled:cursor-not-allowed disabled:opacity-35 ${ICON_SIZES[size]} ${
        active ? TONES.accent : TONES[tone]
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Range({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  color = '#ff6b4a',
  label,
  className = '',
  disabled = false,
}) {
  const safe = clamp(Number(value) || 0, min, max);
  const percent = ((safe - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={safe}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(Number(event.target.value))}
      className={`range w-full ${className}`}
      style={{
        background: `linear-gradient(to right, ${color} 0%, ${color} ${percent}%, rgba(255,255,255,0.09) ${percent}%, rgba(255,255,255,0.09) 100%)`,
      }}
    />
  );
}

const polar = (cx, cy, radius, degrees) => {
  const radians = (degrees * Math.PI) / 180;
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
};

const arcPath = (cx, cy, radius, startAngle, endAngle) => {
  const start = polar(cx, cy, radius, startAngle);
  const end = polar(cx, cy, radius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
};

export function Knob({
  value = 0,
  onChange,
  min = -50,
  max = 50,
  size = 34,
  color = '#ff6b4a',
  label = 'Pan',
  showValue = true,
  defaultValue = 0,
  className = '',
}) {
  const drag = useRef(null);
  const safe = clamp(Number(value) || 0, min, max);
  const fraction = (safe - min) / (max - min);
  const center = size / 2;
  const radius = size / 2 - 3.5;
  const start = 135;
  const end = 135 + fraction * 270;
  const pointer = polar(center, center, radius - 1.5, end);
  const inner = polar(center, center, radius * 0.34, end);
  const outer = polar(center, center, radius * 0.78, end);

  const handlePointerDown = (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    drag.current = { x: event.clientX, y: event.clientY, value: safe };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (!drag.current) return;
    event.preventDefault();
    const deltaY = drag.current.y - event.clientY;
    const deltaX = event.clientX - drag.current.x;
    const delta = deltaY + deltaX * 0.35;
    const span = max - min;
    const next = clamp(drag.current.value + (delta / 150) * span, min, max);
    onChange(Math.round(next));
  };

  const handlePointerUp = (event) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const stepBy = (direction) => {
    const increment = Math.max(1, Math.round((max - min) / 50));
    onChange(clamp(Math.round(safe + direction * increment), min, max));
  };

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(safe)}
        aria-valuetext={panLabel(safe)}
        title={`${label}: ${panLabel(safe)} — drag or use arrow keys`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
            event.preventDefault();
            stepBy(1);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
            event.preventDefault();
            stepBy(-1);
          } else if (event.key === 'Home') {
            event.preventDefault();
            onChange(defaultValue);
          }
        }}
        className="cursor-ns-resize touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle cx={center} cy={center} r={radius + 2.5} fill="rgba(255,255,255,0.025)" />
          <path
            d={arcPath(center, center, radius, start, start + 270)}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {fraction > 0.004 && (
            <path
              d={arcPath(center, center, radius, start, end)}
              fill="none"
              stroke={color}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          )}
          <line
            x1={inner.x}
            y1={inner.y}
            x2={outer.x}
            y2={outer.y}
            stroke={color}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx={pointer.x} cy={pointer.y} r="2.2" fill={color} />
          <circle cx={center} cy={center} r={radius * 0.16} fill="rgba(255,255,255,0.16)" />
        </svg>
      </div>
      {showValue && (
        <span className="min-w-[16px] font-mono text-[10px] font-medium tabular-nums text-white/45">
          {panLabel(safe)}
        </span>
      )}
    </div>
  );
}

export function Fader({
  value = 76,
  onChange,
  height = 104,
  color = '#ff6b4a',
  label = 'Volume fader',
  className = '',
}) {
  const trackRef = useRef(null);
  const dragging = useRef(false);
  const safe = clamp(Number(value) || 0, 0, 100);

  const update = (event) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = 1 - clamp((event.clientY - rect.top) / rect.height, 0, 1);
    onChange(Math.round(ratio * 100));
  };

  const handlePointerDown = (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    update(event);
  };

  const handlePointerMove = (event) => {
    if (!dragging.current) return;
    event.preventDefault();
    update(event);
  };

  const handlePointerUp = (event) => {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safe}
      title={`${label}: ${safe}%`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={() => onChange(76)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
          event.preventDefault();
          onChange(clamp(safe + 2, 0, 100));
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
          event.preventDefault();
          onChange(clamp(safe - 2, 0, 100));
        } else if (event.key === 'Home') {
          event.preventDefault();
          onChange(76);
        }
      }}
      className={`relative w-8 shrink-0 cursor-ns-resize touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 ${className}`}
      style={{ height }}
    >
      <div className="absolute left-1/2 top-0 h-full w-[3px] -translate-x-1/2 rounded-full bg-white/[0.07]" />
      <div
        className="absolute left-1/2 w-[3px] -translate-x-1/2 rounded-full"
        style={{ height: `${safe}%`, bottom: 0, background: color, boxShadow: `0 0 10px ${color}55` }}
      />
      {[0, 25, 50, 75, 100].map((tick) => (
        <span
          key={tick}
          className="absolute left-[calc(50%+7px)] h-px w-[5px] bg-white/15"
          style={{ bottom: `calc(${tick}% - 0.5px)` }}
        />
      ))}
      <div
        className="absolute left-1/2 flex h-[18px] w-[26px] -translate-x-1/2 items-center justify-center rounded-[5px] border border-white/15 bg-gradient-to-b from-[#323949] to-[#181d28] shadow-[0_2px_7px_rgba(0,0,0,0.65)]"
        style={{ bottom: `calc(${safe}% - 9px)` }}
      >
        <span className="h-[2px] w-3 rounded-full" style={{ background: color }} />
      </div>
    </div>
  );
}

export function Meter({ active = false, className = '', delay = 0, level }) {
  const hasLevel = Number.isFinite(level);
  return (
    <div className={`flex h-full items-end gap-[2px] ${className}`} aria-hidden="true">
      {[0, 1].map((channel) => (
        <div
          key={channel}
          className="relative h-full w-[4px] overflow-hidden rounded-full bg-white/[0.055]"
        >
          <div
            className={`absolute inset-x-0 bottom-0 rounded-full ${active && !hasLevel ? 'meter-bar' : ''}`}
            style={{
              height: hasLevel ? `${Math.max(2, Math.min(1, level) * 100)}%` : active ? '100%' : '3%',
              background: 'linear-gradient(to top, #34d399 0%, #a3e635 52%, #fbbf24 74%, #f87171 100%)',
              animationDelay: `${delay + channel * 0.17}s`,
              animationDuration: `${1.05 + channel * 0.24}s`,
              opacity: active ? 0.9 : 0.45,
              transition: hasLevel ? 'height 70ms linear' : undefined,
            }}
          />
        </div>
      ))}
    </div>
  );
}

export function SegmentedButton({ active, onClick, children, title, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        active ? 'bg-white/[0.1] text-white shadow-inset' : 'text-white/40 hover:text-white/75'
      } ${className}`}
    >
      {children}
    </button>
  );
}
