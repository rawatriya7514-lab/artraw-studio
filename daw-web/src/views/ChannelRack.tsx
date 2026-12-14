/**
 * FL-style Channel Rack: 16-step (or 32-step) beat grid per channel with an
 * instrument selector. Clicking a step toggles it (0 → hit at velocity 110)
 * and the edit is pushed back to daw-mcp over the WebSocket bridge, which
 * broadcasts it to every other connected frontend.
 */
import type { Channel, ProjectState } from '../types';

const INSTRUMENTS = ['Drum', '808', 'Pluck', 'Lead', 'Pad', 'Keys'];

interface Props {
  project: ProjectState;
  localSixteenth: number;
  selectedChannelId: string | null;
  onSelect: (id: string) => void;
  onPattern: (channel: Channel, steps: number[]) => void;
  onInstrument: (channel: Channel, instrument: string) => void;
}

export default function ChannelRack({ project, localSixteenth, selectedChannelId, onSelect, onPattern, onInstrument }: Props) {
  const toggleStep = (channel: Channel, index: number) => {
    const steps = [...channel.pattern.steps];
    steps[index] = steps[index] > 0 ? 0 : 110;
    onPattern(channel, steps);
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <span>Channel Rack — Step Sequencer</span>
        <span className="hint">click steps to toggle · velocity shades · instrument per channel</span>
      </div>
      {project.channels.length === 0 && (
        <div className="empty-inline">
          No channels yet — call <code>create_beat_pattern</code> or <code>add_melody_notes</code> on the MCP server.
        </div>
      )}
      <div className="rack">
        {project.channels.map((channel) => (
          <div
            key={channel.id}
            className={`rack-row ${selectedChannelId === channel.id ? 'selected' : ''}`}
            onClick={() => onSelect(channel.id)}
          >
            <div className="rack-label">
              <span className="chip" style={{ background: channel.color }}>{channel.instrument}</span>
              <span className="rack-name">{channel.name}</span>
              <span className="rack-notes">{channel.notes.length} notes</span>
              <select
                className="instrument-select"
                value={channel.instrument}
                title="Instrument"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onInstrument(channel, e.target.value)}
              >
                {INSTRUMENTS.map((inst) => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            </div>
            <div className="steps" style={{ gridTemplateColumns: `repeat(${channel.pattern.length}, 1fr)` }}>
              {channel.pattern.steps.map((velocity, i) => {
                const active = localSixteenth >= 0 && i === localSixteenth % channel.pattern.length;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-label={`${channel.name} step ${i + 1}`}
                    className={`step ${velocity > 0 ? 'on' : ''} ${active ? 'now' : ''} ${i % 4 === 0 ? 'beat' : ''}`}
                    style={velocity > 0 ? { background: channel.color, opacity: 0.35 + (velocity / 127) * 0.65 } : undefined}
                    onClick={(e) => { e.stopPropagation(); onSelect(channel.id); toggleStep(channel, i); }}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
