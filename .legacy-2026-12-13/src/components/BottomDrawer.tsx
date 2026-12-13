import React, { useRef, useEffect, useState } from 'react';
import {
  ChevronUp, ChevronDown, SlidersHorizontal, 
  Music, Volume2, VolumeX, PanLeft, PanRight,
  Zap, Filter, Activity, Compress, Expand,
  Settings, Trash2, Copy, Plus, Minus,
  Send, RotateCcw, Link2,
} from 'lucide-react';
import { useDawStore } from '@/hooks/useDawStore';
import { dbToGain, gainToDb, panToGain } from '@/utils/time';
import type { Track, Effect, MixerChannel } from '@/types/daw';

interface BottomDrawerProps {
  isOpen: boolean;
  height: number;
  onHeightChange: (height: number) => void;
  onClose: () => void;
}

export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  isOpen,
  height,
  onHeightChange,
  onClose,
}) => {
  const {
    tracks,
    selectedTrackId,
    mixerChannels,
    transport,
    updateMixerChannel,
    addEffect,
    removeEffect,
    updateEffect,
    reorderEffects,
  } = useDawStore();

  const [activeTab, setActiveTab] = useState<'mixer' | 'effects'>('mixer');
  const [dragging, setDragging] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);

  const selectedTrack = tracks.find(t => t.id === selectedTrackId);
  const selectedChannel = selectedTrackId ? mixerChannels[selectedTrackId] : null;

  // Handle drag to resize
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.target !== handleRef.current) return;
    setDragging(true);
    e.preventDefault();
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const newHeight = window.innerHeight - e.clientY;
      onHeightChange(Math.max(150, Math.min(600, newHeight)));
    };
    const handleMouseUp = () => setDragging(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, onHeightChange]);

  // Effect parameter configurations
  const effectParams: Record<string, { name: string; min: number; max: number; step: number; unit: string; default: number }[]> = {
    eq: [
      { name: 'Low Gain', min: -24, max: 24, step: 0.5, unit: 'dB', default: 0 },
      { name: 'Low Freq', min: 20, max: 500, step: 1, unit: 'Hz', default: 200 },
      { name: 'Mid Gain', min: -24, max: 24, step: 0.5, unit: 'dB', default: 0 },
      { name: 'Mid Freq', min: 200, max: 5000, step: 10, unit: 'Hz', default: 1000 },
      { name: 'Mid Q', min: 0.1, max: 10, step: 0.1, unit: '', default: 1 },
      { name: 'High Gain', min: -24, max: 24, step: 0.5, unit: 'dB', default: 0 },
      { name: 'High Freq', min: 1000, max: 20000, step: 100, unit: 'Hz', default: 5000 },
    ],
    reverb: [
      { name: 'Room Size', min: 0, max: 1, step: 0.01, unit: '', default: 0.5 },
      { name: 'Decay', min: 0.1, max: 10, step: 0.1, unit: 's', default: 2.5 },
      { name: 'Wet/Dry', min: 0, max: 1, step: 0.01, unit: '', default: 0.3 },
      { name: 'Pre-Delay', min: 0, max: 200, step: 1, unit: 'ms', default: 20 },
      { name: 'Damping', min: 0, max: 1, step: 0.01, unit: '', default: 0.3 },
    ],
    delay: [
      { name: 'Time', min: 0, max: 2, step: 0.01, unit: 's', default: 0.5 },
      { name: 'Feedback', min: 0, max: 0.95, step: 0.01, unit: '', default: 0.4 },
      { name: 'Wet/Dry', min: 0, max: 1, step: 0.01, unit: '', default: 0.3 },
      { name: 'Filter', min: 20, max: 20000, step: 100, unit: 'Hz', default: 5000 },
    ],
    compressor: [
      { name: 'Threshold', min: -60, max: 0, step: 0.5, unit: 'dB', default: -20 },
      { name: 'Ratio', min: 1, max: 20, step: 0.1, unit: ':1', default: 4 },
      { name: 'Attack', min: 0.1, max: 200, step: 0.1, unit: 'ms', default: 10 },
      { name: 'Release', min: 10, max: 2000, step: 1, unit: 'ms', default: 100 },
      { name: 'Knee', min: 0, max: 40, step: 1, unit: 'dB', default: 10 },
      { name: 'Makeup', min: 0, max: 24, step: 0.5, unit: 'dB', default: 0 },
    ],
    gate: [
      { name: 'Threshold', min: -60, max: 0, step: 0.5, unit: 'dB', default: -40 },
      { name: 'Ratio', min: 1, max: 100, step: 0.1, unit: ':1', default: 10 },
      { name: 'Attack', min: 0.1, max: 100, step: 0.1, unit: 'ms', default: 1 },
      { name: 'Release', min: 10, max: 1000, step: 1, unit: 'ms', default: 100 },
      { name: 'Hold', min: 0, max: 1000, step: 1, unit: 'ms', default: 50 },
    ],
    saturation: [
      { name: 'Drive', min: 0, max: 24, step: 0.5, unit: 'dB', default: 6 },
      { name: 'Mix', min: 0, max: 1, step: 0.01, unit: '', default: 0.5 },
      { name: 'Tone', min: 0, max: 1, step: 0.01, unit: '', default: 0.5 },
    ],
    limiter: [
      { name: 'Ceiling', min: -12, max: 0, step: 0.5, unit: 'dB', default: -1 },
      { name: 'Release', min: 1, max: 500, step: 1, unit: 'ms', default: 50 },
    ],
  };

  const effectIcons: Record<string, React.ReactNode> = {
    eq: <Filter className="w-4 h-4" />,
    reverb: <Activity className="w-4 h-4" />,
    delay: <Zap className="w-4 h-4" />,
    compressor: <Compress className="w-4 h-4" />,
    gate: <Expand className="w-4 h-4" />,
    saturation: <Zap className="w-4 h-4" />,
    limiter: <Activity className="w-4 h-4" />,
  };

  const effectColors: Record<string, string> = {
    eq: '#00d4aa',
    reverb: '#4488ff',
    delay: '#aa44ff',
    compressor: '#ff8844',
    gate: '#ffff44',
    saturation: '#ff44aa',
    limiter: '#44ffff',
  };

  return (
    <div
      ref={drawerRef}
      className={`fixed bottom-0 left-0 right-0 z-30 bg-daw-surface border-t border-daw-border transition-all duration-300 flex flex-col ${
        isOpen ? 'translate-y-0' : 'translate-y-full'
      }`}
      style={{ height }}
    >
      {/* Drag Handle */}
      <div
        ref={handleRef}
        className="drawer-handle"
        onMouseDown={handleMouseDown}
        role="slider"
        aria-label="Resize bottom panel"
        tabIndex={0}
      />

      {/* Tabs */}
      <div className="flex border-b border-daw-border px-2">
        <button
          className={`flex-1 py-2 px-4 text-sm font-medium transition-colors ${
            activeTab === 'mixer'
              ? 'text-daw-primary border-b-2 border-daw-primary'
              : 'text-daw-text-muted hover:text-daw-text'
          }`}
          onClick={() => setActiveTab('mixer')}
        >
          <div className="flex items-center justify-center gap-2">
            <SlidersHorizontal className="w-4 h-4" />
            Mixer
          </div>
        </button>
        <button
          className={`flex-1 py-2 px-4 text-sm font-medium transition-colors ${
            activeTab === 'effects'
              ? 'text-daw-primary border-b-2 border-daw-primary'
              : 'text-daw-text-muted hover:text-daw-text'
          }`}
          onClick={() => setActiveTab('effects')}
        >
          <div className="flex items-center justify-center gap-2">
            <Zap className="w-4 h-4" />
            Effects
          </div>
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-auto p-4">
        {activeTab === 'mixer' && (
          <MixerView
            tracks={tracks}
            mixerChannels={mixerChannels}
            transport={transport}
            selectedTrackId={selectedTrackId}
            onUpdateChannel={updateMixerChannel}
          />
        )}
        
        {activeTab === 'effects' && (
          <EffectsRack
            track={selectedTrack}
            channel={selectedChannel}
            effectParams={effectParams}
            effectIcons={effectIcons}
            effectColors={effectColors}
            onAddEffect={addEffect}
            onRemoveEffect={removeEffect}
            onUpdateEffect={updateEffect}
            onReorderEffects={reorderEffects}
          />
        )}
      </div>
    </div>
  );
};

