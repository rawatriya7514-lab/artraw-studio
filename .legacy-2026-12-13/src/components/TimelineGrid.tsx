import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Split, Trash2, Copy, Volume2, VolumeX } from 'lucide-react';
import { useDawStore } from '@/hooks/useDawStore';
import { beatsToPixels, pixelsToBeats, snapToGrid, getGridLines, formatTimecode } from '@/utils/time';
import type { Track, Clip } from '@/types/daw';

interface TimelineGridProps {
  containerRef: React.RefObject<HTMLDivElement>;
}

export const TimelineGrid: React.FC<TimelineGridProps> = ({ containerRef }) => {
  const {
    tracks,
    clips,
    selectedTrackId,
    selection,
    transport,
    grid,
    updateClip,
    removeClip,
    splitClip,
    duplicateClip,
    selectClip,
    deselectAll,
    setHorizontalScroll,
    setVerticalScroll,
  } = useDawStore();

  const timelineRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectionStart, setSelectionStart] = useState({ x: 0, y: 0 });
  const [draggingClip, setDraggingClip] = useState<{ clipId: string; startX: number; startBeat: number; trackId: string } | null>(null);
  const [resizingClip, setResizingClip] = useState<{ clipId: string; edge: 'left' | 'right'; startX: number; startBeat: number; startDuration: number } | null>(null);

  // Sync scroll with ruler
  useEffect(() => {
    if (timelineRef.current && rulerRef.current) {
      rulerRef.current.scrollLeft = timelineRef.current.scrollLeft;
    }
  }, [grid.horizontalScroll]);

  const handleTimelineScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    setHorizontalScroll(target.scrollLeft);
    if (rulerRef.current) {
      rulerRef.current.scrollLeft = target.scrollLeft;
    }
  };

  const handleVerticalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setVerticalScroll(e.currentTarget.scrollTop);
  };

  // Mouse down on timeline background - start selection
  const handleTimelineMouseDown = (e: React.MouseEvent) => {
    if (e.target !== timelineRef.current) return;
    if (e.button !== 0) return;
    
    e.preventDefault();
    deselectAll();
    setIsSelecting(true);
    setSelectionStart({ x: e.clientX, y: e.clientY });
  };

  // Mouse move - update selection or drag clip
  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (isSelecting) {
      // Selection rectangle logic would go here
      return;
    }

    if (draggingClip) {
      const deltaX = e.clientX - draggingClip.startX;
      const deltaBeats = pixelsToBeats(deltaX, grid.zoomLevel);
      let newStartBeat = draggingClip.startBeat + deltaBeats;
      
      if (grid.snapEnabled) {
        newStartBeat = snapToGrid(newStartBeat, grid.snapDivision);
      }
      
      newStartBeat = Math.max(0, newStartBeat);
      updateClip(draggingClip.clipId, { startTime: newStartBeat });
      return;
    }

    if (resizingClip) {
      const deltaX = e.clientX - resizingClip.startX;
      const deltaBeats = pixelsToBeats(deltaX, grid.zoomLevel);
      let newDuration = resizingClip.startDuration + (resizingClip.edge === 'right' ? deltaBeats : -deltaBeats);
      let newStartBeat = resizingClip.startBeat;
      
      if (resizingClip.edge === 'left') {
        newStartBeat = resizingClip.startBeat + deltaBeats;
        newDuration = resizingClip.startDuration - deltaBeats;
      }
      
      if (grid.snapEnabled) {
        newStartBeat = snapToGrid(newStartBeat, grid.snapDivision);
        newDuration = snapToGrid(newDuration, grid.snapDivision);
      }
      
      newDuration = Math.max(grid.snapDivision, newDuration);
      newStartBeat = Math.max(0, newStartBeat);
      
      updateClip(resizingClip.clipId, { startTime: newStartBeat, duration: newDuration });
      return;
    }
  }, [isSelecting, draggingClip, resizingClip, grid.snapEnabled, grid.snapDivision, grid.zoomLevel, updateClip]);

  const handleMouseUp = useCallback(() => {
    setIsSelecting(false);
    setDraggingClip(null);
    setResizingClip(null);
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection.clips.length > 0) {
          selection.clips.forEach(clipId => removeClip(clipId));
          e.preventDefault();
        }
      }
      
      if (e.key === 'd' && (e.ctrlKey || e.metaKey)) {
        selection.clips.forEach(clipId => duplicateClip(clipId));
        e.preventDefault();
      }
      
      if (e.key === 'Escape') {
        deselectAll();
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selection.clips, removeClip, duplicateClip, deselectAll]);

  const totalDuration = transport.loopEnabled ? transport.loopEnd : (tracks[0]?.clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 16) || 16);
  const totalWidth = beatsToPixels(totalDuration, grid.zoomLevel) + 200;
  const visibleStartBeat = pixelsToBeats(grid.horizontalScroll, grid.zoomLevel);
  const visibleEndBeat = pixelsToBeats(grid.horizontalScroll + (timelineRef.current?.clientWidth || 800), grid.zoomLevel);

  // Ruler
  const rulerLines = getGridLines(0, totalDuration, 1, transport.timeSignature);
  const beatLines = getGridLines(0, totalDuration, grid.snapDivision, transport.timeSignature);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Ruler */}
      <div
        ref={rulerRef}
        className="h-10 bg-daw-surface border-b border-daw-border flex-shrink-0 overflow-hidden"
        style={{ width: totalWidth }}
      >
        {/* Bar numbers */}
        {rulerLines.map((line, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0 flex items-end px-1 text-xs text-daw-text-muted font-mono pointer-events-none"
            style={{ left: beatsToPixels(line.position, grid.zoomLevel) }}
          >
            <div className="h-6 border-l border-daw-border/60" />
            <span className="mb-1 ml-1">{formatTimecode(line.position, transport.bpm, transport.timeSignature).split(':')[0]}</span>
          </div>
        ))}
        {/* Beat lines */}
        {beatLines.map((line, i) => (
          <div
            key={`beat-${i}`}
            className="absolute top-0 bottom-0 w-px pointer-events-none"
            style={{
              left: beatsToPixels(line.position, grid.zoomLevel),
              backgroundColor: line.isMajor ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)',
            }}
          />
        ))}
        {/* Loop brace */}
        {transport.loopEnabled && (
          <>
            <div
              className="absolute top-0 h-2 bg-daw-primary pointer-events-none"
              style={{
                left: beatsToPixels(transport.loopStart, grid.zoomLevel),
                width: beatsToPixels(transport.loopEnd - transport.loopStart, grid.zoomLevel),
              }}
            />
            <div
              className="absolute top-0 w-1 h-4 bg-daw-primary pointer-events-none"
              style={{ left: beatsToPixels(transport.loopStart, grid.zoomLevel) }}
            />
            <div
              className="absolute top-0 w-1 h-4 bg-daw-primary pointer-events-none"
              style={{ left: beatsToPixels(transport.loopEnd, grid.zoomLevel) }}
            />
          </>
        )}
        {/* Playhead */}
        <div
          className="absolute top-0 bottom-0 w-1 bg-daw-primary pointer-events-none z-10 shadow-[0_0_8px_rgba(0,212,170,0.8)]"
          style={{ left: beatsToPixels(transport.currentTime, grid.zoomLevel) }}
        >
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-0 h-0 border-l-3 border-r-3 border-b-5 border-b-daw-primary border-l-transparent border-r-transparent" />
        </div>
      </div>

      {/* Timeline */}
      <div
        ref={timelineRef}
        className="flex-1 overflow-auto relative"
        onScroll={handleTimelineScroll}
        onMouseDown={handleTimelineMouseDown}
        style={{ width: totalWidth }}
      >
        {/* Grid lines background */}
        <div className="absolute inset-0 pointer-events-none z-0">
          {beatLines.map((line, i) => (
            <div
              key={`grid-${i}`}
              className="absolute top-0 bottom-0 w-px"
              style={{
                left: beatsToPixels(line.position, grid.zoomLevel),
                backgroundColor: line.isMajor ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.01)',
              }}
            />
          ))}
        </div>

        {/* Tracks */}
        <div className="relative z-10" style={{ height: tracks.length * 96 }}>
          {tracks.map((track, trackIndex) => (
            <TrackLane
              key={track.id}
              track={track}
              trackIndex={trackIndex}
              visibleStartBeat={visibleStartBeat}
              visibleEndBeat={visibleEndBeat}
              zoomLevel={grid.zoomLevel}
              snapEnabled={grid.snapEnabled}
              snapDivision={grid.snapDivision}
              draggingClip={draggingClip}
              resizingClip={resizingClip}
              onDragStart={setDraggingClip}
              onResizeStart={setResizingClip}
              onSplit={splitClip}
              onDuplicate={duplicateClip}
              onSelect={selectClip}
            />
          ))}
        </div>

        {/* Selection rectangle */}
        {isSelecting && (
          <div
            className="absolute border-2 border-dashed border-daw-primary/50 bg-daw-primary/10 pointer-events-none z-20"
            style={{
              left: Math.min(selectionStart.x, window.mouseX || selectionStart.x) - grid.horizontalScroll,
              top: Math.min(selectionStart.y, window.mouseY || selectionStart.y),
              width: Math.abs((window.mouseX || selectionStart.x) - selectionStart.x),
              height: Math.abs((window.mouseY || selectionStart.y) - selectionStart.y),
            }}
          />
        )}
      </div>
    </div>
  );
};

