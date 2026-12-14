/**
 * FL Studio-style Channel Rack: 16-step (or 32-step) beat grid per channel
 * with an instrument selector. Clicking a step toggles it (0 → hit at
 * velocity 110) and the edit is pushed to mcp-bridge over the WebSocket,
 * which broadcasts it to every connected frontend.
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
    <section className="rounded-2xl border border-white/10 bg-panel p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-xs font-bold uppercase tracking-widest">Channel Rack — Step Sequencer</h2>
        <span className="text-[10px] text-white/40">click steps to toggle · velocity shades · instrument per channel</span>
      </div>
      {project.channels.length === 0 && (
        <p className="py-4 text-sm text-white/60">
          No channels yet — call <code className="rounded bg-panel2 px-1">add_instrument</code> or{' '}
          <code className="rounded bg-panel2 px-1">set_step_sequencer</code> on the MCP server.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        {project.channels.map((channel) => (
          <div
            key={channel.id}
            className={`grid grid-cols-[252px_1fr] items-center gap-2.5 rounded-xl border border-transparent p-1.5 max-[720px]:grid-cols-[150px_1fr] ${
              selectedChannelId === channel.id ? 'border-white/10 bg-panel2' : 'hover:bg-panel2'
            }`}
            onClick={() => onSelect(channel.id)}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[8px] font-extrabold tracking-wider text-[#10131a]"
                style={{ background: channel.color }}
              >
                {channel.instrument}
              </span>
              <span className="truncate text-xs font-semibold">{channel.name}</span>
              <span className="ml-auto hidden text-[9px] text-white/40 xl:inline">{channel.notes.length} notes</span>
              <select
                className="ml-1 shrink-0 rounded-md border border-white/10 bg-panel2 px-1 py-0.5 text-[10px] text-white"
                value={channel.instrument}
                title="Instrument (Tone.js synth voice)"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onInstrument(channel, e.target.value)}
              >
                {INSTRUMENTS.map((inst) => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${channel.pattern.length}, 1fr)` }}>
              {channel.pattern.steps.map((velocity, i) => {
                const active = localSixteenth >= 0 && i === localSixteenth % channel.pattern.length;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-label={`${channel.name} step ${i + 1}`}
                    className={`h-[26px] cursor-pointer rounded-md border-0 p-0 ${
                      velocity > 0 ? '' : i % 4 === 0 ? 'bg-white/[0.09]' : 'bg-white/[0.045]'
                    } hover:outline hover:outline-1 hover:outline-white/40 ${active ? 'outline outline-2 outline-white -outline-offset-1' : ''}`}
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
