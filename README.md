# Artraw Studio — AI Music Studio

A responsive, dark-mode digital audio workstation inspired by BandLab, with a real Web Audio + Tone.js playback engine. Built with React 18, Tailwind CSS, Zustand and Lucide icons — no paid UI libraries.

![Artraw Studio desktop](docs/desktop.png)

| Mixer + FX rack | Mobile | AI co-producer |
| --- | --- | --- |
| ![FX rack](docs/fx-rack.png) | ![Mobile layout](docs/mobile.png) | ![Mobile AI panel](docs/mobile-ai.png) |

## Run it

```bash
npm install
npm run dev        # frontend  → http://localhost:5173
npm run server     # backend   → http://localhost:8787
```

```bash
npm run build      # production bundle in dist/
npm run preview    # serve the production build on :4173
npm run qa         # Puppeteer smoke test (preview must be running)
npm run test:server # backend API tests (WAV/MP3/OGG, CRUD, agent)
npm run test:db     # SQLite/Prisma tests (users, snapshots, undo)
npm run test:producer # AI Music Producer Agent tests (tools, sync, sidechain, undo)
npm run test:mcp      # MCP server tests (discovery + execution, all transports)
npm run test:cap      # Capacitor/APK config + server-switcher tests
STORAGE_DRIVER=sqlite npm run server  # optional: relational project store
npm run db:migrate  # apply SQLite migrations (idempotent)
```

The Vite dev server proxies `/api` and `/media` to `:8787`, so the frontend can call the backend on the same origin. Copy `.env.example` to `.env` if you want to configure AI keys or storage; the API works without any key.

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
`window.artraw` is exposed for the UI, automated tests and AI agents:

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
const { trackId } = await window.artraw.loadTrack(null, file, { name: 'Vox' });
window.artraw.setTrackEffect(trackId, 'reverb', { on: true, mix: 22 });
const mix = await window.artraw.exportMix({ bitDepth: 24, download: true });
console.log(mix.duration, mix.peak);
```

## Backend API

`server/` is a lightweight Node 24 + Express 5 service for uploads, tempo/key analysis, project persistence and AI orchestration. It needs `ffmpeg`/`ffprobe` on the host and runs on a free tier with local disk storage.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/audio/upload` | Multipart upload (`file`) of WAV/MP3/OGG with `kind=vocal\|instrumental`, optional `analyze=true`. Saves the file and returns a playable URL, metadata and analysis. |
| `GET` | `/api/audio/:id` | Load an upload's metadata and fresh media URL. |
| `GET` | `/media/:file` | Stream the stored audio (range requests supported). |
| `GET` | `/api/projects` | List saved projects with BPM, track and clip counts. |
| `POST` | `/api/projects` | Create `{ name, project }`; returns the stored document. |
| `GET` | `/api/projects/:id` | Load a full project JSON. |
| `PUT` | `/api/projects/:id` | Save `{ name?, project }` with an atomic write. |
| `DELETE` | `/api/projects/:id` | Delete a project. |
| `POST` | `/api/agent/command` | `{ prompt, project }` or `{ prompt, projectId }` → validated actions + patched project. |
| `GET` | `/api/agent/providers` | Which free LLM providers are configured. |
| `GET` | `/api/health` | Storage, limits, analysis and AI status. |

**Upload + analysis** — files are validated by extension, declared type and magic bytes, capped at 50 MB, then probed with `ffprobe`. Instrumentals are decoded to 22.05 kHz mono (up to 90 s) and analysed in-process: spectral-flux onsets, a 60–200 BPM comb search with octave resolution, and Krumhansl–Kessler chroma key detection. No Python/librosa install is required. The response includes `bpm`, `bpmAlternatives` (the plausible ×2/÷2 tempo), `beatOffset`, a beat grid, `key`/`mode`/`camelot`, confidence scores and 800 waveform peaks:

```bash
curl -X POST http://localhost:8787/api/audio/upload \
  -F "file=@instrumental.wav" -F "kind=instrumental"
```

```json
{
  "url": "http://localhost:8787/media/…wav",
  "metadata": { "duration": 12, "sampleRate": 44100, "channels": 1, "codec": "pcm_s16le" },
  "analysis": { "bpm": 120, "key": "A minor", "camelot": "8A", "bpmConfidence": 0.99, "bpmAlternatives": [{ "bpm": 60, "relation": "half", "confidence": 0.88 }], "peaks": [0.1, 0.4] }
}
```

The DAW can set `transport.bpm = analysis.bpm` and align the first clip to `analysis.beatOffset` to sync the grid automatically.

**AI Music Producer Agent** — `POST /api/agent/produce` inspects the session, then an expert-producer persona (OpenAI SDK client over OpenRouter/Groq/NVIDIA NIM, swappable via `.env`) translates prompts into ordered tool calls — `import_audio_to_track`, `adjust_track_mix`, `apply_fx_preset`, `align_and_sync`, `render_final_track` — mapping terms like “crisp vocals”, “remove muddiness”, “radio vocal effect” and “sidechain the kick” to concrete EQ/compression/reverb values from a built-in knowledge base. Calls execute sequentially against the Audio Engine state and return a numbers-first summary with undo (server snapshot in sqlite mode, client snapshot otherwise). No key? Deterministic producer rules plan the same tools offline.