// Track Lane Component
interface TrackLaneProps {
  track: Track;
  trackIndex: number;
  visibleStartBeat: number;
  visibleEndBeat: number;
  zoomLevel: number;
  snapEnabled: boolean;
  snapDivision: number;
  draggingClip: { clipId: string; startX: number; startBeat: number; trackId: string } | null;
  resizingClip: { clipId: string; edge: 'left' | 'right'; startX: number; startBeat: number; startDuration: number } | null;
  onDragStart: (drag: { clipId: string; startX: number; startBeat: number; trackId: string }) => void;
  onResizeStart: (resize: { clipId: string; edge: 'left' | 'right'; startX: number; startBeat: number; startDuration: number }) => void;
  onSplit: (clipId: string, splitTime: number) => void;
  onDuplicate: (clipId: string) => void;
  onSelect: (clipId: string, multi?: boolean) => void;
}

const TrackLane: React.FC<TrackLaneProps> = ({
  track,
  trackIndex,
  visibleStartBeat,
  visibleEndBeat,
  zoomLevel,
  snapEnabled,
  snapDivision,
  draggingClip,
  resizingClip,
  onDragStart,
  onResizeStart,
  onSplit,
  onDuplicate,
  onSelect,
}) => {
  const laneRef = useRef<HTMLDivElement>(null);
  const trackClips = track.clips.filter(
    c => c.startTime + c.duration >= visibleStartBeat - 1 && c.startTime <= visibleEndBeat + 1
  );

  const handleClipMouseDown = (e: React.MouseEvent, clip: typeof trackClips[0]) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(clip.id, e.shiftKey || e.metaKey || e.ctrlKey);
    onDragStart({
      clipId: clip.id,
      startX: e.clientX,
      startBeat: clip.startTime,
      trackId: track.id,
    });
  };

  const handleResizeMouseDown = (e: React.MouseEvent, clip: typeof trackClips[0], edge: 'left' | 'right') => {
    e.stopPropagation();
    e.preventDefault();
    onResizeStart({
      clipId: clip.id,
      edge,
      startX: e.clientX,
      startBeat: clip.startTime,
      startDuration: clip.duration,
    });
  };

  const handleDoubleClick = (e: React.MouseEvent, clip: typeof trackClips[0]) => {
    e.stopPropagation();
    const clickX = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
    const clickBeat = pixelsToBeats(clickX + beatsToPixels(clip.startTime, zoomLevel), zoomLevel);
    
    if (clickBeat > clip.startTime + 0.1 && clickBeat < clip.startTime + clip.duration - 0.1) {
      onSplit(clip.id, clickBeat);
    }
  };

  const handleContextMenu = (e: React.MouseEvent, clip: typeof trackClips[0]) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(clip.id);
    // Context menu would go here
  };

  return (
    <div
      ref={laneRef}
      className="track-lane relative"
      style={{
        top: trackIndex * 96,
        backgroundColor: trackIndex % 2 === 0 ? 'rgba(255,255,255,0.01)' : 'transparent',
        borderColor: track.color + '33',
      }}
    >
      {/* Clip drop zone */}
      <div className="absolute inset-0" />

      {trackClips.map((clip) => (
        <ClipElement
          key={clip.id}
          clip={clip}
          track={track}
          zoomLevel={zoomLevel}
          snapEnabled={snapEnabled}
          snapDivision={snapDivision}
          isDragging={draggingClip?.clipId === clip.id}
          isResizing={resizingClip?.clipId === clip.id}
          onMouseDown={handleClipMouseDown}
          onResizeMouseDown={handleResizeMouseDown}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          onDuplicate={onDuplicate}
          onSplit={onSplit}
        />
      ))}

      {/* Add clip button at end */}
      <div
        className="absolute right-4 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg border-2 border-dashed border-daw-border/50 flex items-center justify-center text-daw-text-muted hover:border-daw-primary hover:bg-daw-primary/10 hover:text-daw-primary transition-all cursor-pointer"
        onClick={() => {
          // Add new clip at end of track
        }}
        title="Add clip"
      >
        <span className="text-xl">+</span>
      </div>
    </div>
  );
};

