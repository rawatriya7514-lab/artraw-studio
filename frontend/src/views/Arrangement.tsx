/**
 * BandLab-style multi-track Arrangement timeline (Intro/Verse/Chorus/Drop/
 * Bridge/Outro blocks on a bar grid) + track Mixer (volume / pan / filter
 * cutoff / reverb / delay / mute / solo). Mixer moves push back to
 * mcp-bridge over the WS bridge (same store path as the mix_track tool).
 */
import type { Channel, ProjectState } from '../types';
import { SECTION_COLORS, totalBars } from '../types';

interface Props {
  project: ProjectState;
  selectedChannelId: string | null;
  onSelect: (id: string) => void;
  onMixer: (channel: Channel, patch: Partial<Channel['mixer']>) => void;
}

export default function Arrangement({ project, selectedChannelId, onSelect, onMixer }: Props) {
  const bars = totalBars(project);
  const loop = project.transport.loop;

  return (
    <>
      <section className="rounded-2xl border border-white/10 bg-panel p-4">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-xs font-bold uppercase tracking-widest">Arrangement — {project.name}</h2>
          <span className="text-[10px] text-white/40">
            {bars} bars · loop {loop.enabled ? `${loop.startBar + 1}–${loop.endBar}` : 'off'} · blocks from place_timeline_block
          </span>
        </div>
        <div className="overflow-x-auto">
          <div className="grid min-w-[720px] gap-[3px]" style={{ gridTemplateColumns: `repeat(${bars}, minmax(52px, 1fr))` }}>
            {project.timeline.map((clip) => {
              const channel = project.channels.find((c) => c.id === clip.channelId);
              return (
                <div
                  key={clip.id}
                  className="flex min-w-0 cursor-pointer flex-col justify-center overflow-hidden rounded-lg border px-2 py-1.5"
                  style={{
                    gridColumn: `${clip.startBar + 1} / span ${Math.max(1, Math.round(clip.lengthBars))}`,
                    background: `${SECTION_COLORS[clip.section] ?? '#888'}33`,
                    borderColor: SECTION_COLORS[clip.section] ?? '#888',
                  }}
                  title={`${clip.section} · ${channel?.name ?? clip.channelId}`}
                  onClick={() => onSelect(clip.channelId)}
                >
                  <span className="text-[11px] font-bold tracking-wider">{clip.section}</span>
                  <span className="truncate text-[9px] text-white/60">{channel?.name}</span>
                </div>
              );
            })}
            {project.timeline.length === 0 && (
              <p className="col-span-full self-center text-xs text-white/40">No clips yet — use place_timeline_block</p>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-panel p-4">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-xs font-bold uppercase tracking-widest">Mixer</h2>
          <span className="text-[10px] text-white/40">volume · pan · filter · reverb · delay · M/S — moves sync back to mcp-bridge</span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {project.channels.map((channel) => (
            <div
              key={channel.id}
              className={`min-w-[148px] flex-1 cursor-pointer rounded-xl border bg-panel2 p-2.5 ${
                selectedChannelId === channel.id ? 'border-white/25' : 'border-white/10'
              }`}
              onClick={() => onSelect(channel.id)}
            >
              <div className="mb-2 flex items-center justify-between gap-1">
                <span className="truncate text-xs font-bold" style={{ color: channel.color }}>{channel.name}</span>
                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    title="Mute"
                    className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${channel.mixer.muted ? 'bg-red-500 text-white' : 'bg-white/10 text-white/60'}`}
                    onClick={(e) => { e.stopPropagation(); onMixer(channel, { muted: !channel.mixer.muted }); }}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    title="Solo"
                    className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${channel.mixer.solo ? 'bg-amber-400 text-black' : 'bg-white/10 text-white/60'}`}
                    onClick={(e) => { e.stopPropagation(); onMixer(channel, { solo: !channel.mixer.solo }); }}
                  >
                    S
                  </button>
                </span>
              </div>
              <label className="mb-1.5 block text-[9px] tracking-wider text-white/60">
                Vol {Math.round(channel.mixer.volume)}
                <input type="range" min={0} max={100} step={1} value={channel.mixer.volume} className="h-[18px] w-full"
                  onChange={(e) => onMixer(channel, { volume: Number(e.target.value) })} />
              </label>
              <label className="mb-1.5 block text-[9px] tracking-wider text-white/60">
                Pan {channel.mixer.pan > 0 ? `R${channel.mixer.pan}` : channel.mixer.pan < 0 ? `L${-channel.mixer.pan}` : 'C'}
                <input type="range" min={-50} max={50} step={1} value={channel.mixer.pan} className="h-[18px] w-full"
                  onChange={(e) => onMixer(channel, { pan: Number(e.target.value) })} />
              </label>
              <label className="mb-1.5 block text-[9px] tracking-wider text-white/60">
                Cutoff {Math.round(channel.mixer.filterCutoff)}Hz
                <input type="range" min={40} max={18000} step={10} value={channel.mixer.filterCutoff} className="h-[18px] w-full"
                  onChange={(e) => onMixer(channel, { filterCutoff: Number(e.target.value) })} />
              </label>
              <label className="mb-1.5 block text-[9px] tracking-wider text-white/60">
                Verb {Math.round(channel.mixer.reverbWet)}%
                <input type="range" min={0} max={100} step={1} value={channel.mixer.reverbWet} className="h-[18px] w-full"
                  onChange={(e) => onMixer(channel, { reverbWet: Number(e.target.value) })} />
              </label>
              <label className="mb-0 block text-[9px] tracking-wider text-white/60">
                Delay {Math.round(channel.mixer.delayWet)}%
                <input type="range" min={0} max={100} step={1} value={channel.mixer.delayWet} className="h-[18px] w-full"
                  onChange={(e) => onMixer(channel, { delayWet: Number(e.target.value) })} />
              </label>
            </div>
          ))}
          {project.channels.length === 0 && <p className="py-2 text-sm text-white/60">No tracks to mix yet</p>}
        </div>
      </section>
    </>
  );
}
