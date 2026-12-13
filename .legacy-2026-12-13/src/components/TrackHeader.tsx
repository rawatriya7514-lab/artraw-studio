import React, { useRef, useEffect, useState } from 'react';
import {
  Mic, MicOff, Volume2, VolumeX, Circle, 
  PanLeft, PanRight, MoreHorizontal, GripVertical,
  Trash2, Copy, Settings, Headphones,
} from 'lucide-react';
import { useDawStore } from '@/hooks/useDawStore';
import type { Track } from '@/types/daw';

interface TrackHeaderProps {
  track: Track;
  index: number;
  isSelected: boolean;
  onDragStart: (e: React.DragEvent, trackId: string) => void;
  onDrop: (e: React.DragEvent, targetTrackId: string) => void;
  onDragOver: (e: React.DragEvent) => void;
}

export const TrackHeader: React.FC<TrackHeaderProps> = ({
  track,
  index,
  isSelected,
  onDragStart,
  onDrop,
  onDragOver,
}) => {
  const {
    updateTrack,
    removeTrack,
    duplicateTrack,
    setSelectedTrack,
    mixerChannels,
  } = useDawStore();

  const channel = mixerChannels[track.id];
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [showPanSlider, setShowPanSlider] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleVolumeChange = (value: number) => {
    updateTrack(track.id, { volume: value });
  };

  const handlePanChange = (value: number) => {
    updateTrack(track.id, { pan: value });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (window.confirm(`Delete track "${track.name}"?`)) {
        removeTrack(track.id);
      }
    }
  };

  return (
    <div
      ref={menuRef}
      className={`track-header ${isSelected ? 'bg-daw-primary/10 border-r-2 border-daw-primary' : ''}`}
      draggable
      onDragStart={(e) => onDragStart(e, track.id)}
      onDrop={(e) => onDrop(e, track.id)}
      onDragOver={onDragOver}
      onClick={() => setSelectedTrack(track.id)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="button"
      aria-label={`Track ${index + 1}: ${track.name}`}
    >
      {/* Drag Handle */}
      <button
        className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
        onClick={(e) => e.stopPropagation()}
        onDragStart={(e) => onDragStart(e, track.id)}
        aria-label="Drag to reorder"
      >
        <GripVertical className="w-5 h-5" />
      </button>

      {/* Track Color Indicator */}
      <div
        className="w-1 h-full rounded-l"
        style={{ backgroundColor: track.color }}
      />

      {/* Track Type Icon */}
      <button
        className="btn-icon p-1 text-daw-text-muted"
        onClick={(e) => e.stopPropagation()}
        disabled
        aria-label={`Track type: ${track.type}`}
      >
        {track.type === 'audio' && <Mic className="w-4 h-4" />}
        {track.type === 'midi' && (
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M6 8h4M14 8h4M10 12h4" />
          </svg>
        )}
        {track.type === 'instrument' && (
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M8 8v8M16 8v8" />
            <path d="M6 12h12" />
          </svg>
        )}
      </button>

      {/* Track Name */}
      <input
        type="text"
        value={track.name}
        onChange={(e) => {
          e.stopPropagation();
          updateTrack(track.id, { name: e.target.value });
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="flex-1 min-w-0 bg-transparent border-none outline-none text-daw-text text-sm truncate"
        placeholder="Track name"
      />

      {/* Mute / Solo / Arm / Input Monitoring */}
      <div className="flex items-center gap-0.5">
        <button
          className={`btn-icon p-1.5 ${track.muted ? 'bg-daw-track-red/20 text-daw-track-red' : 'text-daw-text-muted'}`}
          onClick={(e) => {
            e.stopPropagation();
            updateTrack(track.id, { muted: !track.muted });
          }}
          title="Mute (M)"
          aria-label={track.muted ? 'Unmute' : 'Mute'}
          aria-pressed={track.muted}
        >
          {track.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          className={`btn-icon p-1.5 ${track.solo ? 'bg-daw-track-yellow/20 text-daw-track-yellow' : 'text-daw-text-muted'}`}
          onClick={(e) => {
            e.stopPropagation();
            updateTrack(track.id, { solo: !track.solo });
          }}
          title="Solo (S)"
          aria-label={track.solo ? 'Unsolo' : 'Solo'}
          aria-pressed={track.solo}
        >
          <Headphones className="w-4 h-4" />
        </button>

        <button
          className={`btn-icon p-1.5 ${track.armed ? 'bg-daw-accent/20 text-daw-accent animate-pulse' : 'text-daw-text-muted'}`}
          onClick={(e) => {
            e.stopPropagation();
            updateTrack(track.id, { armed: !track.armed });
          }}
          title="Arm for Recording (R)"
          aria-label={track.armed ? 'Disarm' : 'Arm for Recording'}
          aria-pressed={track.armed}
        >
          <Circle className="w-4 h-4" />
        </button>

        <button
          className={`btn-icon p-1.5 ${track.inputMonitoring ? 'bg-daw-primary/20 text-daw-primary' : 'text-daw-text-muted'}`}
          onClick={(e) => {
            e.stopPropagation();
            updateTrack(track.id, { inputMonitoring: !track.inputMonitoring });
          }}
          title="Input Monitoring (I)"
          aria-label={track.inputMonitoring ? 'Disable Input Monitoring' : 'Enable Input Monitoring'}
          aria-pressed={track.inputMonitoring}
        >
          <Mic className="w-4 h-4" />
        </button>
      </div>

      {/* Volume Fader */}
      <div className="relative flex items-center gap-2">
        <button
          className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
          onClick={(e) => {
            e.stopPropagation();
            setShowVolumeSlider(!showVolumeSlider);
            setShowPanSlider(false);
          }}
          aria-label="Volume"
        >
          <Volume2 className="w-4 h-4" />
        </button>
        
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={track.volume}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          onClick={(e) => e.stopPropagation()}
          className="slider flex-1 max-w-[80px]"
          aria-label="Track volume"
        />
        <span className="text-xs text-daw-text-muted font-mono w-10 text-right">
          {Math.round(track.volume * 100)}%
        </span>

        {showVolumeSlider && (
          <div
            className="absolute bottom-full left-0 mb-1 p-2 bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={track.volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="slider w-16 h-24 rotate-90 origin-center"
              style={{ transform: 'rotate(90deg)' }}
            />
          </div>
        )}
      </div>

      {/* Pan Knob */}
      <div className="relative flex items-center gap-1">
        <button
          className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
          onClick={(e) => {
            e.stopPropagation();
            setShowPanSlider(!showPanSlider);
            setShowVolumeSlider(false);
          }}
          aria-label="Pan"
        >
          <PanLeft className="w-4 h-4" />
          <PanRight className="w-4 h-4 ml-1" />
        </button>
        
        <div
          className="knob"
          onClick={(e) => e.stopPropagation()}
          role="slider"
          aria-label={`Pan: ${track.pan > 0 ? 'R' : track.pan < 0 ? 'L' : 'C'} ${Math.abs(Math.round(track.pan * 100))}`}
          tabIndex={0}
          onKeyDown={(e) => {
            e.stopPropagation();
            let newPan = track.pan;
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') newPan = Math.min(1, newPan + 0.05);
            if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') newPan = Math.max(-1, newPan - 0.05);
            if (e.key === 'Home') newPan = 0;
            if (newPan !== track.pan) handlePanChange(newPan);
          }}
        >
          <div
            className="w-full h-full relative"
            style={{
              transform: `rotate(${track.pan * 45}deg)`,
              transformOrigin: 'center',
            }}
          >
            <div className="absolute top-1/2 left-1/2 w-1 h-6 -translate-x-1/2 -translate-y-1/2 bg-daw-primary rounded" />
            <div className="absolute inset-0 border border-daw-border/50 rounded-full" />
            <div className="absolute top-1/2 left-1/2 w-6 h-6 -translate-x-1/2 -translate-y-1/2 border-t-2 border-daw-primary rounded-full" />
          </div>
        </div>

        <span className="text-xs text-daw-text-muted font-mono w-10">
          {track.pan === 0 ? 'C' : track.pan > 0 ? `R${Math.round(track.pan * 100)}` : `L${Math.round(Math.abs(track.pan) * 100)}`}
        </span>

        {showPanSlider && (
          <div
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 p-2 bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="range"
              min="-1"
              max="1"
              step="0.01"
              value={track.pan}
              onChange={(e) => handlePanChange(Number(e.target.value))}
              className="slider w-32"
            />
            <div className="text-center text-xs text-daw-text-muted mt-1">
              {track.pan === 0 ? 'Center' : track.pan > 0 ? `Right ${Math.round(track.pan * 100)}%` : `Left ${Math.round(Math.abs(track.pan) * 100)}%`}
            </div>
          </div>
        )}
      </div>

      {/* Meter */}
      {channel && (
        <div className="relative w-4 h-full ml-2 flex items-end">
          <div
            className="w-full h-full bg-daw-border/30 rounded transition-all duration-50"
            style={{ height: `${channel.meterLevel * 100}%` }}
          >
            <div
              className="w-full h-0.5 bg-daw-accent rounded"
              style={{ height: `${channel.peakLevel * 100}%`, top: `${channel.peakLevel * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* More Menu */}
      <div className="relative ml-1">
        <button
          className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
          onClick={(e) => {
            e.stopPropagation();
            setShowMenu(!showMenu);
          }}
          aria-label="Track options"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {showMenu && (
          <div
            className="absolute right-0 top-full mt-1 min-w-[160px] bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg overflow-hidden z-30 animate-slide-down"
          >
            <button
              className="w-full px-3 py-2 text-left text-daw-text hover:bg-daw-border flex items-center gap-2"
              onClick={() => {
                setShowMenu(false);
                duplicateTrack(track.id);
              }}
            >
              <Copy className="w-4 h-4" />
              Duplicate Track
            </button>
            <button
              className="w-full px-3 py-2 text-left text-daw-text hover:bg-daw-border flex items-center gap-2"
              onClick={() => {
                setShowMenu(false);
                updateTrack(track.id, { name: `${track.name} (Renamed)` });
              }}
            >
              <Settings className="w-4 h-4" />
              Rename
            </button>
            <button
              className="w-full px-3 py-2 text-left text-daw-accent hover:bg-daw-border flex items-center gap-2"
              onClick={() => {
                setShowMenu(false);
                if (window.confirm(`Delete track "${track.name}"?`)) {
                  removeTrack(track.id);
                }
              }}
            >
              <Trash2 className="w-4 h-4" />
              Delete Track
            </button>
          </div>
        )}
      </div>
    </div>
  );
};