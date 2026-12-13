export interface WaveformData {
  min: number[];
  max: number[];
  length: number;
}

export const generateWaveformData = (
  audioBuffer: AudioBuffer,
  samplesPerPixel: number = 1
): WaveformData => {
  const { numberOfChannels, length } = audioBuffer;
  const min: number[] = [];
  const max: number[] = [];
  
  const step = Math.max(1, Math.floor(length / samplesPerPixel));
  
  for (let i = 0; i < length; i += step) {
    let minVal = 1;
    let maxVal = -1;
    
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      const end = Math.min(i + step, length);
      
      for (let j = i; j < end; j++) {
        const val = channelData[j];
        minVal = Math.min(minVal, val);
        maxVal = Math.max(maxVal, val);
      }
    }
    
    min.push(minVal);
    max.push(maxVal);
  }
  
  return { min, max, length: min.length };
};

export const createWaveformPeaks = (
  audioBuffer: AudioBuffer,
  targetLength: number
): number[] => {
  const { numberOfChannels, length } = audioBuffer;
  const step = length / targetLength;
  const peaks: number[] = [];
  
  for (let i = 0; i < targetLength; i++) {
    const start = Math.floor(i * step);
    const end = Math.floor((i + 1) * step);
    let maxVal = 0;
    
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let j = start; j < end; j++) {
        maxVal = Math.max(maxVal, Math.abs(channelData[j]));
      }
    }
    
    peaks.push(maxVal);
  }
  
  return peaks;
};

export const renderWaveformToCanvas = (
  ctx: CanvasRenderingContext2D,
  waveform: WaveformData,
  width: number,
  height: number,
  color: string = '#00d4aa',
  backgroundColor: string = 'transparent'
): void => {
  const { min, max, length } = waveform;
  const centerY = height / 2;
  const scale = height / 2 * 0.9;
  
  ctx.clearRect(0, 0, width, height);
  
  if (backgroundColor !== 'transparent') {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
  }
  
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  
  const step = width / length;
  
  // Draw positive waveform
  ctx.beginPath();
  for (let i = 0; i < length; i++) {
    const x = i * step;
    const y = centerY - max[i] * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  
  // Draw negative waveform (mirrored)
  ctx.beginPath();
  for (let i = 0; i < length; i++) {
    const x = i * step;
    const y = centerY - min[i] * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
};

export const generateMockWaveform = (length: number = 200): WaveformData => {
  const min: number[] = [];
  const max: number[] = [];
  
  for (let i = 0; i < length; i++) {
    // Simulate audio with some variation
    const envelope = Math.sin(i / length * Math.PI) * 0.5 + 0.5;
    const noise = (Math.random() - 0.5) * 0.3;
    const signal = envelope * (0.3 + noise);
    
    min.push(-signal);
    max.push(signal);
  }
  
  return { min, max, length };
};

export const getWaveformPeaksForClip = (
  clipStartOffset: number,
  clipDurationBeats: number,
  zoomLevel: number,
  fullWaveform: WaveformData
): WaveformData => {
  const startPixel = clipStartOffset * zoomLevel;
  const endPixel = startPixel + clipDurationBeats * zoomLevel;
  const startIndex = Math.floor(startPixel / fullWaveform.length * fullWaveform.min.length);
  const endIndex = Math.floor(endPixel / fullWaveform.length * fullWaveform.min.length);
  
  return {
    min: fullWaveform.min.slice(startIndex, endIndex),
    max: fullWaveform.max.slice(startIndex, endIndex),
    length: endIndex - startIndex,
  };
};