// Mixer View Component
interface MixerViewProps {
  tracks: Track[];
  mixerChannels: Record<string, MixerChannel>;
  transport: any;
  selectedTrackId: string | null;
  onUpdateChannel: (trackId: string, updates: Partial<MixerChannel>) => void;
}

const MixerView: React.FC<MixerViewProps> = ({
  tracks,
  mixerChannels,
  transport,
  selectedTrackId,
  onUpdateChannel,
}) => {
  const [showSends, setShowSends] = useState(false);

  return (
    <div className="flex gap-4 pb-4 min-w-max" style={{ minWidth: tracks.length * 140 }}>
      {/* Master Channel */}
      <MixerChannelStrip
        trackId="master"
        name="MASTER"
        color="#00d4aa"
        volume={transport.masterVolume}
        pan={0}
        muted={false}
        solo={false}
        armed={false}
        meterLevel={0}
        peakLevel={0}
        effects={[]}
        sends={[]}
        isMaster
        onVolumeChange={(v) => onUpdateChannel('master', { volume: v })}
        onPanChange={(v) => onUpdateChannel('master', { pan: v })}
        onMuteToggle={() => {}}
        onSoloToggle={() => {}}
        onArmToggle={() => {}}
      />

      {/* Track Channels */}
      {tracks.map((track) => {
        const channel = mixerChannels[track.id];
        if (!channel) return null;
        
        return (
          <MixerChannelStrip
            key={track.id}
            trackId={track.id}
            name={track.name.toUpperCase()}
            color={track.color}
            volume={channel.volume}
            pan={channel.pan}
            muted={channel.muted}
            solo={channel.solo}
            armed={channel.armed}
            meterLevel={channel.meterLevel}
            peakLevel={channel.peakLevel}
            effects={channel.effects}
            sends={channel.sends}
            isSelected={track.id === selectedTrackId}
            onVolumeChange={(v) => onUpdateChannel(track.id, { volume: v })}
            onPanChange={(v) => onUpdateChannel(track.id, { pan: v })}
            onMuteToggle={() => onUpdateChannel(track.id, { muted: !channel.muted })}
            onSoloToggle={() => onUpdateChannel(track.id, { solo: !channel.solo })}
            onArmToggle={() => onUpdateChannel(track.id, { armed: !channel.armed })}
          />
        );
      })}

      {/* Add Track Button */}
      <div className="w-[120px] flex-shrink-0 flex flex-col items-center justify-end gap-4">
        <div className="w-full h-20" />
        <button className="btn-secondary w-full flex flex-col items-center gap-2 p-4 h-20" style={{ minHeight: '200px' }}>
          <Plus className="w-8 h-8 text-daw-text-muted" />
          <span className="text-daw-text-muted text-sm">Add Track</span>
        </button>
      </div>
    </div>
  );
};