// Clip Element Component
interface ClipElementProps {
  clip: Clip;
  track: Track;
  zoomLevel: number;
  snapEnabled: boolean;
  snapDivision: number;
  isDragging: boolean;
  isResizing: boolean;
  onMouseDown: (e: React.MouseEvent, clip: Clip) => void;
  onResizeMouseDown: (e: React.MouseEvent, clip: Clip, edge: 'left' | 'right') => void;
  onDoubleClick: (e: React.MouseEvent, clip: Clip) => void;
  onContextMenu: (e: React.MouseEvent, clip: Clip) => void;
  onDuplicate: (clipId: string) => void;
  onSplit: (clipId: string, splitTime: number) => void;
}

const ClipElement: React.FC<ClipElementProps> = ({
  clip,
  track,
  zoomLevel,
  snapEnabled,
  snapDivision,
  isDragging,
  isResizing,
  onMouseDown,
  onResizeMouseDown,
  onDoubleClick,
  onContextMenu,
  onDuplicate,
  onSplit,
}) => {
  const clipRef = useRef<HTMLDivElement>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [waveformData] = useState(() => {
    // Generate mock waveform for demo
    const width = beatsToPixels(clip.duration, zoomLevel);
    const points = Math.max(10, Math.floor(width / 4));
    return { min: Array(points).fill(0).map(() => Math.random() * -0.8), max: Array(points).fill(0).map(() => Math.random() * 0.8), length: points };
  });

  const left = beatsToPixels(clip.startTime, zoomLevel);
  const width = Math.max(beatsToPixels(clip.duration, zoomLevel), 30);
  const clipColor = clip.color || track.color;

  const handleSplit = (e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = clipRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clickX = e.clientX - rect.left;
    const clickBeat = pixelsToBeats(clickX, zoomLevel) + clip.startTime;
    onSplit(clip.id, clickBeat);
  };

  return (
    <div
      ref={clipRef}
      className={`clip ${clip.selected ? 'clip-selected' : ''} ${isDragging ? 'opacity-75' : ''}`}
      style={{
        left,
        width,
        backgroundColor: clipColor + (clip.selected ? 'CC' : '80'),
        borderColor: clipColor + '66',
        cursor: isResizing ? (isResizing === 'left' ? 'w-resize' : 'e-resize') : 'grab',
        zIndex: clip.selected || isDragging ? 10 : 1,
      }}
      onMouseDown={(e) => onMouseDown(e, clip)}
      onDoubleClick={(e) => onDoubleClick(e, clip)}
      onContextMenu={(e) => onContextMenu(e, clip)}
      draggable={!isResizing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onMouseDown(e, clip);
      }}
    >
      {/* Waveform Visualization */}
      <div className="absolute inset-0 flex items-center overflow-hidden" style={{ clipPath: 'inset(2px 4px 2px 4px)' }}>
        <canvas
          width={Math.max(width, 1)}
          height={20}
          className="absolute inset-0"
          style={{ opacity: 0.8 }}
        />
      </div>

      {/* Clip Name */}
      <span className="relative z-10 truncate pr-8 text-shadow-sm">
        {clip.name}
      </span>

      {/* Left Resize Handle */}
      <div
        className="clip-split left-0"
        onMouseDown={(e) => onResizeMouseDown(e, clip, 'left')}
        title="Trim start"
      />

      {/* Right Resize Handle */}
      <div
        className="clip-split right-0"
        onMouseDown={(e) => onResizeMouseDown(e, clip, 'right')}
        title="Trim end"
      />

      {/* Split Handle (center) */}
      <div
        className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-1 bg-daw-accent/30 cursor-col-resize hover:bg-daw-accent hover:w-2 transition-all duration-100"
        onMouseDown={handleSplit}
        title="Split clip (double-click)"
      />

      {/* Fade In/Out Handles */}
      {clip.fadeIn > 0 && (
        <div
          className="absolute top-0 bottom-0 left-0 w-4 bg-gradient-to-r from-transparent to-black/50 pointer-events-none"
          style={{ width: Math.min(beatsToPixels(clip.fadeIn, zoomLevel), width / 2) }}
        />
      )}
      {clip.fadeOut > 0 && (
        <div
          className="absolute top-0 bottom-0 right-0 w-4 bg-gradient-to-l from-transparent to-black/50 pointer-events-none"
          style={{ width: Math.min(beatsToPixels(clip.fadeOut, zoomLevel), width / 2) }}
        />
      )}

      {/* Gain Badge */}
      {clip.gain !== 1 && (
        <span className="absolute top-1 right-1 text-xs bg-black/70 px-1 rounded font-mono text-daw-primary">
          {clip.gain > 1 ? '+' : ''}{Math.round((clip.gain - 1) * 100)}%
        </span>
      )}

      {/* Context Menu */}
      {showMenu && (
        <div className="absolute bottom-full right-0 mb-1 min-w-[140px] bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg overflow-hidden z-30 animate-slide-up">
          <button className="w-full px-3 py-2 text-left text-daw-text hover:bg-daw-border flex items-center gap-2" onClick={() => { setShowMenu(false); onDuplicate(clip.id); }}>
            <Copy className="w-4 h-4" /> Duplicate
          </button>
          <button className="w-full px-3 py-2 text-left text-daw-text hover:bg-daw-border flex items-center gap-2" onClick={() => { setShowMenu(false); onSplit(clip.id, clip.startTime + clip.duration / 2); }}>
            <Split className="w-4 h-4" /> Split at Center
          </button>
          <button className="w-full px-3 py-2 text-left text-daw-text hover:bg-daw-border flex items-center gap-2" onClick={() => { setShowMenu(false); /* Mute clip */ }}>
            <VolumeX className="w-4 h-4" /> Mute Clip
          </button>
          <button className="w-full px-3 py-2 text-left text-daw-accent hover:bg-daw-border flex items-center gap-2" onClick={() => { setShowMenu(false); /* Delete */ }}>
            <Trash2 className="w-4 h-4" /> Delete
          </button>
        </div>
      )}
    </div>
  );
};

export default TimelineGrid;