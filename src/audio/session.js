/**
 * Glue between the UI session and the audio engine.
 * Keeps microphone capture, timeline placement and downloadable WAVs in sync.
 */

import { audioEngine } from './engine';
import { MicRecorder } from './recorder';
import { audioBufferToPeaks, downloadBlob, wavBlob } from './wav';
import { useDawStore } from '../store/useDawStore';

let recorder = null;
let recordingStartBeat = 0;
let recordingStartedAt = 0;
let takeCounter = 0;

const getRecorder = () => {
  if (!recorder) recorder = new MicRecorder(audioEngine);
  return recorder;
};

export async function startMicRecording() {
  const state = useDawStore.getState();
  if (getRecorder().active) return null;

  state.setEngineStatus('Requesting microphone…', 'busy');
  try {
    const info = await getRecorder().start({ monitor: useDawStore.getState().micMonitor });
    recordingStartBeat = audioEngine.playing ? audioEngine.getPosition() : useDawStore.getState().playhead;
    recordingStartedAt = performance.now();

    useDawStore.setState((current) => ({
      transport: { ...current.transport, recording: true, playing: true },
      engineStatus: {
        message: `Recording · ${info.deviceLabel || 'input'} · ${Math.round(info.latency * 1000)} ms`,
        tone: 'rec',
      },
    }));

    return info;
  } catch (error) {
    getRecorder().cancel();
    useDawStore.setState((current) => ({
      transport: { ...current.transport, recording: false, playing: false },
      engineStatus: {
        message: error?.message || 'Microphone permission was denied.',
        tone: 'error',
      },
    }));
    throw error;
  }
}

export function getRecordingElapsed() {
  if (!getRecorder().active) return 0;
  return performance.now() - recordingStartedAt;
}

export function getMicLevel() {
  return getRecorder().active ? getRecorder().getLevel() : 0;
}

export function setMicMonitoring(enabled) {
  const current = getRecorder();
  if (current.active) current.setMonitor(enabled);
}

export async function stopMicRecording() {
  const current = getRecorder();
  if (!current.active) return null;

  const state = useDawStore.getState();
  state.setEngineStatus('Finishing take…', 'busy');

  try {
    const take = await current.stop();
    if (!take || !take.buffer || take.duration < 0.12) {
      useDawStore.setState((own) => ({
        transport: { ...own.transport, recording: false, playing: false },
        engineStatus: { message: 'Take was too short to keep.', tone: 'idle' },
      }));
      return null;
    }

    const bpm = useDawStore.getState().transport.bpm;
    const latencyBeats = (take.latency * bpm) / 60;
    const startBeat = Math.max(0, recordingStartBeat - latencyBeats);
    const lengthBeats = (take.buffer.duration * bpm) / 60;
    takeCounter += 1;
    const name = `Vocal Take ${takeCounter}`;
    const peaks = audioBufferToPeaks(take.buffer);

    const newTrackId = useDawStore.getState().addTrack('audio', name);
    const imported = useDawStore.getState().importAudioClip({
      name,
      peaks,
      durationSeconds: take.buffer.duration,
      sampleRate: take.buffer.sampleRate,
      buffer: take.buffer,
      sourceBpm: bpm,
      startBeat,
      trackId: newTrackId,
    });

    const blob = wavBlob(take.buffer, 24);
    useDawStore.setState((own) => ({
      transport: { ...own.transport, recording: false, playing: false },
      playhead: startBeat + lengthBeats,
      selectedTrackId: newTrackId,
      selectedClipId: imported.clipId,
      lastTake: {
        name,
        duration: take.buffer.duration,
        sampleRate: take.buffer.sampleRate,
        latency: take.latency,
        size: blob.size,
        clipId: imported.clipId,
        trackId: newTrackId,
        blob,
      },
      engineStatus: {
        message: `${name} captured · ${take.buffer.duration.toFixed(1)} s · ${Math.round(
          take.buffer.sampleRate / 1000,
        )} kHz`,
        tone: 'ok',
      },
    }));

    return { ...imported, blob, buffer: take.buffer, latency: take.latency };
  } catch (error) {
    useDawStore.setState((own) => ({
      transport: { ...own.transport, recording: false },
      engineStatus: { message: error?.message || 'Could not finish the take.', tone: 'error' },
    }));
    throw error;
  }
}

export function downloadLastTake() {
  const take = useDawStore.getState().lastTake;
  if (!take?.blob) return false;
  downloadBlob(take.blob, `${take.name.replace(/\s+/g, '-').toLowerCase()}.wav`);
  return true;
}

export function isMicRecording() {
  return getRecorder().active;
}
