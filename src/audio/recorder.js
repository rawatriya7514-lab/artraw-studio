/**
 * Low-latency microphone capture.
 *
 * mic → monitor gain → master (optional, off by default to avoid feedback)
 * mic → analyser (meter)
 * mic → AudioWorklet → silent sink (keeps the processor alive)
 *
 * Stop returns a mono AudioBuffer plus the measured input latency so the take
 * can be aligned on the timeline.
 */

import { joinChunks } from './wav';
import { clamp } from '../lib/format';

export class MicRecorder {
  constructor(engine) {
    this.engine = engine;
    this.stream = null;
    this.source = null;
    this.monitor = null;
    this.analyser = null;
    this.worklet = null;
    this.sink = null;
    this.chunks = [];
    this.sampleRate = 48000;
    this.latency = 0;
    this.active = false;
    this.startTime = 0;
    this.deviceLabel = '';
    this.sample = new Float32Array(2048);
  }

  get supported() {
    return Boolean(
      typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia &&
        (window.AudioContext || window.webkitAudioContext),
    );
  }

  async start({ monitor = false, deviceId = null } = {}) {
    await this.engine.init();
    await this.engine.resume();
    const ctx = this.engine.ctx;
    if (!ctx) throw new Error('Audio engine is not available in this browser.');
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is not supported in this browser.');
    }

    const constraints = {
      audio: {
        channelCount: 1,
        sampleRate: ctx.sampleRate,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      video: false,
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    const settings = this.stream.getAudioTracks()[0]?.getSettings?.() || {};
    this.deviceLabel = this.stream.getAudioTracks()[0]?.label || 'Default input';
    this.sampleRate = ctx.sampleRate;
    this.chunks = [];

    this.source = ctx.createMediaStreamSource(this.stream);

    this.monitor = ctx.createGain();
    this.monitor.gain.value = monitor ? 0.65 : 0;
    this.source.connect(this.monitor);
    this.monitor.connect(this.engine.masterGain);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;
    this.source.connect(this.analyser);

    try {
      await ctx.audioWorklet.addModule(new URL('./captureWorklet.js', import.meta.url));
      this.worklet = new AudioWorkletNode(ctx, 'cadence-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        processorOptions: {},
      });
      this.worklet.port.onmessage = (event) => {
        if (event.data?.type === 'chunk' && event.data.data) {
          this.chunks.push(event.data.data);
        }
      };
      this.sink = ctx.createGain();
      this.sink.gain.value = 0;
      this.source.connect(this.worklet);
      this.worklet.connect(this.sink);
      this.sink.connect(ctx.destination);
    } catch (error) {
      this.cleanupNodes();
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
      throw new Error(`Microphone worklet could not start: ${error.message}`);
    }

    this.latency =
      (ctx.baseLatency || 0) + (Number(settings.latency) || 0) + (Number(ctx.outputLatency) || 0) * 0.5;
    this.startTime = ctx.currentTime;
    this.active = true;
    this.setMonitor(monitor);
    return { sampleRate: this.sampleRate, latency: this.latency, deviceLabel: this.deviceLabel };
  }

  setMonitor(enabled, level = 0.65) {
    if (!this.monitor || !this.engine.ctx) return;
    const gain = enabled ? clamp(level, 0, 1) : 0;
    this.monitor.gain.setTargetAtTime(gain, this.engine.ctx.currentTime, 0.02);
  }

  getLevel() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.sample);
    let sum = 0;
    for (let i = 0; i < this.sample.length; i += 1) sum += this.sample[i] ** 2;
    const rms = Math.sqrt(sum / this.sample.length);
    return clamp(Math.pow(rms * 4.2, 0.55), 0, 1);
  }

  async stop() {
    if (!this.active) return null;
    const ctx = this.engine.ctx;
    const elapsed = Math.max(0, ctx.currentTime - this.startTime);
    this.active = false;

    if (this.worklet) {
      try {
        this.worklet.port.postMessage({ type: 'flush' });
      } catch {
        /* port already closed */
      }
      await new Promise((resolve) => setTimeout(resolve, 90));
    }

    const buffer = joinChunks(ctx, this.chunks, this.sampleRate);
    this.chunks = [];
    this.cleanupNodes();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    return {
      buffer,
      duration: buffer.duration || elapsed,
      latency: this.latency,
      sampleRate: this.sampleRate,
      deviceLabel: this.deviceLabel,
    };
  }

  cancel() {
    this.active = false;
    this.chunks = [];
    this.cleanupNodes();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  cleanupNodes() {
    [this.worklet, this.sink, this.monitor, this.analyser, this.source].forEach((node) => {
      try {
        node?.disconnect();
      } catch {
        /* noop */
      }
    });
    this.worklet = null;
    this.sink = null;
    this.monitor = null;
    this.analyser = null;
    this.source = null;
  }
}
