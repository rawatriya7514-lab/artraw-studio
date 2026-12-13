/**
 * AudioWorklet capture processor.
 * Accumulates mono input into ~85 ms chunks before messaging the main thread,
 * which keeps the recording path low-latency without flooding the event loop.
 */
class CadenceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.frames = 0;
    this.port.onmessage = (event) => {
      if (event.data?.type === 'flush') this.flush();
    };
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel && channel.length) {
      const copy = new Float32Array(channel.length);
      copy.set(channel);
      this.chunks.push(copy);
      this.frames += copy.length;
      if (this.frames >= 4096) this.flush();
    }
    return true;
  }

  flush() {
    if (!this.frames) return;
    const data = new Float32Array(this.frames);
    let offset = 0;
    this.chunks.forEach((chunk) => {
      data.set(chunk, offset);
      offset += chunk.length;
    });
    this.chunks = [];
    this.frames = 0;
    this.port.postMessage({ type: 'chunk', data }, [data.buffer]);
  }
}

registerProcessor('cadence-capture', CadenceCaptureProcessor);
