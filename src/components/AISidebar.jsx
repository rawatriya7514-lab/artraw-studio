import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileAudio,
  Gauge,
  PanelRightClose,
  Paperclip,
  RotateCcw,
  Sparkles,
  Timer,
  Wand2,
  Waves,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { beatsPerBar, formatBarBeat, formatFileSize, formatSeconds, withAlpha } from '../lib/format';
import { decodeAudioFile } from '../lib/peaks';
import { runProducerCommand, undoLastProducerEdit } from '../agent/producerClient';

let messageId = 0;
const nextMessageId = () => `msg-${Date.now().toString(36)}-${(messageId += 1).toString(36)}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const initialMessages = [
  {
    id: nextMessageId(),
    role: 'assistant',
    text: "Hey — I'm your AI co-producer. I can read this session, balance a vocal, tune the FX chain, or import a raw stem right onto the timeline.\n\nTry a quick action below, attach a vocal / instrumental, or just type instructions like “mix my vocals cleanly over this beat with a slight hall reverb and export”.",
    tags: ['Session aware', 'On-device stem import'],
  },
];

function InlineText({ text }) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-current">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function MessageText({ text }) {
  return (
    <div className="space-y-[5px]">
      {text.split('\n').map((line, index) =>
        line === '' ? (
          <div key={index} className="h-1" />
        ) : (
          <p key={index} className="text-[11px] leading-[1.55]">
            <InlineText text={line} />
          </p>
        ),
      )}
    </div>
  );
}

function AttachmentChip({ attachment, light = false }) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-[8px] font-medium ${
        light ? 'bg-ink-950/15 text-ink-950/80' : 'bg-white/[0.055] text-white/50'
      }`}
    >
      <FileAudio size={10} className="shrink-0" />
      <span className="truncate">{attachment.name}</span>
      <span className={light ? 'text-ink-950/45' : 'text-white/25'}>{formatFileSize(attachment.size)}</span>
    </span>
  );
}

