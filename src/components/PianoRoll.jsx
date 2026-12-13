import React, { useMemo, useState } from 'react';
import { Eraser, Piano, Plus, Trash2 } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { PIANO_PITCHES, SCALE_PRESETS, STEP_COUNT, isBlackKey, noteName } from '../lib/sequencerData';
import { playNote } from '../audio/synth';
import { withAlpha } from '../lib/format';

/**
 * FL Studio Piano Roll (offline): click the grid to place/remove notes on
 * the selected MIDI clip, load scale presets, preview every note, and play
 * the built-in piano keyboard strip at the bottom. Notes live on the clip
 * (`clip.notes: [{step, pitch}]`) so they travel with the project.
 */
export function PianoRoll() {
  const clips = useDawStore((state) => state.clips);
  const tracks = useDawStore((state) => state.tracks);
  const selectedClipId = useDawStore((state) => state.selectedClipId);
  const selectedTrackId = useDawStore((state) => state.selectedTrackId);
  const togglePianoNote = useDawStore((state) => state.togglePianoNote);
  const setClipNotes = useDawStore((state) => state.setClipNotes);
  const loadScalePreset = useDawStore((state) => state.loadScalePreset);
  const addClip = useDawStore((state) => state.addClip);
  const addTrack = useDawStore((state) => state.addTrack);
  const selectClip = useDawStore((state) => state.selectClip);
  const playhead = useDawStore((state) => state.playhead);
  const playing = useDawStore((state) => state.transport.playing);
  const [litPitch, setLitPitch] = useState(null);

  const midiClips = useMemo(() => clips.filter((clip) => clip.kind === 'midi'), [clips]);
  const activeClip =
    midiClips.find((clip) => clip.id === selectedClipId) ||
    midiClips.find((clip) => clip.trackId === selectedTrackId) ||
    midiClips[0] ||
    null;
  const activeTrack = activeClip ? tracks.find((track) => track.id === activeClip.trackId) : null;
  const notes = activeClip?.notes || [];
  const noteSet = useMemo(
    () => new Map(notes.map((note) => [`${note.step}:${note.pitch}`, note])),
    [notes],
  );
  const currentStep = playing ? Math.floor(playhead * 4) % STEP_COUNT : -1;

  const preview = (pitch) => {
    playNote(pitch, { wave: 'triangle', duration: 0.55, volume: 0.32 });
    setLitPitch(pitch);
    setTimeout(() => setLitPitch((value) => (value === pitch ? null : value)), 220);
  };

  const handleCell = (step, pitch) => {
    if (!activeClip) return;
    const turningOn = !noteSet.has(`${step}:${pitch}`);
    togglePianoNote(activeClip.id, step, pitch);
    if (turningOn) preview(pitch);
  };

  const createClip = () => {
    const midiTrack = tracks.find((track) => track.type === 'midi');
    if (midiTrack) {
      const clipId = addClip(midiTrack.id, { name: 'Piano Roll Clip', kind: 'midi', length: 16, sourceLength: 16 });
      selectClip(clipId);
    } else {
      const trackId = addTrack('midi', 'Piano');
      const clipId = addClip(trackId, { name: 'Piano Roll Clip', kind: 'midi', length: 16, sourceLength: 16 });
      selectClip(clipId);
    }
  };

  if (!activeClip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-lilac/10 text-lilac">
          <Piano size={20} />
        </span>
        <p className="max-w-[300px] text-[11px] leading-relaxed text-white/40">
          No MIDI clip yet. Create one and start drawing notes — every click previews the pitch.
        </p>
        <button
          type="button"
          onClick={createClip}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[11px] font-bold text-ink-950 shadow-glow-sm transition-colors hover:bg-accent-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <Plus size={13} />
          New MIDI clip
        </button>
      </div>
    );
  }

  const color = activeTrack?.color || '#A78BFA';

  return (
    <div className="flex h-full min-h-0 flex-col p-3">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-white/35">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
          {activeClip.name}
        </span>
        {midiClips.length > 1 && (
          <select
            aria-label="Choose MIDI clip"
            value={activeClip.id}
            onChange={(event) => selectClip(event.target.value)}
            className="h-7 rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 font-mono text-[9px] text-white/65 outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {midiClips.map((clip) => (
              <option key={clip.id} value={clip.id} className="bg-ink-800">
                {clip.name}
              </option>
            ))}
          </select>
        )}
        <span className="hidden h-4 w-px bg-white/[0.08] sm:block" />
        {Object.entries(SCALE_PRESETS).map(([id, scale]) => (
          <button
            key={id}
            type="button"
            onClick={() => loadScalePreset(activeClip.id, id)}
            className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[9px] font-semibold text-white/55 transition-colors hover:border-lilac/50 hover:text-lilac focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {scale.label}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1.5">
          <span className="font-mono text-[8.5px] tabular-nums text-white/25">{notes.length} notes</span>
          <button
            type="button"
            onClick={() => setClipNotes(activeClip.id, [])}
            title="Clear notes"
            aria-label="Clear all notes"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-white/45 transition-colors hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <Eraser size={13} />
          </button>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto no-scrollbar" role="grid" aria-label={`Piano roll for ${activeClip.name}`}>
        <div className="min-w-[560px]">
          <div className="flex gap-[2px] pb-1 pl-[34px]" aria-hidden="true">
            {Array.from({ length: STEP_COUNT }, (_, step) => (
              <span
                key={step}
                className={`flex-1 text-center font-mono text-[7px] tabular-nums ${
                  step === currentStep ? 'font-bold text-accent-300' : step % 4 === 0 ? 'text-white/35' : 'text-white/15'
                }`}
              >
                {step % 4 === 0 ? step / 4 + 1 : '·'}
              </span>
            ))}
          </div>
          {PIANO_PITCHES.map((pitch) => {
            const black = isBlackKey(pitch);
            const isC = pitch % 12 === 0;
            return (
              <div key={pitch} className="flex items-center gap-[2px]">
                <button
                  type="button"
                  onClick={() => preview(pitch)}
                  aria-label={`Preview ${noteName(pitch)}`}
                  className={`flex h-[15px] w-8 shrink-0 items-center justify-end rounded-[3px] border pr-1 font-mono text-[7px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 ${
                    litPitch === pitch || (currentStep >= 0 && notes.some((note) => note.pitch === pitch && note.step === currentStep))
                      ? 'border-transparent text-ink-950'
                      : isC
                        ? 'border-white/15 bg-white/[0.09] text-white/70 hover:bg-white/[0.16]'
                        : black
                          ? 'border-white/[0.04] bg-[#151922] text-white/30 hover:bg-[#1d2431]'
                          : 'border-white/[0.05] bg-white/[0.045] text-white/45 hover:bg-white/[0.09]'
                  }`}
                  style={
                    litPitch === pitch
                      ? { backgroundColor: color }
                      : undefined
                  }
                >
                  {isC ? noteName(pitch) : ''}
                </button>
                {Array.from({ length: STEP_COUNT }, (_, step) => {
                  const on = noteSet.has(`${step}:${pitch}`);
                  const isCurrent = step === currentStep;
                  return (
                    <button
                      key={step}
                      type="button"
                      role="gridcell"
                      aria-pressed={on}
                      aria-label={`${noteName(pitch)} step ${step + 1}${on ? ' on' : ' off'}`}
                      title={`${noteName(pitch)} · bar ${Math.floor(step / 4) + 1}, step ${step + 1}`}
                      onClick={() => handleCell(step, pitch)}
                      className={`h-[15px] min-w-0 flex-1 rounded-[3px] border transition-all duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                        step % 4 === 0 ? 'ml-[6px] first:ml-0' : ''
                      } ${on ? 'scale-y-110' : ''}`}
                      style={{
                        borderColor: on ? withAlpha(color, 0.8) : black ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.05)',
                        background: on
                          ? `linear-gradient(180deg, ${color}, ${withAlpha(color, 0.55)})`
                          : isCurrent
                            ? 'rgba(255,255,255,0.09)'
                            : black
                              ? 'rgba(0,0,0,0.32)'
                              : pitch % 12 === 0
                                ? 'rgba(255,255,255,0.045)'
                                : 'rgba(255,255,255,0.018)',
                        boxShadow: on ? `0 0 8px ${withAlpha(color, 0.4)}` : 'none',
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex shrink-0 items-center gap-2 border-t border-white/[0.06] pt-2">
        <span className="hidden items-center gap-1 text-[8.5px] text-white/25 sm:flex">
          <Trash2 size={10} className="text-white/20" />
          Click a placed note to remove it
        </span>
        <span className="ml-auto font-mono text-[8px] text-white/20">C3–C5 · 16 steps · triangle piano voice</span>
      </div>
    </div>
  );
}
