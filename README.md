# Cadence — AI Music Studio

A responsive, dark-mode digital audio workstation inspired by BandLab, with a real Web Audio + Tone.js playback engine. Built with React 18, Tailwind CSS, Zustand and Lucide icons — no paid UI libraries.

![Cadence desktop](docs/desktop.png)

| Mixer + FX rack | Mobile | AI co-producer |
| --- | --- | --- |
| ![FX rack](docs/fx-rack.png) | ![Mobile layout](docs/mobile.png) | ![Mobile AI panel](docs/mobile-ai.png) |

## Run it

```bash
cd ~/daw-frontend
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # production bundle in dist/
npm run preview    # serve the production build on :4173
npm run qa         # Puppeteer smoke test (preview must be running)
```

> The npm scripts invoke Vite through `node` directly. That keeps the project working in Termux, where the `vite` shebang (`/usr/bin/env node`) is not resolvable. On a normal desktop install, `npx vite` works too.

## What's inside

### Transport
- Play / pause, stop, return-to-start, record arm.
- Loop toggle with a visible loop region on the ruler.
- BPM stepper and direct BPM entry, time-signature selector, master volume.
- Bars : Beats : Ticks timecode (960 PPQ) that updates live during playback.

### Arrangement
- Audio and MIDI tracks with colour coding, rename, mute, solo, record arm, volume and pan.
- Canvas-rendered waveforms from deterministic peaks, plus MIDI note blocks.
- Clips support pointer dragging (including across tracks), left/right trim handles, splitting at the playhead, duplication and deletion.
- Grid snapping (bar, 1/2, beat, 1/16, off), timeline zoom, click/drag playhead scrubbing.
- Double-click an empty lane to create a clip.

### Mixer + FX rack
- Collapsible bottom drawer with a channel strip per track and a master strip.
- Faders, pan knobs, live meters fed by the audio graph, mute/solo/arm and output routing labels.
- FX rack for the selected track: 3-band EQ, reverb, delay and compressor with live visualisations, bypass switches, presets and reset.

### Audio engine
![Engine panel](docs/engine.png)

Playback is real audio, not a simulated clock. `src/audio/engine.js` runs a lookahead scheduler against `AudioContext.currentTime`, so clips stay in sync with the master transport through play, pause, seek, loop and tempo changes.

**Signal flow (per track):**

```
clip source → 3-band EQ → compressor → reverb (convolver) → stereo delay → pan → fader → master gain → limiter → output
```

- **Playback** — `AudioBufferSourceNode` with 8 ms fade-in/out to avoid clicks. Clips remain in project beats; `sourceBpm` metadata converts beats to buffer seconds.
- **Tempo** — when pitch-lock is on and the project tempo differs from a clip's source tempo, `Tone.GrainPlayer` time-stretches it with pitch preserved. With pitch-lock off, the buffer plays at `playbackRate`.
- **Loop + seek** — the scheduler re-anchors live sources at the new position; looping wraps inside the region without restarting the graph.
- **Recording** — `navigator.mediaDevices.getUserMedia` → `AudioWorklet` capture → one-channel `AudioBuffer`. Optional input monitoring, live input meter, measured round-trip latency, and automatic latency compensation when the take lands on a new track. The take is immediately an editable clip and downloadable as a 24-bit WAV.
- **Bounce** — `OfflineAudioContext` rebuilds the same chains, renders the arrangement in stereo (default 48 kHz), reports progress, and returns a 16/24-bit WAV blob with duration, peak and clip count. Reverb, delay, EQ, compressor, mutes, solos and master gain all match live playback.
- **Auto-mix** — `applyAutoMix()` applies a vocal-style preset (high-pass + presence EQ, gentle compression, short plate reverb) to the selected or best-matching vocal track.

### Engine panel
Open the third drawer tab (**E**). It shows engine state, sample rate, latency, loaded audio clips and chain count; pitch-lock and input-monitoring switches; record/stop with elapsed time and input meter; the last take with a WAV download; and a 16/24-bit bounce button with progress.

![Capturing a vocal take](docs/recording.png)

### Programmatic API
`window.cadence` is exposed for the UI, automated tests and AI agents:

| Call | Description |
| --- | --- |
| `loadTrack(trackId, source, options)` | Decode a `File`, `ArrayBuffer`, URL or `AudioBuffer` and place it as a clip. Omit `trackId` to create a track. |
| `setTrackEffect(trackId, effectKey, params)` | Update one FX module (`eq`, `compressor`, `reverb`, `delay`) on a track. |
| `applyAutoMix(trackId?)` | Apply the auto-mix preset and return the track id. |
| `exportMix({ bitDepth, sampleRate, pitchLock, download, filename })` | Render the mix offline and return `{ buffer, wav, blob, duration, peak, clipsRendered }`. |
| `play(beat?)`, `pause()`, `stop()`, `seek(beat)` | Transport control. |
| `startRecording()` / `stopRecording()` | Microphone take, same path as the Record button. |
| `getLevels()`, `snapshot()` | Live per-track/master meters and engine diagnostics. |

```js
// Example: load a stem, add reverb, bounce it.
const { trackId } = await window.cadence.loadTrack(null, file, { name: 'Vox' });
window.cadence.setTrackEffect(trackId, 'reverb', { on: true, mix: 22 });
const mix = await window.cadence.exportMix({ bitDepth: 24, download: true });
console.log(mix.duration, mix.peak);
```

### AI co-producer
- Docked sidebar on desktop, overlay drawer on smaller screens.
- Chat with context-aware, simulated replies that mutate real session state.
- Quick actions: Auto-Mix Vocals, Match BPM, Add Reverb, Add Delay.
- Drag-and-drop or pick raw vocals / instrumentals. Audio is decoded locally with the Web Audio API, converted into real waveform peaks and imported onto the timeline (a new track is created when the target already has clips).

### Responsive details
- Single-row transport on desktop, two-row transport on tablet, compact layout with an inline timecode on phones.
- Sticky track headers and ruler while the arrangement scrolls.
- Touch-friendly pointer controls throughout; safe-area padding for the AI composer.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `Enter` | Stop and return to start |
| `L` | Toggle loop |
| `R` | Toggle record |
| `E` | Open the Engine panel |
| `S` | Split selected clip (or the clip under the playhead) at the playhead |
| `Delete` / `Backspace` | Delete the selected clip |
| `Ctrl/Cmd + D` | Duplicate the selected clip |
| `Home` | Jump to bar 1 |
| `←` / `→` | Move the playhead one beat (hold `Shift` for one bar) |
| `Esc` | Close the AI panel / deselect the clip |

Drag a fader, pan knob or volume slider with the pointer, or focus it and use the arrow keys.

## Structure

```
src/
  components/
    TopBar.jsx          transport, tempo, time signature, timecode, master volume
    TrackHeader.jsx     per-track controls
    Timeline.jsx        ruler, lanes, playhead, clip gestures, toolbar
    Clip.jsx            clip chrome + trim handles
    WaveformCanvas.jsx  canvas waveform / MIDI renderer
    BottomDrawer.jsx    collapsible mixer / FX container
    Mixer.jsx           channel strips + master
    EffectsRack.jsx     EQ, reverb, delay, compressor
    EnginePanel.jsx     engine health, mic capture, bounce
    AISidebar.jsx       chat, quick actions, stem import
    ui/Controls.jsx     IconButton, Range, Knob, Fader, Meter
  audio/
    engine.js           transport clock, scheduler, live chain, offline bounce
    fx.js               per-track FX chain, impulse response, auto-mix preset
    stretch.js          offline granular pitch-preserving time-stretch
    recorder.js         getUserMedia capture, monitoring, latency
    captureWorklet.js   batched AudioWorklet input capture
    session.js          record → new track → WAV glue
    bridge.js           Zustand ↔ engine sync + window.cadence API
    wav.js              16/24-bit WAV encoder, peaks, downloads
  lib/
    constants.js        layout, colours, snap + signature options
    format.js           timecode, snapping, dB, pan, colour helpers
    peaks.js            deterministic demo peaks + Web Audio decoding
  store/useDawStore.js  Zustand session store and actions
  App.jsx               layout, engine clock, global shortcuts
scripts/qa.mjs          headless Chromium smoke test, audio + recording + screenshots
```

The previous unfinished attempt was preserved in `.legacy-2026-12-13/` for reference.

## Notes

- Demo clips ship with synthetic peaks only — they exercise the timeline, not the speakers. Import an audio file or record a take to hear playback and enable bounce.
- AI responses and "auto-mix" moves are simulated locally and update the Zustand store; no network calls or API keys are involved.
- Uploaded audio and microphone takes are decoded and stored in memory only, never uploaded.
- Audio requires a user gesture on most browsers; the first transport action resumes the `AudioContext`.
- Demo session: 5 tracks / 11 clips at 118 BPM in 4/4, loop 1.1 → 5.1.
