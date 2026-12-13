import React, { useRef, useEffect, useState } from 'react';
import { useDawStore } from '@/hooks/useDawStore';
import { TransportBar } from '@/components/TransportBar';
import { TrackHeader } from '@/components/TrackHeader';
import { TimelineGrid } from '@/components/TimelineGrid';
import { BottomDrawer } from '@/components/BottomDrawer';
import { AISidebar } from '@/components/AISidebar';

export const App: React.FC = () => {
  const {
    tracks,
    selectedTrackId,
    transport,
    grid,
    bottomDrawerOpen,
    bottomDrawerHeight,
    rightSidebarOpen,
    rightSidebarWidth,
    setBottomDrawerOpen,
    setBottomDrawerHeight,
    setRightSidebarOpen,
    setRightSidebarWidth,
    createNewProject,
    setSelectedTrack,
    updateTrack,
    updateMixerChannel,
  } = useDawStore();

  const timelineContainerRef = useRef<HTMLDivElement>(null);
  const [showWelcome, setShowWelcome] = useState(true);
  const [initialized, setInitialized] = useState(false);

  // Initialize project on mount
  useEffect(() => {
    const savedProject = localStorage.getItem('daw-project');
    if (savedProject) {
      try {
        const project = JSON.parse(savedProject);
        // Rehydrate the project
        // For now, just create new project
        createNewProject();
      } catch {
        createNewProject();
      }
    } else {
      createNewProject();
    }
    setInitialized(true);
  }, [createNewProject]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }

      switch (e.key) {
        case ' ':
          e.preventDefault();
          if (transport.playing) {
            // Pause handled by transport
          }
          break;
        case 'Enter':
          e.preventDefault();
          // Stop
          break;
        case 'r':
        case 'R':
          // Record
          break;
        case 'l':
        case 'L':
          // Loop
          break;
        case 'm':
        case 'M':
          if (selectedTrackId) {
            updateTrack(selectedTrackId, { muted: true });
          }
          break;
        case 's':
        case 'S':
          if (selectedTrackId) {
            updateTrack(selectedTrackId, { solo: !tracks.find(t => t.id === selectedTrackId)?.solo });
          }
          break;
        case 'ArrowLeft':
          if (e.shiftKey) {
            // Nudge left
          }
          break;
        case 'ArrowRight':
          if (e.shiftKey) {
            // Nudge right
          }
          break;
        case '=':
        case '+':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            // Zoom in
          }
          break;
        case '-':
        case '_':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            // Zoom out
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [transport.playing, selectedTrackId, tracks, updateTrack]);

  // Handle track drag and drop for reordering
  const handleDragStart = (e: React.DragEvent, trackId: string) => {
    e.dataTransfer.setData('trackId', trackId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetTrackId: string) => {
    e.preventDefault();
    const sourceTrackId = e.dataTransfer.getData('trackId');
    if (sourceTrackId && sourceTrackId !== targetTrackId) {
      const trackIds = tracks.map(t => t.id);
      const sourceIndex = trackIds.indexOf(sourceTrackId);
      const targetIndex = trackIds.indexOf(targetTrackId);
      if (sourceIndex !== -1 && targetIndex !== -1) {
        const newTrackIds = [...trackIds];
        const [removed] = newTrackIds.splice(sourceIndex, 1);
        newTrackIds.splice(targetIndex, 0, removed);
        // Update track order
        // This would need a reorderTracks action in the store
      }
    }
  };

  if (!initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center daw-bg">
        <div className="text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl flex items-center justify-center" style={{ backgroundColor: '#00d4aa20' }}>
            <svg className="w-8 h-8 text-daw-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="2" width="20" height="20" rx="4" />
              <path d="M8 12h8M12 8v8" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold mb-2">DAW Studio</h1>
          <p className="text-daw-text-muted">Initializing...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen daw-bg flex flex-col">
      {/* Transport Bar */}
      <TransportBar />

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left: Track Headers */}
        <div className="w-[240px] flex-shrink-0 border-r border-daw-border bg-daw-surface overflow-y-auto">
          <div className="h-16 border-b border-daw-border flex items-center justify-between px-3">
            <span className="text-sm font-medium text-daw-text-muted">TRACKS ({tracks.length})</span>
            <button
              className="btn-icon p-1.5 text-daw-text-muted hover:text-daw-primary"
              onClick={() => {
                const newTrack = {
                  name: `Audio ${tracks.filter(t => t.type === 'audio').length + 1}`,
                  type: 'audio' as const,
                  color: '#00d4aa',
                  muted: false,
                  solo: false,
                  armed: false,
                  volume: 0.75,
                  pan: 0,
                  clips: [],
                  height: 80,
                  inputMonitoring: false,
                };
                // This would need to be added via store
              }}
              title="Add Track"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
          
          <div className="flex-1 overflow-y-auto">
            {tracks.map((track, index) => (
              <TrackHeader
                key={track.id}
                track={track}
                index={index}
                isSelected={track.id === selectedTrackId}
                onDragStart={handleDragStart}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
              />
            ))}
            
            {/* Drop zone for new tracks */}
            <div className="h-16 border-t border-daw-border flex items-center justify-center">
              <div className="text-center text-daw-text-muted">
                <p className="text-sm">Drag tracks to reorder</p>
                <p className="text-xs mt-1">Drop audio files to create new tracks</p>
              </div>
            </div>
          </div>
        </div>

        {/* Center: Timeline Grid */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          <TimelineGrid containerRef={timelineContainerRef} />
        </div>
      </div>

      {/* Bottom Drawer */}
      <BottomDrawer
        isOpen={bottomDrawerOpen}
        height={bottomDrawerHeight}
        onHeightChange={setBottomDrawerHeight}
        onClose={() => setBottomDrawerOpen(false)}
      />

      {/* Right Sidebar: AI Assistant */}
      <AISidebar
        isOpen={rightSidebarOpen}
        width={rightSidebarWidth}
        onWidthChange={setRightSidebarWidth}
        onClose={() => setRightSidebarOpen(false)}
      />

      {/* Welcome Overlay */}
      {showWelcome && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-daw-bg/95 backdrop-blur-sm">
          <div className="max-w-2xl mx-auto p-8 text-center">
            <div className="w-20 h-20 mx-auto mb-6 rounded-2xl flex items-center justify-center" style={{ backgroundColor: '#00d4aa20' }}>
              <svg className="w-10 h-10 text-daw-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="2" width="20" height="20" rx="4" />
                <path d="M8 12h8M12 8v8" />
              </svg>
            </div>
            <h1 className="text-3xl font-bold mb-2">Welcome to DAW Studio</h1>
            <p className="text-daw-text-muted mb-6 max-w-md mx-auto">
              A BandLab-inspired Digital Audio Workstation built with React, Tailwind CSS, and Lucide icons.
              Start creating music right in your browser.
            </p>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 max-w-md mx-auto text-left">
              <div className="p-4 bg-daw-surface-elevated rounded-xl border border-daw-border">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#00d4aa20' }}>
                    <svg className="w-5 h-5 text-daw-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polygon points="5 3 19 12 5 21 5 3" />
                    </svg>
                  </div>
                  <span className="font-medium">Transport Controls</span>
                </div>
                <p className="text-sm text-daw-text-muted">Play, record, loop, BPM, time signature</p>
              </div>
              
              <div className="p-4 bg-daw-surface-elevated rounded-xl border border-daw-border">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#4488ff20' }}>
                    <svg className="w-5 h-5 text-daw-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="2" width="20" height="20" rx="4" />
                      <path d="M8 12h8M12 8v8" />
                    </svg>
                  </div>
                  <span className="font-medium">Multi-Track Timeline</span>
                </div>
                <p className="text-sm text-daw-text-muted">Drag, split, trim clips with grid snapping</p>
              </div>
              
              <div className="p-4 bg-daw-surface-elevated rounded-xl border border-daw-border">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#aa44ff20' }}>
                    <svg className="w-5 h-5 text-daw-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polygon points="12 2 22 8.5 22 15.5 12 22 2 15.5 2 8.5 12 2" />
                      <path d="M12 22V12M22 15.5L12 9.5L2 15.5" />
                    </svg>
                  </div>
                  <span className="font-medium">AI Assistant</span>
                </div>
                <p className="text-sm text-daw-text-muted">Smart production help & quick actions</p>
              </div>
            </div>
            
            <div className="space-y-3">
              <button
                className="btn-primary w-full py-3 text-lg"
                onClick={() => setShowWelcome(false)}
              >
                Start Creating
              </button>
              <button
                className="btn-secondary w-full py-2"
                onClick={() => {
                  setShowWelcome(false);
                  // Could open tutorial
                }}
              >
                Show Keyboard Shortcuts
              </button>
            </div>
            
            <p className="mt-6 text-xs text-daw-text-muted">
              Press <kbd className="px-1.5 py-0.5 bg-daw-surface-elevated rounded text-daw-text">Space</kbd> to play/pause • 
              <kbd className="px-1.5 py-0.5 bg-daw-surface-elevated rounded text-daw-text">R</kbd> to record • 
              <kbd className="px-1.5 py-0.5 bg-daw-surface-elevated rounded text-daw-text">L</kbd> for loop
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;