import React, { useRef, useEffect, useState } from 'react';
import {
  Play, Pause, Stop, RotateCcw, Repeat, 
  ChevronLeft, ChevronRight, Minus, Plus,
  Music, Clock, Volume2, VolumeX,
} from 'lucide-react';
import { useDawStore } from '@/hooks/useDawStore';
import { formatTimecode, formatBPM, parseBPM } from '@/utils/time';

export const TransportBar: React.FC = () => {
  const {
    transport,
    togglePlayPause,
    stop,
    gotoStart,
    gotoEnd,
    setRecording,
    setLoopEnabled,
    setBpm,
    setTimeSignature,
    setMasterVolume,
    setFollowPlayhead,
  } = useDawStore();

  const [bpmInput, setBpmInput] = useState(formatBPM(transport.bpm));
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const volumeRef = useRef<HTMLDivElement>(null);
  const timecodeRef = useRef<HTMLDivElement>(null);

  // Update timecode display
  useEffect(() => {
    const interval = setInterval(() => {
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecode(
          transport.currentTime,
          transport.bpm,
          transport.timeSignature
        );
      }
    }, 50);
    return () => clearInterval(interval);
  }, [transport.currentTime, transport.bpm, transport.timeSignature]);

  // Handle BPM input blur
  const handleBpmBlur = () => {
    setBpm(parseBPM(bpmInput));
    setBpmInput(formatBPM(parseBPM(bpmInput)));
  };

  const handleBpmKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleBpmBlur();
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Escape') {
      setBpmInput(formatBPM(transport.bpm));
      (e.target as HTMLInputElement).blur();
    }
  };

  const timeSignatureOptions = [
    { num: 4, denom: 4, label: '4/4' },
    { num: 3, denom: 4, label: '3/4' },
    { num: 6, denom: 8, label: '6/8' },
    { num: 5, denom: 4, label: '5/4' },
    { num: 7, denom: 8, label: '7/8' },
  ];

  return (
    <div className="fixed top-0 left-0 right-0 z-40 h-16 bg-daw-surface border-b border-daw-border flex items-center justify-between px-4 gap-4">
      {/* Left: Transport Controls */}
      <div className="flex items-center gap-1">
        <button
          className="btn-icon p-2"
          onClick={gotoStart}
          title="Go to Start (Home)"
          disabled={transport.currentTime === 0}
        >
          <ChevronLeft className="w-5 h-5" />
          <ChevronLeft className="w-5 h-5 ml-1" />
        </button>
        
        <button
          className="btn-icon p-2"
          onClick={stop}
          title="Stop (Enter)"
          disabled={!transport.playing && !transport.recording}
        >
          <Stop className="w-5 h-5" />
        </button>
        
        <button
          className={`btn-icon p-2 ${transport.playing ? 'bg-daw-primary/20 text-daw-primary' : ''}`}
          onClick={togglePlayPause}
          title={transport.playing ? 'Pause (Space)' : 'Play (Space)'}
        >
          {transport.playing ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
        </button>
        
        <button
          className={`btn-icon p-2 ${transport.recording ? 'bg-daw-accent/20 text-daw-accent animate-pulse' : ''}`}
          onClick={() => setRecording(!transport.recording)}
          title="Record (R)"
          disabled={transport.playing && !transport.recording}
        >
          <Music className="w-5 h-5" />
        </button>
        
        <button
          className={`btn-icon p-2 ${transport.loopEnabled ? 'bg-daw-primary/20 text-daw-primary' : ''}`}
          onClick={() => setLoopEnabled(!transport.loopEnabled)}
          title="Loop (L)"
        >
          <Repeat className="w-5 h-5" />
        </button>
      </div>

      {/* Center: Timecode Display */}
      <div className="flex items-center gap-4">
        <div className="relative">
          <input
            type="text"
            ref={timecodeRef}
            readOnly
            className="timecode-display bg-daw-bg border-daw-border px-4 py-2 rounded-lg text-center min-w-[160px] font-mono text-lg"
            value={formatTimecode(transport.currentTime, transport.bpm, transport.timeSignature)}
            style={{ fontFamily: 'JetBrains Mono, monospace' }}
          />
        </div>
        
        {/* BPM Control */}
        <div className="flex items-center gap-2 bg-daw-surface-elevated rounded-lg px-3 py-1.5 border border-daw-border">
          <Music className="w-4 h-4 text-daw-text-muted" />
          <input
            type="text"
            value={bpmInput}
            onChange={(e) => setBpmInput(e.targetValue)}
            onBlur={handleBpmBlur}
            onKeyDown={handleBpmKeyDown}
            className="bg-transparent border-none outline-none text-daw-text font-mono text-sm w-16 text-center"
            style={{ fontFamily: 'JetBrains Mono, monospace' }}
          />
          <span className="text-daw-text-muted text-xs">BPM</span>
          <button
            className="btn-icon p-1 -ml-1"
            onClick={() => {
              const newBpm = transport.bpm - 1;
              setBpm(newBpm);
              setBpmInput(formatBPM(newBpm));
            }}
            title="Decrease BPM"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            className="btn-icon p-1"
            onClick={() => {
              const newBpm = transport.bpm + 1;
              setBpm(newBpm);
              setBpmInput(formatBPM(newBpm));
            }}
            title="Increase BPM"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Time Signature */}
        <select
          value={`${transport.timeSignature.numerator}/${transport.timeSignature.denominator}`}
          onChange={(e) => {
            const [num, denom] = e.target.value.split('/').map(Number);
            setTimeSignature(num, denom);
          }}
          className="bg-daw-surface-elevated border-daw-border border rounded-lg px-3 py-1.5 text-daw-text text-sm outline-none focus:ring-2 focus:ring-daw-primary"
        >
          {timeSignatureOptions.map(opt => (
            <option key={`${opt.num}/${opt.denom}`} value={`${opt.num}/${opt.denom}`}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Right: Master Volume & Follow */}
      <div className="flex items-center gap-3">
        <div className="relative">
          <button
            className="btn-icon p-2"
            onClick={() => setShowVolumeSlider(!showVolumeSlider)}
            aria-label="Master Volume"
          >
            {transport.masterVolume === 0 ? (
              <VolumeX className="w-5 h-5" />
            ) : (
              <Volume2 className="w-5 h-5" />
            )}
          </button>
          
          {showVolumeSlider && (
            <div
              className="absolute bottom-full right-0 mb-2 p-3 bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg min-w-[120px]"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={transport.masterVolume}
                onChange={(e) => setMasterVolume(Number(e.target.value))}
                className="slider w-full h-20 rotate-90 origin-center -translate-x-1/2 left-1/2"
                style={{ transform: 'rotate(90deg) translateX(-50%)', transformOrigin: 'center' }}
              />
              <div className="text-center text-xs text-daw-text-muted mt-2">
                {Math.round(transport.masterVolume * 100)}%
              </div>
            </div>
          )}
        </div>

        <button
          className={`btn-icon p-2 ${transport.followPlayhead ? 'bg-daw-primary/20 text-daw-primary' : ''}`}
          onClick={() => setFollowPlayhead(!transport.followPlayhead)}
          title="Follow Playhead"
        >
          <Clock className="w-5 h-5" />
        </button>

        <button
          className="btn-icon p-2"
          onClick={() => setBpm(120)}
          title="Reset BPM to 120"
        >
          <RotateCcw className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};