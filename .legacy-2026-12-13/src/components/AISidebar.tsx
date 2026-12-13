import React, { useRef, useEffect, useState } from 'react';
import {
  Send, Paperclip, Mic, MicOff, 
  Sliders, Metronome, Music, Filter,
  AlignCenter, Piano, Zap, Loader2,
  X, ChevronLeft, ChevronRight,
  Copy, Check, MessageSquare,
} from 'lucide-react';
import { useDawStore } from '@/hooks/useDawStore';
import type { AIMessage, AIQuickAction } from '@/types/daw';

interface AISidebarProps {
  isOpen: boolean;
  width: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
}

export const AISidebar: React.FC<AISidebarProps> = ({
  isOpen,
  width,
  onWidthChange,
  onClose,
}) => {
  const {
    aiMessages,
    aiInput,
    aiLoading,
    addAIMessage,
    setAIInput,
    setAILoading,
    executeAIAction,
    clearAIChat,
    tracks,
    selectedTrackId,
  } = useDawStore();

  const [dragging, setDragging] = useState(false);
  const [showAttachments, setShowAttachments] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);

  const selectedTrack = tracks.find(t => t.id === selectedTrackId);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages]);

  // Handle drag to resize
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.target !== handleRef.current) return;
    setDragging(true);
    e.preventDefault();
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const newWidth = window.innerWidth - e.clientX;
      onWidthChange(Math.max(280, Math.min(500, newWidth)));
    };
    const handleMouseUp = () => setDragging(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, onWidthChange]);

  // Quick actions
  const quickActions: AIQuickAction[] = [
    { id: 'auto-mix', label: 'Auto-Mix Vocals', prompt: 'Analyze the selected vocal track and apply EQ, compression, and reverb for a professional mix', icon: 'sliders' },
    { id: 'match-bpm', label: 'Match BPM', prompt: 'Detect the tempo of the imported audio and adjust project BPM to match', icon: 'metronome' },
    { id: 'add-reverb', label: 'Add Reverb', prompt: 'Add a reverb effect to the selected track with appropriate settings for the genre', icon: 'music' },
    { id: 'remove-noise', label: 'Remove Noise', prompt: 'Apply noise reduction to clean up the selected audio track', icon: 'filter' },
    { id: 'time-align', label: 'Time Align', prompt: 'Automatically align multiple takes to the grid', icon: 'align-center' },
    { id: 'generate-midi', label: 'Generate MIDI', prompt: 'Create a MIDI chord progression based on the project key', icon: 'piano' },
  ];

  const getActionIcon = (icon: string) => {
    switch (icon) {
      case 'sliders': return <Sliders className="w-4 h-4" />;
      case 'metronome': return <Metronome className="w-4 h-4" />;
      case 'music': return <Music className="w-4 h-4" />;
      case 'filter': return <Filter className="w-4 h-4" />;
      case 'align-center': return <AlignCenter className="w-4 h-4" />;
      case 'piano': return <Piano className="w-4 h-4" />;
      default: return <Zap className="w-4 h-4" />;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiInput.trim() || aiLoading) return;
    
    const message = aiInput.trim();
    setAIInput('');
    addAIMessage({ role: 'user', content: message });
    setAILoading(true);
    
    // Simulate AI response
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1500));
    
    // Generate contextual response
    let response = "I've analyzed your request. ";
    if (message.toLowerCase().includes('vocal')) {
      response += "For vocals, I'd recommend a high-pass filter at 80Hz, gentle compression (3:1), and a subtle plate reverb.";
    } else if (message.toLowerCase().includes('mix')) {
      response += "For mixing, start with gain staging, then EQ each track to carve space, add compression for consistency, and use reverb/delay for depth.";
    } else if (message.toLowerCase().includes('master')) {
      response += "For mastering, apply gentle bus compression, subtle EQ adjustments, and a limiter at -1dB ceiling.";
    } else if (message.toLowerCase().includes('bpm') || message.toLowerCase().includes('tempo')) {
      response += "I can detect tempo from audio. Please upload a file or select a track to analyze.";
    } else {
      response += "How can I help you further with your production?";
    }
    
    if (selectedTrack) {
      response += ` Currently selected track: "${selectedTrack.name}" (${selectedTrack.type}).`;
    }
    
    addAIMessage({ role: 'assistant', content: response });
    setAILoading(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    Array.from(files).forEach(file => {
      addAIMessage({ 
        role: 'user', 
        content: `Uploaded file: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`,
        attachments: [{
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          type: file.type.startsWith('audio/') ? 'audio' : 'midi',
          url: URL.createObjectURL(file),
          size: file.size,
        }]
      });
    });
    e.target.value = '';
  };

  return (
    <div
      className={`fixed top-16 right-0 bottom-0 z-30 bg-daw-surface border-l border-daw-border flex flex-col transition-all duration-300 ${
        isOpen ? 'translate-x-0' : 'translate-x-full'
      }`}
      style={{ width }}
    >
      {/* Drag Handle */}
      <div
        ref={handleRef}
        className="w-1 h-full cursor-col-resize bg-daw-border/50 hover:bg-daw-border transition-colors"
        onMouseDown={handleMouseDown}
        role="slider"
        aria-label="Resize sidebar"
        tabIndex={0}
      />

      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-daw-border">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#00d4aa20' }}>
            <Zap className="w-5 h-5 text-daw-primary" />
          </div>
          <div>
            <h2 className="font-semibold">AI Assistant</h2>
            <p className="text-xs text-daw-text-muted">{aiMessages.length} messages</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="btn-icon p-1.5 text-daw-text-muted hover:text-daw-text"
            onClick={() => setShowAttachments(!showAttachments)}
            title="Attachments"
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <button
            className="btn-icon p-1.5 text-daw-text-muted hover:text-daw-text"
            onClick={clearAIChat}
            title="Clear Chat"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            className="btn-icon p-1.5 text-daw-text-muted hover:text-daw-text"
            onClick={onClose}
            title="Close"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Context Indicator */}
      {selectedTrack && (
        <div className="px-4 py-2 bg-daw-bg border-b border-daw-border/50">
          <div className="flex items-center gap-2 text-sm">
            <Music className="w-3 h-3 text-daw-primary" />
            <span className="text-daw-text-muted">Context:</span>
            <span className="font-medium px-2 py-0.5 rounded bg-daw-surface-elevated" style={{ borderLeft: `3px solid ${selectedTrack.color}` }}>
              {selectedTrack.name}
            </span>
            <span className="text-daw-text-muted">({selectedTrack.type})</span>
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-auto p-4 space-y-4" role="log" aria-live="polite">
        {aiMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-daw-text-muted">
            <MessageSquare className="w-16 h-16 mb-4 opacity-30" />
            <p className="text-lg mb-1">Start a conversation</p>
            <p className="text-sm">Ask me anything about mixing, mastering, or production</p>
            <div className="mt-4 flex flex-wrap gap-2 justify-center">
              {quickActions.slice(0, 3).map(action => (
                <button
                  key={action.id}
                  className="quick-action-chip"
                  onClick={() => executeAIAction(action.id)}
                  disabled={aiLoading}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {aiMessages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`${message.role === 'user' ? 'chat-message-user' : 'chat-message-assistant'} max-w-[85%]`}>
                  {message.attachments && message.attachments.length > 0 && (
                    <div className="mb-2 space-y-1">
                      {message.attachments.map(att => (
                        <div key={att.id} className="flex items-center gap-2 px-3 py-2 bg-daw-bg rounded-lg border border-daw-border/50">
                          <Paperclip className="w-4 h-4 text-daw-primary" />
                          <span className="text-sm truncate flex-1">{att.name}</span>
                          <span className="text-xs text-daw-text-muted">{(att.size / 1024).toFixed(1)} KB</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{message.content}</p>
                  <div className="flex items-center gap-2 mt-2 pt-2 border-t border-daw-border/50">
                    <span className="text-xs text-daw-text-muted">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </span>
                    {message.role === 'assistant' && (
                      <button
                        className="btn-icon p-1 text-daw-text-muted hover:text-daw-text"
                        onClick={() => navigator.clipboard.writeText(message.content)}
                        title="Copy"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            
            {aiLoading && (
              <div className="flex justify-start">
                <div className="chat-message-assistant flex items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-daw-primary" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
            
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Quick Actions */}
      <div className="px-4 py-3 border-t border-daw-border bg-daw-bg/50">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-daw-text-muted uppercase tracking-wide">Quick Actions</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {quickActions.map(action => (
            <button
              key={action.id}
              className="quick-action-chip"
              onClick={() => executeAIAction(action.id)}
              disabled={aiLoading}
            >
              {getActionIcon(action.icon)}
              {action.label}
            </button>
          ))}
        </div>
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-daw-border bg-daw-bg/50">
        <div className="flex items-end gap-2 mb-2">
          <label className="btn-icon p-2 text-daw-text-muted hover:text-daw-primary">
            <Paperclip className="w-5 h-5" />
            <input
              type="file"
              accept="audio/*,.mid,.midi"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          
          <label className="btn-icon p-2 text-daw-text-muted hover:text-daw-primary">
            <Mic className="w-5 h-5" />
            <input type="file" accept="audio/*" capture="microphone" className="hidden" />
          </label>
          
          <textarea
            ref={inputRef}
            value={aiInput}
            onChange={(e) => setAIInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask me anything about your production..."
            className="flex-1 bg-daw-surface-elevated border-daw-border border rounded-xl px-4 py-3 text-daw-text placeholder-daw-text-muted resize-none focus:ring-2 focus:ring-daw-primary focus:border-transparent outline-none"
            rows={1}
            style={{ minHeight: '48px', maxHeight: '120px' }}
            disabled={aiLoading}
          />
          
          <button
            type="submit"
            className="btn-primary p-2"
            disabled={!aiInput.trim() || aiLoading}
            aria-label="Send message"
          >
            {aiLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          </button>
        </div>
        <p className="text-xs text-daw-text-muted text-center">
          Press Enter to send • Shift+Enter for new line
        </p>
      </form>
    </div>
  );
};

export default AISidebar;