**MCP server** — `npm run mcp` (stdio) plus `/mcp/sse` + `/mcp/messages` (SSE) and `/mcp` (Streamable HTTP) on the API expose all five DAW tools, `run_producer_prompt`, and the `daw://projects` / `daw://project/{id}/state` resources to external AI agents (OpenCode, Claude); see `mcp-config.json` to register it.

```bash
curl -X POST http://localhost:8787/api/agent/command \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Set 128 BPM and add reverb to the lead vocal","projectId":"prj-…"}'
```

Storage is local under `server/data/` by default (`DATA_DIR` overrides it). Uploads are limited to 50 MB, projects to 4 MB, and upload/agent calls are rate-limited per IP.

**Database (optional)** — with `STORAGE_DRIVER=sqlite`, projects live in relational SQLite tables via Prisma (`Users`, `Projects`, `Tracks`, `AudioClips`, `AgentHistory`; see `prisma/schema.prisma`). The same `/api/projects` routes then read/write those tables, `/api/db` exposes users and agent history with undo, and `GET /api/db/projects/:id/snapshot` returns a full project as a single JSON snapshot. Migrations are idempotent (`npm run db:migrate`). See [`server/README.md`](server/README.md) for the schema, snapshot format, deployment notes and the Postgres/R2 migration paths.

### AI co-producer
- Docked sidebar on desktop, overlay drawer on smaller screens.
- Chat with context-aware, simulated replies that mutate real session state.
- Quick actions: Auto-Mix Vocals, Match BPM, Add Reverb, Add Delay.
- Drag-and-drop or pick raw vocals / instrumentals. Audio is decoded locally with the Web Audio API, converted into real waveform peaks and imported onto the timeline (a new track is created when the target already has clips).

### Responsive details
- Single-row transport on desktop, two-row transport on tablet, compact layout with an inline timecode on phones.
- Sticky track headers and ruler while the arrangement scrolls.
- Touch-friendly pointer controls throughout; safe-area padding for the AI composer.

## Complete DAW workspace (BandLab + FL Studio style)

- **Arrangement timeline** — FL-style playlist lanes with song-section markers
  (Intro / Verse / Chorus / Outro — click to jump), snap/zoom, split/duplicate/delete,
  double-click a lane to create a clip, double-click a MIDI clip to open the Piano Roll.
- **Browser (left, `B`)** — offline BandLab-style library: 12 built-in loops (preview
  plays the matching groove, *Add to timeline* drops the clip), 8 instrument channels
  (piano, 808, drums, lead, strings, pads, vocal mic, pluck) and 6 full song templates
  (Trap Night, House Party, Lo-Fi Tape, Cinematic Score, Midnight Drive, Empty).
- **Channel Rack (`G`)** — FL Studio step sequencer: 9 synthesized channels
  (kick/snare/clap/hats/crash/bass/keys/pluck) × 16 steps with Trap/House/Boom Bap/
  EDM/Lo-Fi presets, clear + randomize, per-channel mute, and a 4×4 MPC-style trigger
  pad bank. All sounds are generated by `src/audio/synth.js` (Web Audio, zero samples),
  and playback locks to the timeline playhead while the transport runs.
- **Piano Roll (`P`)** — C3–C5 grid on the selected MIDI clip: click to draw notes
  (each previews its pitch), load Minor Arp / Chord Stab / Penta Riff scale presets.
  Notes are stored per-clip and travel with the project.
- **Mixer (`M`) + FX Rack (`F`) + Engine (`E`)** — channel strips with faders/pan/meters,
  per-track EQ/compressor/reverb/delay, and the offline bounce/recording panel.
- **Pro transport chrome** — editable project name, undo/redo (`Ctrl+Z` / `Ctrl+Y`,
  coalesced history incl. sequencer edits), metronome, live master meter, and a `?`
  shortcuts modal. Everything works fully offline in the web build and the Android APK.

## Google sign-in & update notifications

**Sign in with Google** (TopBar → **Sign in**). One Google tap both signs up
(first time → account created) and logs in (later times → same account):
the server verifies the Google ID token (audience/issuer/expiry/verified
email), links it to the `Users` row (`google_sub`, name, avatar), and issues
an Artraw session token (HS256 JWT, 30 days).

Setup (free, 2 minutes, one time):

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) →
   **Create credentials → OAuth client ID → Web application**.
