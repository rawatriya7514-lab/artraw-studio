/**
 * BandLab-style Arrangement timeline (Intro/Verse/Chorus/Drop/Bridge/Outro
 * section clips on a bar grid) + multi-track Mixer (volume / pan / filter
 * cutoff / reverb / delay per channel). Mixer moves are pushed back to
 * daw-mcp over the WS bridge (set_mixer_levels has the same store path).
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
      <section className="panel">
        <div className="panel-head">
          <span>Arrangement — {project.name}</span>
          <span className="hint">{bars} bars · loop {loop.enabled ? `${loop.startBar + 1}–${loop.endBar}` : 'off'} · sections from add_track_arrangement</span>
        </div>
        <div className="timeline-scroll">
          <div className="timeline" style={{ gridTemplateColumns: `repeat(${bars}, minmax(52px, 1fr))` }}>
            {project.timeline.map((clip) => {
              const channel = project.channels.find((c) => c.id === clip.channelId);
              return (
                <div
                  key={clip.id}
                  className="clip"
                  style={{
                    gridColumn: `${clip.startBar + 1} / span ${Math.max(1, Math.round(clip.lengthBars))}`,
                    background: `${SECTION_COLORS[clip.section] ?? '#888'}33`,
                    borderColor: SECTION_COLORS[clip.section] ?? '#888',
                  }}
                  title={`${clip.section} · ${channel?.name ?? clip.channelId}`}
                  onClick={() => onSelect(clip.channelId)}
                >
                  <span className="clip-section">{clip.section}</span>
                  <span className="clip-channel">{channel?.name}</span>
                </div>
              );
            })}
            {project.timeline.length === 0 && <div className="timeline-empty">No clips yet — use add_track_arrangement</div>}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span>Mixer</span>
          <span className="hint">volume · pan · filter · reverb · delay — moves sync back to daw-mcp</span>
        </div>
        <div className="mixer">
          {project.channels.map((channel) => (
            <div
              key={channel.id}
              className={`strip ${selectedChannelId === channel.id ? 'selected' : ''}`}
              onClick={() => onSelect(channel.id)}
            >
              <div className="strip-name" style={{ color: channel.color }}>{channel.name}</div>
              <label>
                Vol {Math.round(channel.mixer.volume)}
                <input type="range" min={0} max={100} step={1} value={channel.mixer.volume}
                  onChange={(e) => onMixer(channel, { volume: Number(e.target.value) })} />
              </label>
              <label>
                Pan {channel.mixer.pan > 0 ? `R${channel.mixer.pan}` : channel.mixer.pan < 0 ? `L${-channel.mixer.pan}` : 'C'}
                <input type="range" min={-50} max={50} step={1} value={channel.mixer.pan}
                  onChange={(e) => onMixer(channel, { pan: Number(e.target.value) })} />
              </label>
              <label>
                Cutoff {Math.round(channel.mixer.filterCutoff)}Hz
                <input type="range" min={40} max={18000} step={10} value={channel.mixer.filterCutoff}
                  onChange={(e) => onMixer(channel, { filterCutoff: Number(e.target.value) })} />
              </label>
              <label>
                Verb {Math.round(channel.mixer.reverbWet)}%
                <input type="range" min={0} max={100} step={1} value={channel.mixer.reverbWet}
                  onChange={(e) => onMixer(channel, { reverbWet: Number(e.target.value) })} />
              </label>
              <label>
                Delay {Math.round(channel.mixer.delayWet)}%
                <input type="range" min={0} max={100} step={1} value={channel.mixer.delayWet}
                  onChange={(e) => onMixer(channel, { delayWet: Number(e.target.value) })} />
              </label>
            </div>
          ))}
          {project.channels.length === 0 && <div className="empty-inline">No tracks to mix yet</div>}
        </div>
      </section>
    </>
  );
}
