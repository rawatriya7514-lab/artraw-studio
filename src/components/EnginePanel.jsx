import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Download,
  FileAudio,
  Gauge,
  Loader2,
  Mic,
  Radio,
  Square,
  Timer,
  Volume2,
  Waves,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { audioEngine } from '../audio/engine';
import { downloadBlob, formatLatency } from '../audio/wav';
import { downloadLastTake, getMicLevel, getRecordingElapsed, startMicRecording, stopMicRecording } from '../audio/session';
import { dbFromFader, formatFileSize, formatSeconds } from '../lib/format';

function Stat({ label, value, accent }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[6.5px] font-semibold uppercase tracking-[0.14em] text-white/24">{label}</span>
      <span className={`font-mono text-[10px] tabular-nums ${accent ? 'text-accent-300' : 'text-white/70'}`}>
        {value}
      </span>
    </div>
  );
}

function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.022] px-2 py-1.5 text-left transition-colors hover:border-white/12 hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <span
        className={`relative h-3.5 w-6 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-accent/80' : 'bg-white/12'
        }`}
      >
        <span
          className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-[left] ${
            checked ? 'left-3' : 'left-0.5'
          }`}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-[8.5px] font-semibold leading-none text-white/65">{label}</span>
        {description && <span className="mt-0.5 block truncate text-[7px] text-white/25">{description}</span>}
      </span>
    </button>
  );
}

export function EnginePanel() {
  const pitchLock = useDawStore((state) => state.pitchLock);
  const setPitchLock = useDawStore((state) => state.setPitchLock);
  const micMonitor = useDawStore((state) => state.micMonitor);
  const setMicMonitor = useDawStore((state) => state.setMicMonitor);
  const recording = useDawStore((state) => state.transport.recording);
  const playing = useDawStore((state) => state.transport.playing);
  const lastTake = useDawStore((state) => state.lastTake);
  const bpm = useDawStore((state) => state.transport.bpm);
  const master = useDawStore((state) => state.transport.master);
  const [info, setInfo] = useState(() => audioEngine.snapshot());
  const [bitDepth, setBitDepth] = useState(24);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exportInfo, setExportInfo] = useState(null);
  const [error, setError] = useState('');
  const [inputLevel, setInputLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const frame = useRef(0);

  useEffect(() => {
    const timer = setInterval(() => setInfo(audioEngine.snapshot()), 900);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!playing && !recording) {
      setInputLevel(getMicLevel());
      return undefined;
    }
    const tick = () => {
      setInputLevel(getMicLevel());
      if (recording) setElapsed(getRecordingElapsed());
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, recording]);

  const toggleRecord = async () => {
    setError('');
    try {
      if (useDawStore.getState().transport.recording) {
        await stopMicRecording();
      } else {
        await startMicRecording();
        setElapsed(0);
      }
      setInfo(audioEngine.snapshot());
    } catch (err) {
      setError(err?.message || 'Microphone unavailable.');
    }
  };

  const bounce = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setProgress(0.05);
    try {
      const result = await audioEngine.exportMix(useDawStore.getState(), {
        bitDepth,
        pitchLock,
        sampleRate: 48000,
        onProgress: setProgress,
      });
      setExportInfo({
        seconds: result.duration,
        size: result.blob.size,
        peak: result.peak,
        clips: result.clipsRendered,
        bitDepth: result.bitDepth,
      });
      downloadBlob(result.blob, `cadence-mix-${bpm}bpm-${bitDepth}bit.wav`);
      useDawStore.getState().setEngineStatus(
        `Bounced ${formatSeconds(result.duration)} stereo WAV · ${formatFileSize(result.blob.size)}`,
        'ok',
      );
    } catch (err) {
      setError(err?.message || 'Bounce failed.');
    } finally {
      setBusy(false);
      setProgress(0);
      setInfo(audioEngine.snapshot());
    }
  };

  const ready = info.contextState === 'running';
  const audioClips = info.clipsWithAudio;
  const elapsedLabel = `${Math.floor(elapsed / 1000)
    .toString()
    .padStart(2, '0')}:${Math.floor((elapsed % 1000) / 10)
    .toString()
    .padStart(2, '0')}`;

  return (
    <div className="h-full overflow-y-auto p-2.5 sm:p-3">
      <div className="grid gap-2 md:grid-cols-3">
        {/* Engine health */}
        <section className="rounded-xl border border-white/[0.06] bg-white/[0.022] p-2.5">
          <header className="mb-2 flex items-center gap-1.5">
            <Cpu size={11} className="text-accent-300" />
            <h4 className="text-[8px] font-bold uppercase tracking-[0.14em] text-white/45">Audio engine</h4>
            <span
              className={`ml-auto flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[6.5px] uppercase tracking-[0.1em] ${
                ready
                  ? 'border-mint/25 bg-mint/[0.07] text-mint/80'
                  : 'border-amber-400/25 bg-amber-400/[0.07] text-amber-300/80'
              }`}
            >
              <span className={`h-1 w-1 rounded-full ${ready ? 'bg-mint' : 'bg-amber-300'}`} />
              {ready ? 'Live' : info.contextState}
            </span>
          </header>

          <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 sm:grid-cols-4 md:grid-cols-2">
            <Stat label="Sample rate" value={info.sampleRate ? `${(info.sampleRate / 1000).toFixed(1)} kHz` : '—'} />
            <Stat label="Base latency" value={formatLatency(info.baseLatency)} />
            <Stat label="Buffer" value={info.sampleRate ? `${Math.round(info.baseLatency * 1000)} ms` : '—'} />
            <Stat label="Chains" value={`${info.chains} tracks`} />
            <Stat label="Audio clips" value={`${audioClips} loaded`} accent={audioClips > 0} />
            <Stat label="Tempo" value={`${info.bpm} BPM`} />
          </div>

          <div className="mt-2 space-y-1.5">
            <Toggle
              checked={pitchLock}
              onChange={setPitchLock}
              label="Pitch-lock tempo"
              description="Tone.js grain stretch"
            />
            <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.04] bg-black/20 px-2 py-1.5 font-mono text-[6.5px] uppercase tracking-[0.1em] text-white/22">
              <Waves size={9} className="text-white/30" />
              <span className="truncate">EQ · Comp · Reverb · Stereo Delay · Pan</span>
            </div>
          </div>
        </section>

        {/* Input / recording */}
        <section className="rounded-xl border border-white/[0.06] bg-white/[0.022] p-2.5">
          <header className="mb-2 flex items-center gap-1.5">
            <Mic size={11} className={recording ? 'text-red-300' : 'text-white/35'} />
            <h4 className="text-[8px] font-bold uppercase tracking-[0.14em] text-white/45">Live input</h4>
            <span className="ml-auto flex items-center gap-1 font-mono text-[6.5px] uppercase tracking-[0.1em] text-white/25">
              <Radio size={8} className={recording ? 'text-red-300' : ''} />
              {recording ? 'Armed' : 'Standby'}
            </span>
          </header>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleRecord}
              aria-label={recording ? 'Stop microphone recording' : 'Start microphone recording'}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[8.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                recording
                  ? 'bg-red-500/20 text-red-200 ring-1 ring-inset ring-red-400/40 hover:bg-red-500/30'
                  : 'bg-accent text-ink-950 hover:bg-accent-400'
              }`}
            >
              {recording ? <Square size={10} fill="currentColor" /> : <Mic size={11} />}
              {recording ? 'Stop & keep' : 'Record take'}
            </button>
            <span className="font-mono text-[10px] tabular-nums text-white/45">{elapsedLabel}</span>
            <div className="ml-auto h-7 w-20 overflow-hidden rounded-md border border-white/[0.05] bg-black/30 p-1">
              <div className="flex h-full items-end gap-[2px]">
                {Array.from({ length: 14 }, (_, index) => {
                  const threshold = (index + 1) / 14;
                  const lit = inputLevel > threshold * 0.85;
                  return (
                    <span
                      key={index}
                      className="min-w-0 flex-1 rounded-[1px] transition-colors"
                      style={{
                        height: `${20 + threshold * 80}%`,
                        backgroundColor: lit
                          ? threshold > 0.78
                            ? '#f87171'
                            : threshold > 0.55
                              ? '#fbbf24'
                              : '#34d399'
                          : 'rgba(255,255,255,0.07)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-2 space-y-1.5">
            <Toggle
              checked={micMonitor}
              onChange={setMicMonitor}
              label="Input monitoring"
              description="Use headphones to avoid feedback"
            />
            {lastTake ? (
              <div className="flex items-center gap-2 rounded-lg border border-mint/15 bg-mint/[0.045] px-2 py-1.5">
                <FileAudio size={12} className="shrink-0 text-mint/70" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[8.5px] font-semibold text-white/70">{lastTake.name}.wav</p>
                  <p className="font-mono text-[6.5px] text-white/30">
                    {formatSeconds(lastTake.duration)} · {formatFileSize(lastTake.size)} ·{' '}
                    {Math.round(lastTake.sampleRate / 1000)} kHz
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadLastTake}
                  aria-label="Download last vocal take"
                  title="Download WAV"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-mint/70 transition-colors hover:bg-mint/10 hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Download size={12} />
                </button>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-white/[0.06] px-2 py-1.5 text-[7px] leading-relaxed text-white/25">
                Captured takes are decoded locally, aligned with latency compensation and dropped on a new track.
              </p>
            )}
          </div>
        </section>

        {/* Bounce */}
        <section className="rounded-xl border border-white/[0.06] bg-white/[0.022] p-2.5">
          <header className="mb-2 flex items-center gap-1.5">
            <Gauge size={11} className="text-sky" />
            <h4 className="text-[8px] font-bold uppercase tracking-[0.14em] text-white/45">Master & bounce</h4>
            <span className="ml-auto font-mono text-[6.5px] uppercase tracking-[0.1em] text-white/22">Offline</span>
          </header>

          <div className="flex items-center gap-2">
            <div className="flex h-8 items-center rounded-lg border border-white/[0.07] bg-black/25 p-0.5">
              {[16, 24].map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setBitDepth(depth)}
                  aria-pressed={bitDepth === depth}
                  className={`h-6 rounded-md px-2 font-mono text-[8px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                    bitDepth === depth ? 'bg-white/[0.1] text-white' : 'text-white/35 hover:text-white/70'
                  }`}
                >
                  {depth}-bit
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={bounce}
              disabled={busy || audioClips === 0}
              aria-label="Bounce mix to WAV"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.07] px-2.5 text-[8.5px] font-semibold text-white/75 ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/[0.11] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {busy ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
              {busy ? 'Rendering…' : 'Bounce mix'}
            </button>
          </div>

          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-accent-400 to-accent-600 transition-[width] duration-300"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>

          {exportInfo ? (
            <div className="mt-2 grid grid-cols-2 gap-1">
              <span className="flex items-center gap-1 font-mono text-[7px] text-mint/65">
                <Check size={8} /> {formatSeconds(exportInfo.seconds)} · {formatFileSize(exportInfo.size)}
              </span>
              <span className="text-right font-mono text-[7px] text-white/30">
                peak {exportInfo.peak.toFixed(2)} · {exportInfo.clips} clips
              </span>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-1.5 font-mono text-[6.5px] uppercase tracking-[0.08em] text-white/22">
              <Activity size={8} />
              {audioClips > 0
                ? `${audioClips} audio clip${audioClips === 1 ? '' : 's'} · 48 kHz stereo`
                : 'Import or record audio to enable bounce'}
            </div>
          )}

          <div className="mt-2 flex items-center justify-between border-t border-white/[0.05] pt-1.5 font-mono text-[6.5px] uppercase tracking-[0.1em] text-white/22">
            <span className="flex items-center gap-1">
              <Volume2 size={8} />
              Master {dbFromFader(master)} dB
            </span>
            <span className="flex items-center gap-1">
              <Timer size={8} />
              Limiter -1.4 dB
            </span>
          </div>
        </section>
      </div>

      {error && (
        <p className="mt-2 rounded-lg border border-red-400/25 bg-red-500/[0.08] px-2 py-1.5 text-[8px] text-red-200/85">
          {error}
        </p>
      )}

      <p className="mt-2 truncate font-mono text-[6px] uppercase tracking-[0.12em] text-white/16">
        Programmatic API · window.cadence.loadTrack / setTrackEffect / applyAutoMix / exportMix
      </p>
    </div>
  );
}
