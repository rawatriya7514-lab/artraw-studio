import React, { useEffect, useRef } from 'react';
import { synthNotes, synthPeaks } from '../lib/peaks';
import { clamp, withAlpha } from '../lib/format';

const peakCache = new Map();

function getPeaks(clip) {
  if (clip.peaks && clip.peaks.length) return clip.peaks;
  if (!peakCache.has(clip.seed)) {
    if (peakCache.size > 48) peakCache.clear();
    peakCache.set(clip.seed, synthPeaks(clip.seed, 1600));
  }
  return peakCache.get(clip.seed);
}

function drawWaveform(ctx, width, height, clip, color) {
  const peaks = getPeaks(clip);
  const center = height / 2;
  const step = width < 160 ? 3 : 2.2;
  const barWidth = Math.max(1, step - 1.15);
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, withAlpha(color, 0.28));
  gradient.addColorStop(0.5, withAlpha(color, 0.95));
  gradient.addColorStop(1, withAlpha(color, 0.28));

  ctx.strokeStyle = gradient;
  ctx.lineWidth = barWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let x = step / 2; x < width; x += step) {
    const position = clip.offset + (x / width) * clip.length;
    const index = clamp(Math.floor((position / clip.sourceLength) * peaks.length), 0, peaks.length - 1);
    const amplitude = peaks[index];
    const half = Math.max(0.6, amplitude * center * 0.92);
    ctx.moveTo(x, center - half);
    ctx.lineTo(x, center + half);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.075)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, center + 0.5);
  ctx.lineTo(width, center + 0.5);
  ctx.stroke();
}

function drawMidi(ctx, width, height, clip, color) {
  const rows = 16;
  const pad = 5;
  const rowHeight = (height - pad * 2) / rows;
  const isDrums = /drum|kit|perc/i.test(clip.name);

  ctx.lineWidth = 1;
  for (let row = 0; row < rows; row += 1) {
    if (row % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.018)';
      ctx.fillRect(0, pad + row * rowHeight, width, rowHeight);
    }
  }

  const notes = synthNotes(clip.seed, clip.sourceLength, isDrums ? 0.72 : 0.48);
  for (const note of notes) {
    if (note.start + note.length < clip.offset) continue;
    if (note.start > clip.offset + clip.length) continue;
    const pitch = isDrums ? note.pitch % 4 : note.pitch;
    const sourceX = ((note.start - clip.offset) / clip.length) * width;
    const noteWidth = Math.max(2.5, (note.length / clip.length) * width);
    const noteHeight = Math.max(2, rowHeight - 1.4);
    const x = clamp(sourceX, -noteWidth, width);
    const y = pad + (pitch / rows) * (height - pad * 2);
    const alpha = 0.35 + note.velocity * 0.55;

    ctx.fillStyle = withAlpha(color, alpha);
    ctx.beginPath();
    const radius = Math.min(2, noteHeight / 2);
    const w = Math.min(noteWidth, width - x);
    if (w <= 0) continue;
    ctx.roundRect
      ? ctx.roundRect(x, y, w, noteHeight, radius)
      : ctx.rect(x, y, w, noteHeight);
    ctx.fill();
  }

  // Faint keyboard strip on the left, DAW style.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, 5, height);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  for (let row = 0; row < rows; row += 1) {
    if (row % 7 === 1 || row % 7 === 3 || row % 7 === 6) {
      ctx.fillRect(0, pad + row * rowHeight + rowHeight / 2 - 0.5, 3, 1);
    }
  }
}

export const WaveformCanvas = React.memo(function WaveformCanvas({ clip, color, dimmed = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (clip.kind === 'midi') drawMidi(ctx, width, height, clip, color);
      else drawWaveform(ctx, width, height, clip, color);

      if (dimmed) {
        ctx.fillStyle = 'rgba(7,8,11,0.48)';
        ctx.fillRect(0, 0, width, height);
      }
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.parentElement || canvas);
    return () => observer.disconnect();
  }, [clip.kind, clip.seed, clip.offset, clip.length, clip.sourceLength, clip.name, clip.peaks, color, dimmed]);

  return <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />;
});
