/**
 * FL-style Piano Roll: interactive MIDI grid for the selected channel.
 * Click an empty cell to add a 1-beat note, click a note to delete it.
 * Grid = 4 bars × 16 steps (64 steps), pitches C3 (48) – C6 (84).
 * Edits are sent to daw-mcp as a full notes list over the WS bridge.
 */
import { useMemo } from 'react';
import type { Channel, MidiNote, ProjectState } from '../types';

const MIN_PITCH = 48; // C3
const MAX_PITCH = 84; // C6
const TOTAL_STEPS = 64; // 4 bars of 16ths
const ROW_H = 15;

interface Props {
  project: ProjectState;
  selected: Channel | null;
  localSixteenth: number;
  onSelect: (id: string) => void;
  onNotes: (channel: Channel, notes: MidiNote[]) => void;
}

export default function PianoRoll({ project, selected, localSixteenth, onSelect, onNotes }: Props) {
  const pitches = useMemo(() => {
    const rows: number[] = [];
    for (let p = MAX_PITCH; p >= MIN_PITCH; p -= 1) rows.push(p);
    return rows;
  }, []);

  const handleCell = (pitch: number, step: number) => {
    if (!selected) return;
    const startBeat = step / 4;
    const existing = selected.notes.some(
      (n) => n.pitch === pitch && Math.floor(n.startBeat * 4) === step,
    );
    const notes = existing
      ? selected.notes.filter((n) => !(n.pitch === pitch && Math.floor(n.startBeat * 4) === step))
      : [
          ...selected.notes,
          { pitch, name: '', startBeat, durationBeats: 1, velocity: 100 },
        ];
    onNotes(selected, notes);
  };

  const visibleNotes = selected
    ? selected.notes.filter((n) => n.startBeat * 4 < TOTAL_STEPS && n.pitch >= MIN_PITCH && n.pitch <= MAX_PITCH)
    : [];

  return (
    <section className="panel">
      <div className="panel-head">
        <span>Piano Roll{selected ? ` — ${selected.name}` : ''}</span>
        <span className="hint">click grid: add note · click note: delete · 4 bars × 16 steps</span>
      </div>

      <div className="channel-tabs">
        {project.channels.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`channel-tab ${selected?.id === c.id ? 'active' : ''}`}
            style={selected?.id === c.id ? { borderColor: c.color, color: c.color } : undefined}
            onClick={() => onSelect(c.id)}
          >
            {c.name}
          </button>
        ))}
        {project.channels.length === 0 && <span className="hint">No channels — compose via MCP first</span>}
      </div>

      {selected ? (
        <div className="piano-scroll">
          <div className="piano-grid" style={{ height: pitches.length * ROW_H }}>
            {pitches.map((pitch) =>
              Array.from({ length: TOTAL_STEPS }, (_, step) => (
                <button
                  key={`${pitch}-${step}`}
                  type="button"
                  aria-label={`pitch ${pitch} step ${step}`}
                  className={`piano-cell ${step % 4 === 0 ? 'beat' : ''} ${step % 16 === 0 ? 'bar' : ''} ${pitch % 12 === 0 ? 'octave' : ''}`}
                  style={{
                    left: `${(step / TOTAL_STEPS) * 100}%`,
                    top: `${(MAX_PITCH - pitch) * ROW_H}px`,
                    width: `${100 / TOTAL_STEPS}%`,
                    height: ROW_H,
                  }}
                  onClick={() => handleCell(pitch, step)}
                />
              )),
            )}
            {visibleNotes.map((note, i) => {
              const step = Math.floor(note.startBeat * 4);
              return (
                <button
                  key={`${note.pitch}-${note.startBeat}-${i}`}
                  type="button"
                  className="note-block"
                  title={`${note.name || note.pitch} · beat ${note.startBeat} · vel ${note.velocity} (click to delete)`}
                  style={{
                    left: `${(step / TOTAL_STEPS) * 100}%`,
                    width: `${Math.max(1, (note.durationBeats * 4) / TOTAL_STEPS * 100)}%`,
                    top: `${(MAX_PITCH - note.pitch) * ROW_H + 2}px`,
                    height: ROW_H - 4,
                    background: selected.color,
                    opacity: 0.45 + (note.velocity / 127) * 0.55,
                  }}
                  onClick={() => handleCell(note.pitch, step)}
                />
              );
            })}
            {localSixteenth >= 0 && localSixteenth < TOTAL_STEPS && (
              <div className="playhead" style={{ left: `${(localSixteenth / TOTAL_STEPS) * 100}%` }} />
            )}
          </div>
          <div className="piano-range">
            <span>C6 · 84</span>
            <span>{selected.notes.length} notes · velocity 1–127</span>
            <span>C3 · 48</span>
          </div>
        </div>
      ) : (
        <div className="empty-inline">Select a channel with notes, or add some with add_melody_notes</div>
      )}
    </section>
  );
}
