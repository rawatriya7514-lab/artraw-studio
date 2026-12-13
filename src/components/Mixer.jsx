import React from 'react';
import { CirclePlus, SlidersHorizontal, Volume2 } from 'lucide-react';
import { useDawStore, getAudibleTrackIds } from '../store/useDawStore';
import { audioEngine } from '../audio/engine';
import { clamp, dbFromFader, panLabel, withAlpha } from '../lib/format';
import { PLUGIN_CATALOG } from '../lib/plugins';
import { Fader, Knob } from './ui/Controls';

const STATE_BUTTONS = [
  { key: 'muted', label: 'M', title: 'Mute', active: 'bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/50' },
  { key: 'solo', label: 'S', title: 'Solo', active: 'bg-sky-400/25 text-sky-300 ring-1 ring-sky-400/50' },
  { key: 'armed', label: 'R', title: 'Arm for record', active: 'bg-red-500/25 text-red-300 ring-1 ring-red-400/50' },
];

const INSERT_SHORT_LABELS = {
  eq: 'EQ', gate: 'GATE', saturation: 'SAT', distortion: 'DIST', multiband: 'MB',
  compressor: 'COMP', limiter: 'LIM', chorus: 'CHO', flanger: 'FLG', phaser: 'PHS',
  tremolo: 'TREM', autopan: 'APAN', ringmod: 'RING', wah: 'WAH', pitch: 'PITCH',
  bitcrush: 'CRUSH', imager: 'WIDE', reverb: 'REV', delay: 'DLY',
};
// Every native BandLab-style plugin gets a mixer insert slot (horizontally scrollable on the strip).
const INSERT_SLOTS = PLUGIN_CATALOG.map((plugin) => ({
  key: plugin.key,
  label: INSERT_SHORT_LABELS[plugin.key] || plugin.title.toUpperCase().slice(0, 5),
  color: plugin.color,
}));

/** True stereo meter with peak tick + latching clip LED (click resets). */
function StereoMeter({ meter, active = false, clipped = false, onReset, height = 88, label }) {
  const left = active ? clamp(meter?.left ?? meter?.level ?? 0, 0, 1) : 0;
  const right = active ? clamp(meter?.right ?? meter?.level ?? 0, 0, 1) : 0;
  const peak = clamp(meter?.peak ?? Math.max(left, right), 0, 1);
  return (
    <button
      type="button"
      onClick={(event) => { event.stopPropagation(); onReset?.(); }}
      title={label || 'Stereo level meter — click to reset clip LED'}
      aria-label={label || 'Stereo level meter'}
      className="flex shrink-0 cursor-pointer flex-col items-center gap-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
    >
      <span
        className={`h-[5px] w-[5px] rounded-full transition-colors ${clipped ? 'bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.9)]' : 'bg-white/10'}`}
        aria-hidden="true"
      />
      <span className="relative flex items-end gap-[2px]" style={{ height }}>
        {[left, right].map((value, channel) => (
          <span key={channel} className="relative h-full w-[4px] overflow-hidden rounded-full bg-white/[0.055]">
            <span
              className="absolute inset-x-0 bottom-0 rounded-full"
              style={{
                height: `${Math.max(2, value * 100)}%`,
                background: 'linear-gradient(to top, #34d399 0%, #a3e635 55%, #fbbf24 78%, #f87171 100%)',
                opacity: active ? 0.95 : 0.4,
                transition: 'height 70ms linear',
              }}
            />
          </span>
        ))}
        <span
          className="pointer-events-none absolute -right-[3px] h-px w-[7px] bg-red-300/90"
          style={{ bottom: `${peak * 100}%` }}
          aria-hidden="true"
        />
      </span>
    </button>
  );
}

function KnobField({ label, children, readout }) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      {children}
      <span className="text-[5.5px] font-semibold uppercase tracking-[0.1em] text-white/28">{label}</span>
      {readout != null && (
        <span className="-mt-0.5 font-mono text-[6.5px] tabular-nums text-white/38">{readout}</span>
      )}
    </div>
  );
}

