import React from 'react';
import { SlidersHorizontal, Volume2 } from 'lucide-react';
import { useDawStore, getAudibleTrackIds } from '../store/useDawStore';
import { audioEngine } from '../audio/engine';
import { dbFromFader, panLabel, withAlpha } from '../lib/format';
import { Fader, Knob, Meter } from './ui/Controls';

const STATE_BUTTONS = [
  { key: 'muted', label: 'M', title: 'Mute', active: 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40' },
  { key: 'solo', label: 'S', title: 'Solo', active: 'bg-sky-400/20 text-sky-300 ring-1 ring-sky-400/40' },
  { key: 'armed', label: 'R', title: 'Arm', active: 'bg-red-500/20 text-red-300 ring-1 ring-red-400/40' },
];

function ChannelStrip({ track, index, selected, audible, onOpenFx, level }) {
  const playing = useDawStore((state) => state.transport.playing);
  const selectTrack = useDawStore((state) => state.selectTrack);
  const setVolume = useDawStore((state) => state.setVolume);
  const setPan = useDawStore((state) => state.setPan);
  const toggleMute = useDawStore((state) => state.toggleMute);
  const toggleSolo = useDawStore((state) => state.toggleSolo);
  const toggleArm = useDawStore((state) => state.toggleArm);

  const activeFx = Object.values(track.fx).filter((effect) => effect.on).length;

  const toggleState = (key) => {
    selectTrack(track.id);
    if (key === 'muted') toggleMute(track.id);
    if (key === 'solo') toggleSolo(track.id);
    if (key === 'armed') toggleArm(track.id);
  };

  return (
    <div
      onClick={() => selectTrack(track.id)}
      onDoubleClick={() => {
        selectTrack(track.id);
        onOpenFx();
      }}
      className={`relative flex w-[82px] shrink-0 cursor-default flex-col items-center rounded-xl border px-1.5 pb-1.5 pt-2 transition-colors sm:w-[90px] sm:px-2 ${
        selected ? 'bg-white/[0.045]' : 'bg-white/[0.018] hover:bg-white/[0.032]'
      }`}
      style={{ borderColor: selected ? withAlpha(track.color, 0.45) : 'rgba(255,255,255,0.055)' }}
      title={`${track.name} — double-click to open FX`}
    >
      <span
        className="absolute inset-x-0 top-0 h-[2px] rounded-t-[11px]"
        style={{ backgroundColor: withAlpha(track.color, selected ? 0.9 : 0.4) }}
      />
      <div className="flex w-full items-center gap-1 overflow-hidden">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: track.muted ? '#4b5563' : track.color }} />
        <span className={`truncate text-[9px] font-semibold ${track.muted ? 'text-white/30' : 'text-white/80'}`}>
          {track.name}
        </span>
      </div>

      <div className="mt-0.5 flex w-full items-center justify-between">
        <span className="text-[6.5px] font-semibold uppercase tracking-[0.12em] text-white/22">
          {track.type}
        </span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            selectTrack(track.id);
            onOpenFx();
          }}
          className="rounded px-1 text-[6.5px] font-semibold uppercase tracking-[0.1em] text-white/30 transition-colors hover:bg-white/[0.06] hover:text-accent-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          title={`Open FX rack for ${track.name}`}
        >
          {activeFx} FX
        </button>
      </div>

      <div className="mt-2 flex w-full items-center justify-center gap-0.5">
        <Knob
          value={track.pan}
          onChange={(value) => setPan(track.id, value)}
          size={22}
          color={track.color}
          label={`${track.name} pan`}
          showValue={false}
        />
        <span className="font-mono text-[7px] text-white/30">{panLabel(track.pan)}</span>
      </div>

      <div className="mt-1 flex items-stretch gap-2">
        <div className="w-[7px] shrink-0 py-[2px]">
          <Meter active={playing && audible} level={level} className="h-[92px] w-[7px]" delay={index * 0.09} />
        </div>
        <Fader
          value={track.volume}
          onChange={(value) => setVolume(track.id, value)}
          height={92}
          color={track.color}
          label={`${track.name} fader`}
        />
      </div>

      <span className="mt-0.5 h-3 font-mono text-[7.5px] tabular-nums text-white/32">{dbFromFader(track.volume)}</span>

      <div className="mt-auto w-full pt-1.5">
        <div className="mb-1 flex items-center justify-between border-t border-white/[0.05] pt-1 text-[6px] font-semibold uppercase tracking-[0.12em] text-white/20">
          <span>Out</span>
          <span>St 1–2</span>
        </div>
        <div className="flex justify-center gap-1">
          {STATE_BUTTONS.map((state) => (
            <button
              key={state.key}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggleState(state.key);
              }}
              aria-pressed={track[state.key]}
              aria-label={`${state.title} ${track.name}`}
              title={state.title}
              className={`flex h-[16px] w-[18px] items-center justify-center rounded-[3px] border text-[7px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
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

function MasterStrip({ level }) {
  const master = useDawStore((state) => state.transport.master);
  const setMaster = useDawStore((state) => state.setMaster);
  const playing = useDawStore((state) => state.transport.playing);
  const tracks = useDawStore((state) => state.tracks);
  const anyAudible = getAudibleTrackIds(tracks).length > 0;

  return (
    <div className="flex w-[92px] shrink-0 flex-col items-center rounded-xl border border-accent/20 bg-gradient-to-b from-accent/[0.085] to-white/[0.012] px-1.5 py-2 sm:w-[102px] sm:px-2">
      <div className="flex w-full items-center justify-between">
        <span className="text-[8px] font-bold uppercase tracking-[0.12em] text-accent-300">Master</span>
        <Volume2 size={11} className="text-accent-300/70" />
      </div>
      <span className="mt-0.5 self-start text-[6.5px] font-semibold uppercase tracking-[0.14em] text-white/25">
        Stereo out
      </span>

      <div className="mt-2.5 flex items-stretch gap-2">
        <div className="w-[7px] shrink-0">
          <Meter active={playing && anyAudible} level={level} className="h-[112px] w-[7px]" delay={0.36} />
        </div>
        <Fader
          value={master}
          onChange={setMaster}
          height={112}
          color="#ff6b4a"
          label="Master output fader"
        />
      </div>

      <span className="mt-1 font-mono text-[8px] tabular-nums text-white/40">{dbFromFader(master)} dB</span>
      <div className="mt-1 flex items-center gap-1 text-[6.5px] font-medium text-white/25">
        <span className="h-1 w-1 rounded-full bg-mint" />
        48 kHz / 24-bit
      </div>
    </div>
  );
}

export function Mixer({ onOpenFx }) {
  const tracks = useDawStore((state) => state.tracks);
  const selectedTrackId = useDawStore((state) => state.selectedTrackId);
  const addTrack = useDawStore((state) => state.addTrack);
  const playing = useDawStore((state) => state.transport.playing);
  const recording = useDawStore((state) => state.transport.recording);
  const audibleIds = React.useMemo(() => getAudibleTrackIds(tracks), [tracks]);
  const [levels, setLevels] = React.useState({ master: 0, tracks: {} });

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

  return (
    <div className="flex h-full min-h-0">
      <div className="panel-grid flex min-w-0 flex-1 gap-1.5 overflow-x-auto overflow-y-hidden p-2.5 no-scrollbar sm:gap-2 sm:p-3">
        {tracks.map((track, index) => (
          <ChannelStrip
            key={track.id}
            track={track}
            index={index}
            selected={track.id === selectedTrackId}
            audible={audibleIds.includes(track.id)}
            onOpenFx={onOpenFx}
            level={levels.tracks?.[track.id]}
          />
        ))}

        {tracks.length === 0 && (
          <div className="flex min-w-[220px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10">
            <SlidersHorizontal size={18} className="text-white/20" />
            <p className="text-[10px] text-white/35">No channels yet</p>
            <button
              type="button"
              onClick={() => addTrack('audio')}
              className="rounded-md border border-accent/30 px-2 py-1 text-[9px] font-semibold text-accent-300 hover:bg-accent/10"
            >
              Add a track
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 border-l border-white/[0.07] bg-[#0b0e14] p-2 sm:p-2.5">
        <MasterStrip level={levels.master} />
      </div>
    </div>
  );
}
