import type { TransportState } from '@/types/daw';

export const formatTimecode = (
  beats: number,
  bpm: number,
  timeSignature: { numerator: number; denominator: number }
): string => {
  const beatsPerBar = timeSignature.numerator * (4 / timeSignature.denominator);
  const bars = Math.floor(beats / beatsPerBar);
  const beatsInBar = beats % beatsPerBar;
  const beat = Math.floor(beatsInBar) + 1;
  const tick = Math.round((beatsInBar % 1) * 960); // 960 ticks per beat
  return `${bars + 1}:${beat}:${tick.toString().padStart(3, '0')}`;
};

export const formatTime = (beats: number, bpm: number): string => {
  const seconds = (beats / bpm) * 60;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${mins}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
};

export const beatsToPixels = (beats: number, zoomLevel: number): number => {
  return beats * zoomLevel;
};

export const pixelsToBeats = (pixels: number, zoomLevel: number): number => {
  return pixels / zoomLevel;
};

export const snapToGrid = (beats: number, division: number): number => {
  return Math.round(beats / division) * division;
};

export const getBarDuration = (timeSignature: { numerator: number; denominator: number }): number => {
  return timeSignature.numerator * (4 / timeSignature.denominator);
};

export const getBeatDuration = (bpm: number): number => {
  return 60 / bpm; // seconds per beat
};

export const getPixelPerSecond = (zoomLevel: number, bpm: number): number => {
  return zoomLevel * (bpm / 60);
};

export const formatBPM = (bpm: number): string => {
  return `${Math.round(bpm)}`;
};

export const parseBPM = (input: string): number => {
  const parsed = parseFloat(input);
  return isNaN(parsed) ? 120 : Math.max(20, Math.min(300, parsed));
};

export const getGridLines = (
  startBeat: number,
  endBeat: number,
  division: number,
  timeSignature: { numerator: number; denominator: number }
): { position: number; isMajor: boolean }[] => {
  const lines: { position: number; isMajor: boolean }[] = [];
  const barDuration = getBarDuration(timeSignature);
  
  const start = Math.floor(startBeat / division) * division;
  
  for (let beat = start; beat <= endBeat; beat += division) {
    const isMajor = Math.abs(beat % barDuration) < 0.001;
    lines.push({ position: beat, isMajor });
  }
  
  return lines;
};

export const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value));
};

export const lerp = (a: number, b: number, t: number): number => {
  return a + (b - a) * t;
};

export const dbToGain = (db: number): number => {
  return Math.pow(10, db / 20);
};

export const gainToDb = (gain: number): number => {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
};

export const panToGain = (pan: number): { left: number; right: number } => {
  // Equal power panning
  const angle = (pan + 1) * Math.PI / 4; // -1 to 1 -> 0 to PI/2
  return {
    left: Math.cos(angle),
    right: Math.sin(angle),
  };
};