2. Authorized JavaScript origins: your web origin, e.g. `http://localhost:3000`
   (and `https://localhost` for the APK's WebView if you use GIS there).
3. Authorized redirect URI: `<your-server>/api/auth/callback` — this is what
   the APK's system-browser flow uses; the server then deep-links the session
   back into the app (`artrawstudio://auth?token=…`).
4. On the server set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a random
   `AUTH_SECRET` (see `.env.example`), restart. For APK builds you can instead
   set the **repo Variable** `GOOGLE_CLIENT_ID` (Settings → Variables →
   Actions) — CI bakes it in as `VITE_GOOGLE_CLIENT_ID` automatically.

Endpoints: `GET /api/auth/config`, `POST /api/auth/google` (`{idToken}`),
`POST /api/auth/google/code`, `GET /api/auth/google/url`, `GET /api/auth/callback`,
`GET /api/auth/me` (Bearer), `POST /api/auth/logout`. Without a client id the
endpoints answer `503 GOOGLE_NOT_CONFIGURED` and the UI explains the setup.

**Update notifications.** The app checks for a newer build on launch, on focus
and every 30 minutes — first the server's `GET /api/version` overrides
(`APP_LATEST_VERSION` / `APP_DOWNLOAD_URL`), otherwise the newest **GitHub
release** (which CI publishes on every push). When one exists:

- an in-app banner appears — tap it (or **Update**) and the APK download opens;
- on Android a real **system notification** is posted (Local Notifications,
  `POST_NOTIFICATIONS` on Android 13+) — **tapping the notification redirects
  straight to the APK download**. Dismissing the banner is remembered per version.

## Android APK (Capacitor, cloud-built)

The web app is packaged as a standalone Android app — **ARTRAW Studio**
(`com.artraw.studio`) — with [Capacitor](https://capacitorjs.com) 9.

- **Offline-first:** the APK runs entirely on the built-in Web Audio engine
  with the local producer rules — no server process needed. Mic recording
  (`RECORD_AUDIO`), audio settings (`MODIFY_AUDIO_SETTINGS`), media-audio
  imports (`READ_MEDIA_AUDIO`, Android 13+/16) and `INTERNET` are declared
  in `android/app/src/main/AndroidManifest.xml`.
- **Optional backend:** TopBar → **Server** opens the switcher. Leave it
  empty for offline mode, pick the **Termux local · :3000** preset (run
  `PORT=3000 npm run server` in Termux), or enter any remote API/MCP URL.
  The choice persists in the WebView's localStorage; a built-in health
  check (`GET /api/health`) verifies the server before you rely on it.
  Cleartext HTTP is permitted (`server.cleartext`) so LAN/localhost
  servers work — only point it at servers you trust.
- **Zero-cost cloud build:** `.github/workflows/build-apk.yml` runs on
  every push to `main`/`feat/audio-engine` — Ubuntu runner installs
  JDK 21 + Android SDK 36, builds the React bundle, runs
  `capacitor sync android`, compiles a debug-signed APK with Gradle,
  uploads it as a workflow **artifact**, and publishes a GitHub
  **prerelease** (tag `apk-v<version>.<run>`) with the ready-to-install
  `.apk` attached. No Gradle/Android SDK needed on the phone.
- Local iteration: `npm run cap:sync` (web build + sync assets into
  `android/`); on a machine with the Android SDK, `npm run android:build`.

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
    bridge.js           Zustand ↔ engine sync + window.artraw API
    wav.js              16/24-bit WAV encoder, peaks, downloads
  lib/
    constants.js        layout, colours, snap + signature options
    format.js           timecode, snapping, dB, pan, colour helpers
    peaks.js            deterministic demo peaks + Web Audio decoding
  store/useDawStore.js  Zustand session store and actions
  App.jsx               layout, engine clock, global shortcuts
server/
  index.js              server bootstrap, ffmpeg check, graceful shutdown
  app.js                Express app, CORS, security headers, errors
  config.js             env-driven limits, storage paths, LLM providers
  routes/
    audio.js            multipart upload, validation, analysis, media metadata
    projects.js         project CRUD + summaries
    agent.js            natural-language command endpoint
  lib/
    analysis.js         ffmpeg decode, FFT, BPM/key detection, peaks
    actions.js          tool schema, action validation + project reducer
    agent.js            provider routing, tool calls, rules fallback
    llm.js              OpenAI-compatible chat client
    rules.js            deterministic offline command parser
    files.js            magic-byte checks, ffprobe, atomic JSON
    projects.js         file-backed project store
    rateLimit.js        per-IP fixed-window limiter
  test/api.test.mjs     end-to-end API tests with synthetic audio
scripts/qa.mjs          headless Chromium smoke test, audio + recording + screenshots
```

The previous unfinished attempt was preserved in `.legacy-2026-12-13/` for reference.

## Notes

- Demo clips ship with synthetic peaks only — they exercise the timeline, not the speakers. Import an audio file or record a take to hear playback and enable bounce.
- The browser AI sidebar and its auto-mix moves are still simulated locally. The `/api/agent/command` endpoint is the real LLM path for clients that opt in; it returns a patched project and validated actions.
- Browser imports and microphone takes stay in memory and are never uploaded. Backend uploads are explicit opt-in and stored on the server's local disk.
- The backend runs without any API key or paid service: ffmpeg handles decode/metadata, JS DSP handles BPM/key, and the rules engine handles agent commands.
- Audio requires a user gesture on most browsers; the first transport action resumes the `AudioContext`.
- Demo session: 5 tracks / 11 clips at 118 BPM in 4/4, loop 1.1 → 5.1.