function AssistantAvatar({ small = false }) {
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-accent-400 to-accent-600 text-ink-950 shadow-glow-sm ${
        small ? 'h-6 w-6' : 'h-7 w-7'
      }`}
    >
      <Sparkles size={small ? 11 : 13} strokeWidth={2.2} />
    </span>
  );
}

function Message({ message, onUndo }) {
  const isUser = message.role === 'user';
  return (
    <div className={`flex gap-2 ${isUser ? 'justify-end' : 'items-start'}`}>
      {!isUser && <AssistantAvatar small />}
      <div className={`min-w-0 ${isUser ? 'max-w-[86%] items-end' : 'max-w-[calc(100%-36px)]'}`}>
        {!isUser && (
          <div className="mb-1 flex items-center gap-1.5 px-0.5">
            <span className="text-[7px] font-semibold uppercase tracking-[0.14em] text-white/28">Artraw AI</span>
            <span className="h-[2px] w-[2px] rounded-full bg-white/20" />
            <span className="text-[7px] text-white/22">just now</span>
          </div>
        )}
        <div
          className={`animate-fade-up rounded-xl ${
            isUser
              ? 'rounded-tr-[4px] bg-gradient-to-br from-accent-400 to-accent-600 px-3 py-2 text-ink-950 shadow-[0_8px_24px_-14px_rgba(255,107,74,0.8)]'
              : 'rounded-tl-[4px] border border-white/[0.065] bg-white/[0.035] px-3 py-2 text-white/68'
          }`}
        >
          <MessageText text={message.text} />
          {message.attachments?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {message.attachments.map((attachment) => (
                <AttachmentChip key={attachment.name} attachment={attachment} light={isUser} />
              ))}
            </div>
          )}
        </div>
        {message.tags?.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1 px-0.5">
            {message.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-[4px] border border-mint/15 bg-mint/[0.055] px-1 py-[2px] text-[6.5px] font-medium uppercase tracking-[0.08em] text-mint/70"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        {!isUser && message.undoable && onUndo && (
          <button
            type="button"
            onClick={() => onUndo(message)}
            className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[9px] font-medium text-white/60 transition-colors hover:border-accent/40 hover:text-accent-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <RotateCcw size={11} />
            Undo producer edit
          </button>
        )}
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex items-start gap-2">
      <AssistantAvatar small />
      <div className="rounded-xl rounded-tl-[4px] border border-white/[0.065] bg-white/[0.035] px-3 py-2.5">
        <div className="flex items-center gap-1" aria-label="AI is thinking">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="h-[4px] w-[4px] rounded-full bg-white/50 animate-typing-dot"
              style={{ animationDelay: `${index * 0.16}s` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const QUICK_ACTIONS = [
  { id: 'mix', label: 'Auto-Mix Vocals', icon: Wand2, prompt: 'Auto-mix the vocals for me.' },
  { id: 'bpm', label: 'Match BPM', icon: Gauge, prompt: 'Match the session to my reference tempo.' },
  { id: 'reverb', label: 'Add Reverb', icon: Waves, prompt: 'Add reverb to the selected track.' },
  { id: 'delay', label: 'Add Delay', icon: Timer, prompt: 'Add a tempo delay to the selected track.' },
];

export function AISidebar() {
  const open = useDawStore((state) => state.aiOpen);
  const closeAi = useDawStore((state) => state.closeAi);
  const selectedTrack = useDawStore((state) => state.tracks.find((track) => track.id === state.selectedTrackId));
  const [messages, setMessages] = useState(initialMessages);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const busyRef = useRef(false);
  const dragDepth = useRef(0);
  const fileInputRef = useRef(null);
  const scrollAnchor = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const anchor = scrollAnchor.current;
    if (anchor && anchor.scrollIntoView) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, typing]);

  const pushMessage = (message) => {
    setMessages((current) => [...current, { id: nextMessageId(), ...message }]);
  };

  const beginTask = (task) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setTyping(true);
    Promise.resolve()
      .then(task)
      .catch(() => {
        pushMessage({
          role: 'assistant',
          text: "I hit a snag processing that. Try again, or pick a different quick action.",
        });
      })
      .finally(() => {
        busyRef.current = false;
        setTyping(false);
      });
  };

  const importFiles = (fileList) => {
    if (busyRef.current) return;
    const files = Array.from(fileList || []).filter((file) => file && file.size > 0);
    if (!files.length) return;

    pushMessage({
      role: 'user',
      text: files.length === 1 ? 'Import this stem into the session.' : `Import these ${files.length} stems.`,
      attachments: files.map((file) => ({ name: file.name, size: file.size })),
    });

    beginTask(async () => {
      const multiple = files.length > 1;
      const results = [];

      for (const file of files) {
        if (file.size > 40 * 1024 * 1024) {
          results.push({ file, error: 'File is over 40 MB' });
          continue;
        }

        if (multiple) {
          const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 22) || 'Imported stem';
          useDawStore.getState().addTrack('audio', baseName);
        }

        const decoded = await decodeAudioFile(file);
        const imported = useDawStore.getState().importAudioClip({
          name: file.name,
          peaks: decoded?.peaks || null,
          durationSeconds: decoded?.duration,
          sampleRate: decoded?.sampleRate,
          buffer: decoded?.buffer || null,
          sourceBpm: useDawStore.getState().transport.bpm,
        });
        results.push({ file, decoded, imported });
      }

      await wait(420);
      const barLength = beatsPerBar(useDawStore.getState().transport.timeSignature);
      const lines = results.map((result) => {
        if (result.error) return `**${result.file.name}** — ${result.error}, so I skipped it.`;
        const meta = result.decoded
          ? `${formatSeconds(result.decoded.duration)} · ${Math.round(result.decoded.sampleRate / 1000)} kHz`
          : 'preview waveform';
        return `**${result.file.name}** → ${meta}, placed on **${result.imported.trackName}** at bar ${formatBarBeat(
          result.imported.start,
          barLength,
        )}.`;
      });

      pushMessage({
        role: 'assistant',
        text: `Stems imported.\n\n${lines.join('\n')}\n\n${
          multiple ? 'Each stem landed on its own track, aligned to the playhead. ' : ''
        }The waveform is rendered from the decoded audio. Want me to auto-mix it, match tempo, or add space?`,
        tags: [results.some((result) => result.decoded) ? 'Waveform decoded' : 'Preview waveform', 'Arrangement ready'],
      });
    });
  };

  const tryBackendProducer = async (prompt, timeoutMs = 15000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await runProducerCommand(prompt, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const producerMessage = (data) => {
    const lines = data.summaryLines?.length ? data.summaryLines : [data.reply || data.summary || 'Done.'];
    const warningText = data.warnings?.length ? `\n\n${data.warnings.join('\n')}` : '';
    return {
      text: `${lines.join('\n')}${warningText}${data.rendered ? '\n\nMix bounced — check your downloads.' : ''}`,
      tags: [
        ...new Set([...(data.toolCalls || []).map((tool) => tool.tool), data.degraded ? 'Rules engine' : 'AI producer']),
      ].slice(0, 4),
      undoable: Boolean(data.undo?.available),
    };
  };

  const handleUndoMessage = (message) => {
    if (busyRef.current) return;
    beginTask(async () => {
      const ok = await undoLastProducerEdit();
      setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, undoable: false } : item)));
      pushMessage({
        role: 'assistant',
        text: ok ? 'Undone — your previous mix is restored.' : 'Nothing to undo right now.',
        tags: [ok ? 'Undone' : 'No undo point'],
      });
    });
  };

  const handleQuickAction = (action) => {
    if (busyRef.current) return;
    pushMessage({ role: 'user', text: action.prompt });
    beginTask(async () => {
      try {
        const data = await tryBackendProducer(action.prompt, 10000);
        pushMessage({ role: 'assistant', ...producerMessage(data) });
        return;
      } catch {
        // Backend unreachable (e.g. preview without the API): local actions below.
      }
      await wait(560);
      const state = useDawStore.getState();
      let reply;

      if (action.id === 'mix') {
        const trackName = state.autoMixVocals();
        reply = trackName
          ? {
              text: `Done — **${trackName}** is sitting forward in the mix now.\n\nI trimmed the low-mids, added 3.5:1 compression, opened a small plate reverb, and made room in the rhythm section.`,
              tags: ['EQ shaped', 'Compressor on', 'Reverb 16%'],
            }
          : {
              text: 'There are no tracks to mix yet. Add a vocal track, then run this again.',
              tags: ['No tracks'],
            };
      } else if (action.id === 'bpm') {
        const bpm = state.matchBpm(124);
        reply = {
          text: `Tempo matched — the session is now at **${bpm} BPM**.\n\nGrid, timecode and clip positions are aligned to the new reference.`,
          tags: [`${bpm} BPM`, 'Grid updated'],
        };
      } else if (action.id === 'reverb') {
        const trackName = state.enableEffectOnSelected('reverb', { mix: 24, decay: 2.8 });
        reply = trackName
          ? {
              text: `Added a plate reverb to **${trackName}** — 24% wet with a 2.8 s tail.\n\nOpen the FX rack below to fine-tune the decay.`,
              tags: ['Reverb 24%', 'Plate'],
            }
          : {
              text: 'Select a track first, then I can open up its FX chain.',
              tags: ['No track selected'],
            };
      } else {
        const trackName = state.enableEffectOnSelected('delay', { time: 340, feedback: 30 });
        reply = trackName
          ? {
              text: `A tempo delay is now on **${trackName}** — 340 ms with 30% feedback.\n\nIt sits behind the dry signal and stays out of the vocal’s way.`,
              tags: ['Delay on', '340 ms'],
            }
          : {
              text: 'Select a track first, then I can add a delay to it.',
              tags: ['No track selected'],
            };
      }

      pushMessage({ role: 'assistant', ...reply });
    });
  };

  const respondToPrompt = (text) => {
    const state = useDawStore.getState();
    const lower = text.toLowerCase();
    const track = state.tracks.find((item) => item.id === state.selectedTrackId) || state.tracks[0];

    if (/(bpm|tempo)/.test(lower)) {
      const bpm = state.matchBpm(124);
      return {
        text: `Matched the session to **${bpm} BPM**. The grid and timecode are updated.`,
        tags: ['Tempo locked'],
      };
    }

    if (/(reverb|space|ambien|plate)/.test(lower)) {
      const trackName = state.enableEffectOnSelected('reverb', { mix: 22, decay: 3 });
      return trackName
        ? {
            text: `Added a **plate reverb** to **${trackName}** at 22% wet. The FX rack is open below if you want to push the decay further.`,
            tags: ['Reverb 22%'],
          }
        : {
            text: 'Choose a track first and I’ll add some space to it.',
            tags: ['No track selected'],
          };
    }

    if (/(delay|echo)/.test(lower)) {
      const trackName = state.enableEffectOnSelected('delay', { time: 320, feedback: 28 });
      return trackName
        ? {
            text: `A **320 ms delay** is now on **${trackName}**, with the repeats tucked under the dry signal.`,
            tags: ['Delay 320 ms'],
          }
        : {
            text: 'Select a track first, then I can add an echo.',
            tags: ['No track selected'],
          };
    }

    if (/(auto[-\s]?mix|balance|pocket|sit better)/.test(lower) || (/vocal|vox/.test(lower) && /mix/.test(lower))) {
      const trackName = state.autoMixVocals();
      return trackName
        ? {
            text: `I rebalanced **${trackName}** and the surrounding rhythm tracks. Compression is catching the peaks and the reverb is sitting at 16% wet.`,
            tags: ['Auto-mix applied'],
          }
        : {
            text: 'Add a vocal or instrument track first, then ask me to mix it.',
            tags: ['No tracks'],
          };
    }

    if (/(louder|volume|level)/.test(lower)) {
      if (!track) {
        return { text: 'Select a track and tell me to lift it — I’ll ride the fader for you.', tags: ['No track selected'] };
      }
      const next = Math.min(100, track.volume + 8);
      state.setVolume(track.id, next);
      return {
        text: `Lifted **${track.name}** by 8 dB on the fader. It’s now reading ${next}%.`,
        tags: ['Fader moved'],
      };
    }

    if (/(add|create).*(track)/.test(lower)) {
      state.addTrack('audio');
      return {
        text: 'Added a new **audio track** and selected it. Arm it with R when you’re ready to record.',
        tags: ['Track added'],
      };
    }

    if (track) {
      return {
        text: `I’m set up on **${track.name}** right now.\n\nI can auto-mix the vocal, match the session tempo, add reverb or delay, or import a raw stem. Which direction do you want to take it?`,
        tags: ['Session ready'],
      };
    }

    return {
      text: 'I can shape your mix, tune the effects chain, or import a raw stem onto the timeline. Add a track to get started.',
      tags: ['Ready'],
    };
  };

  const handleSend = () => {
    const text = input.trim();
    if (!text || busyRef.current) return;
    setInput('');
    pushMessage({ role: 'user', text });
    beginTask(async () => {
      try {
        const data = await tryBackendProducer(text, 15000);
        pushMessage({ role: 'assistant', ...producerMessage(data) });
        return;
      } catch {
        // Backend unreachable: fall back to the local session-aware responder.
      }
      await wait(520);
      pushMessage({ role: 'assistant', ...respondToPrompt(text) });
    });
  };

  const resetChat = () => {
    if (busyRef.current) return;
    setMessages(initialMessages);
    setInput('');
  };

  const actionsDisabled = typing;

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Close AI co-producer"
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm xl:hidden"
          onClick={closeAi}
        />
      )}

      <aside
        aria-label="AI co-producer"
        className={`fixed inset-y-0 right-0 z-50 flex h-full w-[88vw] max-w-[360px] shrink-0 flex-col border-l border-white/[0.08] bg-[#0c0f15] shadow-2xl transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        } xl:static xl:z-0 xl:h-full xl:w-[344px] xl:max-w-[344px] xl:translate-x-0 xl:shadow-none ${
          open ? 'xl:flex' : 'xl:hidden'
        }`}
        onDragEnter={(event) => {
          event.preventDefault();
          dragDepth.current += 1;
          setDragActive(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current -= 1;
          if (dragDepth.current <= 0) {
            dragDepth.current = 0;
            setDragActive(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragActive(false);
          importFiles(event.dataTransfer.files);
        }}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent" />

        <div className="relative flex h-[58px] shrink-0 items-center gap-2.5 border-b border-white/[0.06] px-3.5">
          <div className="relative">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent-400 to-accent-600 text-ink-950 shadow-glow-sm">
              <Sparkles size={17} strokeWidth={2.3} />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-[#0c0f15] bg-mint" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[13px] font-semibold leading-none text-white">Co-Producer</h2>
              <span className="rounded-[3px] border border-accent/25 bg-accent/10 px-1 py-px text-[6px] font-bold tracking-[0.14em] text-accent-300">
                AI
              </span>
            </div>
            <p className="mt-1 flex items-center gap-1 text-[8px] text-white/30">
              <span className="h-1 w-1 rounded-full bg-mint" />
              Session aware · online
            </p>
          </div>
          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              onClick={resetChat}
              disabled={typing}
              title="New chat"
              aria-label="Start a new AI chat"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white/80 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              onClick={closeAi}
              title="Close AI panel"
              aria-label="Close AI panel"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <PanelRightClose size={15} />
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.04] bg-white/[0.018] px-3.5 py-2">
          <span className="text-[6.5px] font-bold uppercase tracking-[0.14em] text-white/25">Target</span>
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: selectedTrack ? selectedTrack.color : '#4b5563' }}
          />
          <span className="max-w-[140px] truncate text-[8.5px] font-medium text-white/50">
            {selectedTrack ? selectedTrack.name : 'No track selected'}
          </span>
          <span className="ml-auto font-mono text-[6.5px] uppercase tracking-[0.1em] text-white/20">Mix context</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <div className="space-y-3" role="log" aria-live="polite" aria-label="AI conversation">
            {messages.map((message) => (
              <Message key={message.id} message={message} onUndo={handleUndoMessage} />
            ))}
            {typing && <TypingIndicator />}
            <div ref={scrollAnchor} />
          </div>
        </div>

        <div className="shrink-0 border-t border-white/[0.05] px-3 pt-2.5">
          <div className="mb-1.5 flex items-center gap-1.5">
            <Wand2 size={9} className="text-accent-300/80" />
            <span className="text-[6.5px] font-bold uppercase tracking-[0.15em] text-white/25">Quick actions</span>
            <span className="ml-auto truncate text-[6.5px] text-white/20">
              {selectedTrack ? `Applies to ${selectedTrack.name}` : 'Select a track'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => handleQuickAction(action)}
                  disabled={actionsDisabled}
                  className="group flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2 py-1.5 text-left transition-colors hover:border-accent/25 hover:bg-accent/[0.07] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Icon
                    size={11}
                    className="shrink-0 text-white/35 transition-colors group-hover:text-accent-300"
                  />
                  <span className="truncate text-[8.5px] font-medium text-white/50 transition-colors group-hover:text-white/85">
                    {action.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="safe-bottom shrink-0 border-t border-white/[0.05] bg-[#0b0e14]/80 px-3 pb-3 pt-2.5">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.032] p-1 transition-colors focus-within:border-accent/35">
            <div className="flex items-end gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.aiff,.aif,.m4a,.flac,.ogg,.mid,.midi"
                multiple
                className="hidden"
                onChange={(event) => {
                  importFiles(event.target.files);
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={typing}
                title="Attach raw vocals or an instrumental"
                aria-label="Attach raw vocals or an instrumental"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/35 transition-colors hover:bg-white/[0.07] hover:text-white/80 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <Paperclip size={14} />
              </button>
              <input
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Ask AI to shape this mix…"
                aria-label="Message the AI co-producer"
                className="min-w-0 flex-1 bg-transparent px-0.5 py-2 text-[12px] text-white/85 outline-none placeholder:text-white/25"
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={!input.trim() || typing}
                aria-label="Send message"
                title="Send message"
                className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-accent text-ink-950 transition-all hover:bg-accent-400 disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900"
              >
                <ArrowUp size={14} strokeWidth={2.6} />
              </button>
            </div>
            <div className="flex items-center justify-between px-1.5 pb-0.5 pt-1">
              <span className="text-[6.5px] text-white/22">Enter to send · drop stems to import</span>
              <span className="text-[6.5px] font-semibold tracking-[0.1em] text-white/18">AI ASSIST</span>
            </div>
          </div>
        </div>

        {dragActive && (
          <div className="pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-accent/50 bg-ink-950/85 backdrop-blur-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/15 text-accent-300">
              <FileAudio size={20} />
            </div>
            <p className="mt-2.5 text-[12px] font-semibold text-white/85">Drop stems to import</p>
            <p className="mt-1 text-[9px] text-white/35">WAV · MP3 · AIFF · FLAC</p>
          </div>
        )}
      </aside>
    </>
  );
}
