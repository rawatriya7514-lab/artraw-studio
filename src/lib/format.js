import { PPQ } from './constants';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const pad = (value, length) => String(value).padStart(length, '0');

export function beatsPerBar(timeSignature) {
  const numerator = Number(String(timeSignature).split('/')[0]);
  return Number.isFinite(numerator) && numerator > 0 ? numerator : 4;
}

export function snapUnit(mode, barLength) {
  switch (mode) {
    case 'bar':
      return barLength;
    case 'half':
      return 2;
    case 'beat':
      return 1;
    case 'quarter':
      return 0.25;
    default:
      return 0;
  }
}

export function snapBeats(value, mode = 'beat', barLength = 4) {
  const unit = snapUnit(mode, barLength);
  if (!unit) return value;
  return Math.round(value / unit) * unit;
}

/**
 * Formats a beat position as Bars : Beats : Ticks.
 * Bars and beats are 1-indexed, ticks are 0-indexed (960 PPQ).
 */
export function formatTimecode(beatPosition, barLength = 4) {
  const safe = Math.max(0, beatPosition || 0);
  const bar = Math.floor(safe / barLength) + 1;
  const beat = Math.floor(safe % barLength) + 1;
  const ticks = Math.floor((safe % 1) * PPQ);
  return {
    bar: pad(bar, 3),
    beat: pad(beat, 2),
    ticks: pad(ticks, 3),
    short: `${pad(bar, 3)}:${pad(beat, 2)}:${pad(ticks, 3)}`,
  };
}

export function formatBarBeat(beatPosition, barLength = 4) {
  const safe = Math.max(0, beatPosition || 0);
  const bar = Math.floor(safe / barLength) + 1;
  const beat = Math.floor(safe % barLength) + 1;
  return `${bar}.${beat}`;
}

export function dbFromFader(value) {
  if (value <= 0) return '-∞';
  const db = 20 * Math.log10(value / 76);
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

export function panLabel(pan) {
  const rounded = Math.round(pan);
  if (rounded === 0) return 'C';
  return rounded < 0 ? `L${Math.abs(rounded)}` : `R${rounded}`;
}

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSeconds(seconds) {
  if (!seconds && seconds !== 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;
}

export function withAlpha(hex, alpha) {
  if (!hex) return `rgba(255,255,255,${alpha})`;
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const int = Number.parseInt(full, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function mixColor(hex, amount = 0.35, target = '#ffffff') {
  const parse = (value) => {
    const clean = value.replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean;
    const int = Number.parseInt(full, 16);
    return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
  };
  const [r1, g1, b1] = parse(hex);
  const [r2, g2, b2] = parse(target);
  const mix = (a, b) => Math.round(a + (b - a) * amount);
  return `rgb(${mix(r1, r2)}, ${mix(g1, g2)}, ${mix(b1, b2)})`;
}

export function sessionBarsFromClips(clips, barLength) {
  const lastEnd = clips.reduce((max, clip) => Math.max(max, clip.start + clip.length), 0);
  const needed = Math.ceil(lastEnd / barLength) + 8;
  return Math.max(32, Math.ceil(needed / 4) * 4);
}