// Mixer Channel Strip Component
interface MixerChannelStripProps {
  trackId: string;
  name: string;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  armed: boolean;
  meterLevel: number;
  peakLevel: number;
  effects: any[];
  sends: any[];
  isMaster?: boolean;
  isSelected?: boolean;
  onVolumeChange: (value: number) => void;
  onPanChange: (value: number) => void;
  onMuteToggle: () => void;
  onSoloToggle: () => void;
  onArmToggle: () => void;
}

const MixerChannelStrip: React.FC<MixerChannelStripProps> = ({
  trackId,
  name,
  color,
  volume,
  pan,
  muted,
  solo,
  armed,
  meterLevel,
  peakLevel,
  effects,
  sends,
  isMaster,
  isSelected,
  onVolumeChange,
  onPanChange,
  onMuteToggle,
  onSoloToggle,
  onArmToggle,
}) => {
  const [showEffects, setShowEffects] = useState(false);
  const meterRef = useRef<HTMLDivElement>(null);

  // Animate meter
  useEffect(() => {
    const animate = () => {
      if (meterRef.current) {
        meterRef.current.style.height = `${meterLevel * 100}%`;
      }
      requestAnimationFrame(animate);
    };
    animate();
  }, [meterLevel]);

  const formatDb = (gain: number) => {
    if (gain <= 0) return '-∞';
    const db = gainToDb(gain);
    return db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1);
  };

  return (
    <div className={`w-[120px] flex-shrink-0 flex flex-col items-center gap-3 p-3 bg-daw-surface-elevated/50 rounded-xl border ${isSelected ? 'border-daw-primary/50' : 'border-daw-border/50'} ${isMaster ? 'border-daw-primary/30 bg-daw-primary/5' : ''}`} style={{ minHeight: '500px' }}>
      {/* Channel Name */}
      <div className="w-full text-center mb-2">
        <div 
          className="w-full h-1.5 rounded"
          style={{ backgroundColor: color }}
        />
        <span className="text-xs font-medium text-daw-text-muted mt-1 block truncate">{name}</span>
      </div>

      {/* Effects Rack (Collapsible) */}
      <div className="w-full mb-2">
        <button
          className="btn-ghost w-full justify-start text-xs px-2 py-1"
          onClick={() => setShowEffects(!showEffects)}
        >
          <Settings className="w-3 h-3" />
          {effects.length} FX {showEffects ? '▲' : '▼'}
        </button>
        {showEffects && (
          <div className="mt-2 space-y-1">
            {effects.map((fx, i) => (
              <div key={fx.id} className="flex items-center gap-2 px-2 py-1 bg-daw-bg rounded text-xs" style={{ borderLeft: `3px solid ${fx.color || '#00d4aa'}` }}>
                <span className="text-daw-text-muted w-4">{i + 1}</span>
                <button className={`flex-1 text-left truncate ${fx.enabled ? '' : 'opacity-50'}`} onClick={(e) => { e.stopPropagation(); /* Toggle effect */ }}>
                  {fx.name}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Meter */}
      <div className="relative w-8 h-48 flex-shrink-0 mb-4" style={{ minHeight: '192px' }}>
        <div className="absolute inset-0 bg-daw-bg rounded border border-daw-border/50">
          <div
            ref={meterRef}
            className="absolute bottom-0 left-0 right-0 rounded"
            style={{ 
              height: `${meterLevel * 100}%`,
              background: `linear-gradient(to top, ${color}, ${color}80)`,
              transition: 'height 50ms linear',
            }}
          />
          <div
            className="absolute left-0 right-0 h-0.5 bg-daw-accent"
            style={{ bottom: `${peakLevel * 100}%` }}
          />
        </div>
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 text-[10px] text-daw-text-muted font-mono">
          {formatDb(volume)}
        </div>
      </div>

      {/* Volume Fader */}
      <div className="relative w-8 h-48 flex-shrink-0 flex items-end justify-center" style={{ minHeight: '192px' }}>
        <div className="absolute inset-x-0 bottom-10 top-10 bg-daw-bg rounded-full border border-daw-border/50 flex items-end">
          <div
            className="w-full rounded-full transition-all duration-50"
            style={{ 
              height: `${volume * 100}%`,
              background: `linear-gradient(to top, ${color}, ${color}80)`,
            }}
          />
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          style={{ WebkitAppearance: 'slider-vertical' }}
        />
        <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 text-[10px] font-mono text-daw-text-muted">
          {formatDb(volume)}
        </div>
      </div>

      {/* Pan Knob */}
      <div className="relative w-16 h-16 mb-2">
        <div
          className="w-full h-full relative"
          style={{
            transform: `rotate(${pan * 45}deg)`,
            transformOrigin: 'center',
          }}
        >
          <div className="absolute inset-0 border border-daw-border/50 rounded-full" />
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-1 h-6 bg-daw-primary rounded" />
          <div className="absolute top-1/2 left-1/2 w-8 h-8 -translate-x-1/2 -translate-y-1/2 border-t-2 border-daw-primary rounded-full" />
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-1 w-full">
        <button
          className={`btn-icon p-2 ${muted ? 'bg-daw-track-red/20 text-daw-track-red' : 'text-daw-text-muted'}`}
          onClick={onMuteToggle}
          title="Mute"
        >
          <VolumeX className="w-4 h-4" />
        </button>
        <button
          className={`btn-icon p-2 ${solo ? 'bg-daw-track-yellow/20 text-daw-track-yellow' : 'text-daw-text-muted'}`}
          onClick={onSoloToggle}
          title="Solo"
        >
          <Music className="w-4 h-4" />
        </button>
        {!isMaster && (
          <button
            className={`btn-icon p-2 ${armed ? 'bg-daw-accent/20 text-daw-accent animate-pulse' : 'text-daw-text-muted'}`}
            onClick={onArmToggle}
            title="Arm"
          >
            <Circle className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Sends */}
      {sends.length > 0 && (
        <div className="w-full mt-4 pt-4 border-t border-daw-border/50">
          <div className="text-xs text-daw-text-muted mb-1">Sends</div>
          <div className="space-y-1">
            {sends.map(send => (
              <div key={send.id} className="flex items-center gap-2">
                <span className="text-xs text-daw-text-muted flex-1">{send.id}</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={send.level}
                  className="slider flex-1"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// Effects Rack Component
interface EffectsRackProps {
  track: Track | undefined;
  channel: MixerChannel | undefined;
  effectParams: Record<string, any[]>;
  effectIcons: Record<string, React.ReactNode>;
  effectColors: Record<string, string>;
  onAddEffect: (trackId: string, effect: Omit<any, 'id' | 'order'>) => string;
  onRemoveEffect: (trackId: string, effectId: string) => void;
  onUpdateEffect: (trackId: string, effectId: string, updates: Partial<any>) => void;
  onReorderEffects: (trackId: string, effectIds: string[]) => void;
}

const EffectsRack: React.FC<EffectsRackProps> = ({
  track,
  channel,
  effectParams,
  effectIcons,
  effectColors,
  onAddEffect,
  onRemoveEffect,
  onUpdateEffect,
  onReorderEffects,
}) => {
  if (!track || !channel) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-daw-text-muted">
        <Zap className="w-16 h-16 mb-4 opacity-30" />
        <p className="text-lg">Select a track to view effects</p>
        <p className="text-sm mt-1">Click on a track header to load its effects rack</p>
      </div>
    );
  }

  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const availableEffects = [
    { type: 'eq', name: 'EQ', desc: '7-band parametric EQ' },
    { type: 'compressor', name: 'Compressor', desc: 'Dynamic range compression' },
    { type: 'reverb', name: 'Reverb', desc: 'Algorithmic reverb' },
    { type: 'delay', name: 'Delay', desc: 'Stereo delay with feedback' },
    { type: 'gate', name: 'Gate', desc: 'Noise gate / expander' },
    { type: 'saturation', name: 'Saturation', desc: 'Tube/tape saturation' },
    { type: 'limiter', name: 'Limiter', desc: 'Brickwall limiter' },
  ];

  const handleAddEffect = (type: string) => {
    const params = effectParams[type]?.reduce((acc, p) => ({ ...acc, [p.name.toLowerCase().replace(/\s+/g, '')]: p.default }), {}) || {};
    onAddEffect(track.id, {
      type: type as any,
      name: availableEffects.find(e => e.type === type)?.name || type,
      enabled: true,
      params,
    });
    setShowAddMenu(false);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-2 h-8 rounded" style={{ backgroundColor: track.color }} />
          <div>
            <h3 className="font-medium">{track.name} - Effects Rack</h3>
            <p className="text-sm text-daw-text-muted">{channel.effects.length} effects loaded</p>
          </div>
        </div>
        <button
          className="btn-primary"
          onClick={() => setShowAddMenu(!showAddMenu)}
          ref={addMenuRef}
        >
          <Plus className="w-4 h-4" />
          Add Effect
        </button>
      </div>

      {/* Add Effect Menu */}
      {showAddMenu && (
        <div
          ref={addMenuRef}
          className="absolute bottom-full right-0 mb-2 min-w-[200px] bg-daw-surface-elevated border border-daw-border rounded-lg shadow-lg overflow-hidden z-30 animate-slide-up"
        >
          {availableEffects.map(fx => (
            <button
              key={fx.type}
              className="w-full px-4 py-3 text-left hover:bg-daw-border flex items-center gap-3"
              onClick={() => handleAddEffect(fx.type)}
            >
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: effectColors[fx.type] + '20' }}>
                {effectIcons[fx.type]}
              </div>
              <div>
                <div className="font-medium">{fx.name}</div>
                <div className="text-xs text-daw-text-muted">{fx.desc}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Effect Chain */}
      <div className="flex-1 overflow-auto space-y-3">
        {channel.effects.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-daw-text-muted">
            <Zap className="w-12 h-12 mb-3 opacity-30" />
            <p>No effects added yet</p>
            <p className="text-sm mt-1">Click "Add Effect" to start building your chain</p>
          </div>
        ) : (
          channel.effects.map((fx, index) => (
            <EffectSlot
              key={fx.id}
              effect={fx}
              index={index}
              color={effectColors[fx.type] || '#00d4aa'}
              icon={effectIcons[fx.type]}
              params={effectParams[fx.type] || []}
              onUpdate={(updates) => onUpdateEffect(track.id, fx.id, updates)}
              onRemove={() => onRemoveEffect(track.id, fx.id)}
              onMove={(newIndex) => {
                const newOrder = channel.effects.map(e => e.id);
                const [removed] = newOrder.splice(index, 1);
                newOrder.splice(newIndex, 0, removed);
                onReorderEffects(track.id, newOrder);
              }}
            />
          ))
        )}
      </div>
    </div>
  );
};

// Effect Slot Component
interface EffectSlotProps {
  effect: Effect;
  index: number;
  color: string;
  icon: React.ReactNode;
  params: any[];
  onUpdate: (updates: Partial<Effect>) => void;
  onRemove: () => void;
  onMove: (newIndex: number) => void;
}

const EffectSlot: React.FC<EffectSlotProps> = ({
  effect,
  index,
  color,
  icon,
  params,
  onUpdate,
  onRemove,
  onMove,
}) => {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="bg-daw-surface-elevated border rounded-xl overflow-hidden" style={{ borderColor: color + '50' }}>
      {/* Header */}
      <div className="flex items-center gap-3 p-3" style={{ borderBottom: `1px solid ${color}30` }}>
        <button
          className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: color + '20' }}>
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium truncate">{effect.name}</span>
            <span className="text-xs px-2 py-0.5 rounded bg-daw-bg text-daw-text-muted">{effect.type.toUpperCase()}</span>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={effect.enabled}
                onChange={(e) => onUpdate({ enabled: e.target.checked })}
                className="w-4 h-4 accent-daw-primary"
              />
              <span className="text-sm text-daw-text-muted">Enabled</span>
            </label>
            <span className="text-xs text-daw-text-muted text-daw-text-muted">Slot {index + 1}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button className="btn-icon p-1 text-daw-text-muted hover:text-daw-text" onClick={() => onMove(index - 1)} disabled={index === 0} title="Move Up">
            <ChevronUp className="w-4 h-4" />
          </button>
          <button className="btn-icon p-1 text-daw-text-muted hover:text-daw-text" onClick={() => onMove(index + 1)} disabled={index === 999} title="Move Down">
            <ChevronDown className="w-4 h-4" />
          </button>
          <button className="btn-icon p-1 text-daw-text-muted hover:text-daw-accent" onClick={onRemove} title="Remove">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Parameters */}
      {expanded && params.length > 0 && (
        <div className="p-3 space-y-3 bg-daw-bg/50">
          {params.map((param, i) => (
            <EffectParameter
              key={i}
              param={param}
              value={effect.params[param.name.toLowerCase().replace(/\s+/g, '')] ?? param.default}
              color={color}
              onChange={(value) => {
                const key = param.name.toLowerCase().replace(/\s+/g, '');
                onUpdate({ params: { ...effect.params, [key]: value } });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

// Effect Parameter Component
interface EffectParameterProps {
  param: { name: string; min: number; max: number; step: number; unit: string; default: number };
  value: number;
  color: string;
  onChange: (value: number) => void;
}

const EffectParameter: React.FC<EffectParameterProps> = ({ param, value, color, onChange }) => {
  const [inputValue, setInputValue] = useState(value.toString());

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (!isNaN(val)) {
      setInputValue(e.target.value);
      onChange(Math.max(param.min, Math.min(param.max, val)));
    }
  };

  const handleInputBlur = () => {
    const val = parseFloat(inputValue);
    if (isNaN(val)) {
      setInputValue(value.toFixed(param.step < 1 ? 2 : 0));
    } else {
      const clamped = Math.max(param.min, Math.min(param.max, val));
      setInputValue(clamped.toFixed(param.step < 1 ? 2 : 0));
      onChange(clamped);
    }
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setInputValue(val.toFixed(param.step < 1 ? 2 : 0));
    onChange(val);
  };

  return (
    <div className="flex items-center gap-3">
      <label className="text-sm text-daw-text-muted min-w-[100px]">{param.name}</label>
      <input
        type="range"
        min={param.min}
        max={param.max}
        step={param.step}
        value={value}
        onChange={handleSliderChange}
        className="slider flex-1"
        style={{ accentColor: color }}
      />
      <input
        type="text"
        value={inputValue}
        onChange={handleInputChange}
        onBlur={handleInputBlur}
        onKeyDown={(e) => e.key === 'Enter' && handleInputBlur()}
        className="w-20 bg-daw-bg border-daw-border border rounded px-2 py-1 text-sm text-daw-text font-mono text-right outline-none focus:ring-1 focus:ring-daw-primary"
      >
      <span className="text-xs text-daw-text-muted w-16">{param.unit}</span>
    </div>
  );
};

export default BottomDrawer;