function ChannelStrip({ track, index, selected, audible, onOpenFx, meter }) {
  const playing = useDawStore((state) => state.transport.playing);
  const selectTrack = useDawStore((state) => state.selectTrack);
  const updateTrack = useDawStore((state) => state.updateTrack);
  const setVolume = useDawStore((state) => state.setVolume);
  const setPan = useDawStore((state) => state.setPan);
  const setPreGain = useDawStore((state) => state.setPreGain);
  const togglePhase = useDawStore((state) => state.togglePhase);
  const setWidth = useDawStore((state) => state.setWidth);
  const setSend = useDawStore((state) => state.setSend);
  const toggleMute = useDawStore((state) => state.toggleMute);
  const toggleSolo = useDawStore((state) => state.toggleSolo);
  const toggleArm = useDawStore((state) => state.toggleArm);
  const updateFx = useDawStore((state) => state.updateFx);
  const toggleAutomation = useDawStore((state) => state.toggleAutomation);
  const recordAutomationPoint = useDawStore((state) => state.recordAutomationPoint);
  const clearAutomation = useDawStore((state) => state.clearAutomation);

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(track.name);
  const [clipLatched, setClipLatched] = React.useState(false);

  React.useEffect(() => { if (meter?.clip) setClipLatched(true); }, [meter?.clip]);
  React.useEffect(() => { if (!editing) setDraft(track.name); }, [track.name, editing]);

  const activeFx = Object.values(track.fx || {}).filter((effect) => effect?.on).length;
  const automationPoints = track.automation || [];
  const automationOn = Boolean(track.automationOn);
  const sparkMaxBeat = Math.max(16, ...automationPoints.map((p) => p.beat || 0));
  const sparkPoints = automationPoints
    .map((p) => `${((p.beat / sparkMaxBeat) * 58 + 1).toFixed(1)},${(13 - (clamp(p.volume, 0, 100) / 100) * 11).toFixed(1)}`)
    .join(' ');

  const handleFader = (value) => {
    setVolume(track.id, value);
    // Write-mode: while transport runs and this channel's automation is on, fader moves become points.
    const state = useDawStore.getState();
    if (automationOn && state.transport.playing) {
      const beat = audioEngine.playing ? audioEngine.getPosition() : state.playhead;
      recordAutomationPoint(track.id, beat, value);
    }
  };

  const toggleState = (key) => {
    selectTrack(track.id);
    if (key === 'muted') toggleMute(track.id);
    if (key === 'solo') toggleSolo(track.id);
    if (key === 'armed') toggleArm(track.id);
  };

  const commitName = () => {
    const name = draft.trim().slice(0, 32);
    if (name) updateTrack(track.id, { name });
    setEditing(false);
  };

  const preGainDb = track.preGainDb ?? 0;
  const width = track.width ?? 100;

  return (
    <div
      onClick={() => selectTrack(track.id)}
      onDoubleClick={() => { selectTrack(track.id); onOpenFx(); }}
      className={`relative flex w-[92px] shrink-0 cursor-default flex-col items-center rounded-xl border px-1.5 pb-1.5 pt-2 transition-colors sm:w-[100px] sm:px-2 ${
        selected ? 'bg-white/[0.045]' : 'bg-white/[0.018] hover:bg-white/[0.032]'
      } ${track.muted ? 'opacity-75' : ''}`}
      style={{ borderColor: selected ? withAlpha(track.color, 0.45) : 'rgba(255,255,255,0.055)' }}
      title={`${track.name} — double-click to open FX`}
    >
      <span
        className="absolute inset-x-0 top-0 h-[2px] rounded-t-[11px]"
        style={{ backgroundColor: withAlpha(track.color, selected ? 0.9 : 0.4) }}
      />

      {/* Header: slot number, name (double-click rename), type/output */}
      <div className="flex w-full items-center gap-1 overflow-hidden">
        <span className="font-mono text-[6.5px] tabular-nums text-white/25">{String(index + 1).padStart(2, '0')}</span>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: track.muted ? '#4b5563' : track.color }} />
        {editing ? (
          <input
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onBlur={commitName}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') commitName();
              if (event.key === 'Escape') { setDraft(track.name); setEditing(false); }
            }}
            aria-label={`Rename ${track.name}`}
            className="min-w-0 flex-1 rounded bg-black/40 px-1 py-px text-[9px] font-semibold text-white outline-none ring-1 ring-accent/50"
          />
        ) : (
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); selectTrack(track.id); }}
            onDoubleClick={(event) => { event.stopPropagation(); setDraft(track.name); setEditing(true); }}
            title={`${track.name} — double-click to rename`}
            className={`truncate text-left text-[9px] font-semibold ${track.muted ? 'text-white/30' : 'text-white/82'}`}
          >
            {track.name}
          </button>
        )}
      </div>
      <div className="mt-0.5 flex w-full items-center justify-between">
        <span className="text-[6.5px] font-semibold uppercase tracking-[0.12em] text-white/22">
          {track.type === 'midi' ? 'Inst' : 'Audio'}
        </span>
        <span className="text-[6.5px] font-medium text-white/25">→ Master</span>
      </div>

      {/* Input stage: pre-gain trim + phase, pan + stereo width */}
      <div className="mt-1.5 flex w-full items-start justify-between px-0.5">
        <KnobField
          label="Pre"
          readout={`${preGainDb > 0 ? '+' : ''}${Number(preGainDb).toFixed(1)}dB`}
        >
          <Knob value={preGainDb} onChange={(v) => setPreGain(track.id, v)} min={-24} max={24} size={20} color={track.color} label={`${track.name} pre-gain`} showValue={false} defaultValue={0} />
        </KnobField>
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); selectTrack(track.id); togglePhase(track.id); }}
          aria-pressed={Boolean(track.phaseInvert)}
          aria-label={`Phase invert ${track.name}`}
          title="Phase invert (Ø)"
          className={`mt-1 flex h-[15px] w-[17px] items-center justify-center rounded-[3px] border text-[8px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
            track.phaseInvert
              ? 'border-transparent bg-red-500/25 text-red-300 ring-1 ring-red-400/50'
              : 'border-white/[0.06] bg-white/[0.02] text-white/30 hover:text-white/65'
          }`}
        >
          Ø
        </button>
        <KnobField label="Pan" readout={panLabel(track.pan)}>
          <Knob value={track.pan} onChange={(v) => setPan(track.id, v)} size={20} color={track.color} label={`${track.name} pan`} showValue={false} />
        </KnobField>
        <KnobField label="Width" readout={`${Math.round(width)}%`}>
          <Knob value={width} onChange={(v) => setWidth(track.id, v)} min={0} max={150} size={20} color={track.color} label={`${track.name} stereo width`} showValue={false} defaultValue={100} />
        </KnobField>
      </div>

      {/* Insert FX slots — click LED toggles, click label opens the rack */}
      <div className="mt-1.5 flex w-full gap-1 overflow-x-auto pb-0.5 no-scrollbar" aria-label={`${track.name} insert effects (scroll for more)`}>
        {INSERT_SLOTS.map((slot) => {
          const on = Boolean(track.fx[slot.key]?.on);
          return (
            <div
              key={slot.key}
              className="flex shrink-0 items-center gap-1 rounded-[4px] border px-1 py-[3px]"
              style={{
                borderColor: on ? withAlpha(slot.color, 0.35) : 'rgba(255,255,255,0.05)',
                backgroundColor: on ? withAlpha(slot.color, 0.09) : 'rgba(255,255,255,0.015)',
              }}
            >
              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); selectTrack(track.id); updateFx(track.id, slot.key, { on: !on }); }}
                aria-pressed={on}
                aria-label={`${on ? 'Bypass' : 'Enable'} ${slot.label} on ${track.name}`}
                title={`${on ? 'Bypass' : 'Enable'} ${slot.label}`}
                className="h-[7px] w-[7px] shrink-0 rounded-full transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
                style={{ backgroundColor: on ? slot.color : 'rgba(255,255,255,0.12)', boxShadow: on ? `0 0 5px ${slot.color}` : 'none' }}
              />
              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); selectTrack(track.id); onOpenFx(); }}
                title={`Open FX rack for ${track.name}`}
                className={`truncate text-[6px] font-bold tracking-[0.04em] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${on ? 'text-white/80' : 'text-white/32'}`}
              >
                {slot.label}
              </button>
            </div>
          );
        })}
      </div>

      {/* Sends + automation arm */}
      <div className="mt-1.5 flex w-full items-start justify-between px-1">
        <KnobField label="Rev snd" readout={`${Math.round(track.fx.reverb?.on ? track.fx.reverb.mix || 0 : 0)}%`}>
          <Knob
            value={track.fx.reverb?.on ? track.fx.reverb.mix || 0 : 0}
            onChange={(v) => setSend(track.id, 'reverb', v)}
            min={0} max={100} size={18} color="#38bdf8"
            label={`${track.name} reverb send`} showValue={false} defaultValue={0}
          />
        </KnobField>
        <KnobField label="Dly snd" readout={`${Math.round(track.fx.delay?.on ? track.fx.delay.mix ?? 24 : 0)}%`}>
          <Knob
            value={track.fx.delay?.on ? track.fx.delay.mix ?? 24 : 0}
            onChange={(v) => setSend(track.id, 'delay', v)}
            min={0} max={100} size={18} color="#fbbf24"
            label={`${track.name} delay send`} showValue={false} defaultValue={0}
          />
        </KnobField>
        <div className="flex flex-col items-center gap-0.5">
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); selectTrack(track.id); toggleAutomation(track.id); }}
            aria-pressed={automationOn}
            aria-label={`Volume automation ${automationOn ? 'on' : 'off'} for ${track.name}`}
            title={automationOn ? 'Automation read/write ON — move the fader while playing to write points; Alt-click clears' : 'Enable volume automation (record fader moves while playing)'}
            onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); clearAutomation(track.id); }}
            className={`flex h-[18px] items-center gap-1 rounded-[4px] border px-1.5 text-[6.5px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
              automationOn
                ? 'border-transparent bg-accent/20 text-accent-300 ring-1 ring-accent/40'
                : 'border-white/[0.06] bg-white/[0.02] text-white/30 hover:text-white/65'
            }`}
          >
            {automationOn && playing && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />}
            AUTO{automationPoints.length ? ` ${automationPoints.length}` : ''}
          </button>
          <span className="h-[13px] w-[60px]" aria-hidden="true">
            {automationPoints.length > 0 && (
              <svg viewBox="0 0 60 14" className="h-full w-full" preserveAspectRatio="none">
                <polyline points={sparkPoints} fill="none" stroke={track.color} strokeWidth="1.2" strokeLinejoin="round" />
                {automationPoints.map((p, i) => (
                  <circle key={i} cx={(p.beat / sparkMaxBeat) * 58 + 1} cy={13 - (clamp(p.volume, 0, 100) / 100) * 11} r="1" fill={track.color} />
                ))}
              </svg>
            )}
          </span>
        </div>
      </div>

      {/* Meter + fader */}
      <div className="mt-1 flex items-stretch gap-1.5">
        <StereoMeter
          meter={meter}
          active={playing && audible}
          clipped={clipLatched}
          onReset={() => setClipLatched(false)}
          height={92}
          label={`${track.name} stereo meter — click to reset clip`}
        />
        <Fader
          value={track.volume}
          onChange={handleFader}
          height={92}
          color={track.color}
          label={`${track.name} fader`}
        />
        <div className="flex flex-col items-center justify-between py-0.5 font-mono text-[5.5px] tabular-nums text-white/22" aria-hidden="true">
          <span>+6</span><span>0</span><span>-∞</span>
        </div>
      </div>

      <button
        type="button"
        onClick={(event) => { event.stopPropagation(); selectTrack(track.id); handleFader(76); }}
        title="Double-click / click to reset fader to 0 dB (76)"
        className="mt-0.5 h-3 font-mono text-[7.5px] tabular-nums text-white/35 transition-colors hover:text-white/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
      >
        {dbFromFader(track.volume)}{track.volume > 0 ? ' dB' : ''}
      </button>

      <div className="mt-auto w-full pt-1">
        <div className="mb-1 flex items-center justify-between border-t border-white/[0.05] pt-1 text-[6px] font-semibold uppercase tracking-[0.1em] text-white/20">
          <span>{activeFx} FX on</span>
          <span>Out → Master</span>
        </div>
        <div className="flex justify-center gap-1">
          {STATE_BUTTONS.map((state) => (
            <button
              key={state.key}
              type="button"
              onClick={(event) => { event.stopPropagation(); toggleState(state.key); }}
              aria-pressed={track[state.key]}
              aria-label={`${state.title} ${track.name}`}
              title={state.title}
              className={`flex h-[17px] w-[20px] items-center justify-center rounded-[4px] border text-[7.5px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
                track[state.key]
                  ? `${state.active} border-transparent`
                  : 'border-white/[0.06] bg-white/[0.02] text-white/30 hover:text-white/65'
              }`}
            >
              {state.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function MasterStrip({ meter, masterLevel }) {
  const master = useDawStore((state) => state.transport.master);
  const setMaster = useDawStore((state) => state.setMaster);
  const masterMono = useDawStore((state) => state.transport.masterMono);
  const masterDim = useDawStore((state) => state.transport.masterDim);
  const limiterOn = useDawStore((state) => state.transport.limiterOn);
  const setMasterMono = useDawStore((state) => state.setMasterMono);
  const setMasterDim = useDawStore((state) => state.setMasterDim);
  const setLimiterOn = useDawStore((state) => state.setLimiterOn);
  const playing = useDawStore((state) => state.transport.playing);
  const tracks = useDawStore((state) => state.tracks);
  const anyAudible = getAudibleTrackIds(tracks).length > 0;
  const [clipLatched, setClipLatched] = React.useState(false);
  const prevMaster = React.useRef(82);

  React.useEffect(() => { if (meter?.clip) setClipLatched(true); }, [meter?.clip]);

  const peakDb = meter?.peak > 0 ? `${(20 * Math.log10(Math.min(1.5, meter.peak))).toFixed(1)} dBFS` : '-∞ dBFS';
  const toggles = [
    { label: 'LIM', title: 'Master limiter', on: limiterOn, onToggle: () => setLimiterOn(!limiterOn) },
    { label: 'MONO', title: 'Mono sum (check mix in mono)', on: masterMono, onToggle: () => setMasterMono(!masterMono) },
    { label: 'DIM', title: 'Dim output −12 dB', on: masterDim, onToggle: () => setMasterDim(!masterDim) },
  ];

  return (
    <div className="flex w-[96px] shrink-0 flex-col items-center rounded-xl border border-accent/20 bg-gradient-to-b from-accent/[0.085] to-white/[0.012] px-1.5 py-2 sm:w-[106px] sm:px-2">
      <div className="flex w-full items-center justify-between">
        <span className="text-[8px] font-bold uppercase tracking-[0.12em] text-accent-300">Master</span>
        <Volume2 size={11} className="text-accent-300/70" />
      </div>
      <span className="mt-0.5 self-start text-[6.5px] font-semibold uppercase tracking-[0.14em] text-white/25">
        Stereo out
      </span>

      <div className="mt-1.5 flex w-full flex-col gap-1">
        {toggles.map((toggle) => (
          <button
            key={toggle.label}
            type="button"
            onClick={toggle.onToggle}
            aria-pressed={toggle.on}
            aria-label={`${toggle.title} ${toggle.on ? 'on' : 'off'}`}
            title={`${toggle.title} — ${toggle.on ? 'ON' : 'OFF'}`}
            className={`flex h-[15px] w-full items-center justify-between rounded-[4px] border px-1.5 text-[6.5px] font-bold tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
              toggle.on
                ? 'border-accent/35 bg-accent/15 text-accent-300'
                : 'border-white/[0.06] bg-white/[0.02] text-white/30 hover:text-white/65'
            }`}
          >
            <span>{toggle.label}</span>
            <span className={`h-1.5 w-1.5 rounded-full ${toggle.on ? 'bg-mint shadow-[0_0_5px_rgba(52,211,153,0.8)]' : 'bg-white/15'}`} />
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-stretch gap-1.5">
        <StereoMeter
          meter={meter || { level: masterLevel, left: masterLevel, right: masterLevel, peak: masterLevel }}
          active={playing && anyAudible}
          clipped={clipLatched}
          onReset={() => setClipLatched(false)}
          height={112}
          label="Master stereo meter — click to reset clip"
        />
        <Fader value={master} onChange={setMaster} height={112} color="#ff6b4a" label="Master output fader" />
        <div className="flex flex-col items-center justify-between py-0.5 font-mono text-[5.5px] tabular-nums text-white/22" aria-hidden="true">
          <span>+6</span><span>0</span><span>-∞</span>
        </div>
      </div>

      <span className="mt-1 font-mono text-[8px] tabular-nums text-white/45">{dbFromFader(master)} dB</span>
      <span className="font-mono text-[6.5px] tabular-nums text-white/30" title="Output peak">
        Peak {peakDb}
      </span>
      <button
        type="button"
        onClick={() => {
          if (master > 0) { prevMaster.current = master; setMaster(0); }
          else setMaster(prevMaster.current || 82);
        }}
        aria-pressed={master === 0}
        aria-label="Mute master output"
        title="Mute / restore master"
        className={`mt-1.5 flex h-[16px] w-[34px] items-center justify-center rounded-[4px] border text-[7px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
          master === 0
            ? 'border-transparent bg-amber-400/25 text-amber-300 ring-1 ring-amber-400/50'
            : 'border-white/[0.06] bg-white/[0.02] text-white/35 hover:text-white/70'
        }`}
      >
        M
      </button>
      <div className="mt-1.5 flex items-center gap-1 text-[6.5px] font-medium text-white/25">
        <span className="h-1 w-1 rounded-full bg-mint" />
        {limiterOn ? 'Limiter −1.4 dBFS' : 'Limiter off'}
      </div>
    </div>
  );
}

function ToolbarButton({ children, onClick, title, accent = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex h-[22px] shrink-0 items-center gap-1 rounded-md border px-2 text-[8px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        accent
          ? 'border-accent/30 bg-accent/10 text-accent-300 hover:bg-accent/20'
          : 'border-white/[0.06] bg-white/[0.025] text-white/45 hover:bg-white/[0.06] hover:text-white/80'
      }`}
    >
      {children}
    </button>
  );
}

export function Mixer({ onOpenFx }) {
  const tracks = useDawStore((state) => state.tracks);
  const selectedTrackId = useDawStore((state) => state.selectedTrackId);
  const addTrack = useDawStore((state) => state.addTrack);
  const playing = useDawStore((state) => state.transport.playing);
  const recording = useDawStore((state) => state.transport.recording);
  const autoMixVocals = useDawStore((state) => state.autoMixVocals);
  const muteAllTracks = useDawStore((state) => state.muteAllTracks);
  const unmuteAllTracks = useDawStore((state) => state.unmuteAllTracks);
  const clearAllSolos = useDawStore((state) => state.clearAllSolos);
  const centerAllPans = useDawStore((state) => state.centerAllPans);
  const unityMix = useDawStore((state) => state.unityMix);
  const resetMixer = useDawStore((state) => state.resetMixer);

  const audibleIds = React.useMemo(() => getAudibleTrackIds(tracks), [tracks]);
  const selectedTrack = tracks.find((track) => track.id === selectedTrackId);
  const [levels, setLevels] = React.useState({ master: 0, tracks: {}, meters: {}, masterMeter: null });

  React.useEffect(() => {
    if (!playing && !recording) {
      setLevels(audioEngine.getLevels());
      return undefined;
    }
    let frame = 0;
    let last = 0;
    const tick = (time) => {
      if (time - last > 45) {
        last = time;
        setLevels(audioEngine.getLevels());
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, recording]);

  const meterFor = (trackId) => {
    if (levels.meters?.[trackId]) return levels.meters[trackId];
    const level = levels.tracks?.[trackId];
    return level == null ? undefined : { level, left: level, right: level, peak: level, clip: false };
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Console toolbar: bulk mix actions, like FL/BandLab mixer header */}
      <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/[0.05] px-2.5 no-scrollbar sm:px-3">
        <span className="flex shrink-0 items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-white/60">
          <SlidersHorizontal size={11} className="text-accent-300" />
          Mixer
        </span>
        {selectedTrack && (
          <span className="hidden max-w-[110px] truncate text-[8px] text-white/35 md:inline">
            · {selectedTrack.name}
          </span>
        )}
        <span className="mx-1 h-4 w-px shrink-0 bg-white/[0.08]" />
        <ToolbarButton onClick={() => autoMixVocals()} title="Auto-mix the selected vocal track" accent>
          Auto-Mix Vocals
        </ToolbarButton>
        <ToolbarButton onClick={muteAllTracks} title="Mute every channel">Mute All</ToolbarButton>
        <ToolbarButton onClick={unmuteAllTracks} title="Unmute every channel">Unmute All</ToolbarButton>
        <ToolbarButton onClick={clearAllSolos} title="Clear all solo buttons">Clear Solo</ToolbarButton>
        <ToolbarButton onClick={centerAllPans} title="Center every pan knob">Center Pan</ToolbarButton>
        <ToolbarButton onClick={unityMix} title="Set every fader to 0 dB (76)">Unity 0 dB</ToolbarButton>
        <ToolbarButton onClick={resetMixer} title="Reset volume, pan, pre-gain, width, phase, mute and solo on all channels">Reset Mix</ToolbarButton>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
          <ToolbarButton onClick={() => addTrack('audio')} title="Add an audio channel">+ Audio</ToolbarButton>
          <ToolbarButton onClick={() => addTrack('midi')} title="Add a MIDI channel">+ MIDI</ToolbarButton>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="panel-grid flex min-w-0 flex-1 gap-1.5 overflow-x-auto overflow-y-hidden p-2.5 no-scrollbar sm:gap-2 sm:p-3">
          {tracks.map((track, index) => (
            <ChannelStrip
              key={track.id}
              track={track}
              index={index}
              selected={track.id === selectedTrackId}
              audible={audibleIds.includes(track.id)}
              onOpenFx={onOpenFx}
              meter={meterFor(track.id)}
            />
          ))}

          {tracks.length === 0 && (
            <div className="flex min-w-[220px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10">
              <SlidersHorizontal size={18} className="text-white/20" />
              <p className="text-[10px] text-white/35">No channels yet</p>
              <button
                type="button"
                onClick={() => addTrack('audio')}
                className="flex items-center gap-1 rounded-md border border-accent/30 px-2 py-1 text-[9px] font-semibold text-accent-300 hover:bg-accent/10"
              >
                <CirclePlus size={10} /> Add a track
              </button>
            </div>
          )}
        </div>

        <div className="shrink-0 overflow-y-auto border-l border-white/[0.07] bg-[#0b0e14] p-2 no-scrollbar sm:p-2.5">
          <MasterStrip meter={levels.masterMeter} masterLevel={levels.master} />
        </div>
      </div>
    </div>
  );
}
