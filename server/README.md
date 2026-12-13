# Artraw Studio API

Lightweight Node 24 + Express 5 backend for Artraw Studio. It handles audio uploads, BPM/key analysis, project persistence and AI orchestration, and runs without a database, paid API, or Python install.

```
browser / DAW
   │  multipart audio, project JSON, prompts
   ▼
Express API ──► ffprobe/ffmpeg ──► PCM ──► JS DSP (BPM, key, peaks)
   │
   ├── local disk: server/data/uploads, projects, audio-meta
   └── free LLM: OpenRouter / Groq / NVIDIA NIM (OpenAI SDK) ──► validated tool calls ──► patched project
```

## Run

```bash
cd ~/daw-frontend
npm install
cp .env.example .env        # optional; everything works without keys
npm run server              # http://localhost:8787
npm run test:server
```

Requirements: Node 20+ (tested on 24) and `ffmpeg` + `ffprobe` on `PATH`. On Debian/Ubuntu: `sudo apt install ffmpeg`. On Termux: `pkg install ffmpeg`.

Health check:

```bash
curl http://localhost:8787/api/health
```

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | Listen address |
| `DATA_DIR` | `server/data` | Uploads, metadata, projects, temp files |
| `STORAGE_DRIVER` | `files` | `files` (legacy JSON projects) or `sqlite` (Prisma tables) |
| `DATABASE_PATH` | `$DATA_DIR/artraw.db` | SQLite file used when `STORAGE_DRIVER=sqlite` |
| `PUBLIC_BASE_URL` | request origin | Absolute base for returned media URLs |
| `CORS_ORIGINS` | localhost:5173/4173 | Comma-separated browser origins |
| `MAX_UPLOAD_MB` | `50` | Per-file upload cap |
| `MAX_PROJECT_MB` | `4` | Project JSON cap |
| `ANALYSIS_SECONDS` | `90` | Max audio window analysed (10–180) |
| `UPLOAD_RATE_LIMIT` | `12` | Uploads per IP per minute |
| `AGENT_RATE_LIMIT` | `20` | Agent commands per IP per minute |
| `LLM_PROVIDER` | `auto` | `auto`, `openrouter`, `groq`, `nvidia`, `none` |
| `OPENROUTER_API_KEY` | — | Free OpenRouter key |
| `OPENROUTER_MODEL` | `meta/muse-ember-1.1:free` | Tool-calling free model |
| `NVIDIA_API_KEY` | — | NVIDIA NIM key (fallback) |
| `NVIDIA_MODEL` | `nvidia/nemotron-3.5-lightning-30b-a3b` | NIM model |
| `GROQ_API_KEY` / `GROQ_MODEL` | — / `llama-3.3-70b-versatile` | Groq free tier (OpenAI-compatible) |
| `LLM_TIMEOUT_MS` | `45000` | Per-provider timeout |

Keys stay server-side. `GET /api/agent/providers` exposes only provider names and model ids.

## Audio

### `POST /api/audio/upload`

`multipart/form-data`:

| Field | Required | Notes |
| --- | --- | --- |
| `file` | yes | WAV, MP3, OGG/oga; extension + magic bytes checked |
| `kind` | no | `instrumental` (default) or `vocal` |
| `analyze` | no | `true` to analyse vocals too; defaults to on for instrumentals |

```bash
curl -X POST http://localhost:8787/api/audio/upload \
  -F "file=@track.mp3" \
  -F "kind=instrumental"
```

`201 Created`:

```json
{
  "id": "mxleg26f-2cbde7f5-b511-4093-b84d-a1439ab0874b",
  "kind": "instrumental",
  "originalName": "track.mp3",
  "storedName": "mxleg26f-2cbde7f5-b511-4093-b84d-a1439ab0874b.mp3",
  "path": "/media/mxleg26f-….mp3",
  "url": "http://localhost:8787/media/mxleg26f-….mp3",
  "size": 4183920,
  "format": "mp3",
  "metadata": {
    "duration": 201.4,
    "sampleRate": 44100,
    "channels": 2,
    "channelLayout": "stereo",
    "codec": "mp3",
    "bitrate": 320000,
    "format": "mp3"
  },
  "analysis": {
    "bpm": 128,
    "bpmConfidence": 0.91,
    "bpmAlternatives": [{ "bpm": 64, "relation": "half", "confidence": 0.86 }],
    "beatOffset": 0.42,
    "beats": [0.42, 0.89, 1.36],
    "key": "A minor",
    "mode": "minor",
    "tonic": "A",
    "camelot": "8A",
    "keyConfidence": 0.83,
    "peaks": [0.12, 0.48, 0.31],
    "analyzedSeconds": 90,
    "analysisMs": 1840,
    "windowStart": 12
  },
  "uploadedAt": "2026-12-13T05:20:00.000Z"
}
```

- `analysis` is `null` when `analyze=false`; `analysisError` is set if ffmpeg failed but the file was kept.
- `analysis.bpm` can be used directly for `transport.bpm`; `beatOffset` aligns the first beat.
- `analysis.bpmAlternatives` lists the octave rival (`half`/`double`) when it is nearly as plausible, so the UI can offer a ×2 / ÷2 toggle instead of silently guessing wrong on half-time material.
- `GET /media/:storedName` supports range requests, so it works as a `<audio>`/`AudioBuffer` source.
- `GET /api/audio/:id` returns the same record with a fresh URL.

**DSP details:** mono 22.05 kHz decode (≤90 s, skips ~8% intro for long tracks), Hann-windowed 2048-point FFT with 512 hop, log-compressed spectral flux, adaptive baseline, 60–200 BPM comb search with octave resolution (`bpmAlternatives` exposes the rival half/double grid), Krumhansl–Kessler chroma correlation for key, plus 800 waveform peaks. Everything runs in Node; librosa/numpy is not needed.

## Projects

All routes use `Content-Type: application/json`.

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| `GET` | `/api/projects` | — | `{ projects: [{ id, name, bpm, trackCount, clipCount, createdAt, updatedAt }] }` |
| `POST` | `/api/projects` | `{ name, project }` | `201` full document |
| `GET` | `/api/projects/:id` | — | full document |
| `PUT` | `/api/projects/:id` | `{ name?, project }` | saved document |
| `GET` | `/api/projects/:id/meta` | — | summary only |
| `DELETE` | `/api/projects/:id` | — | `204` |

```bash
curl -X POST http://localhost:8787/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"name":"Night Drive","project":{"transport":{"bpm":118},"tracks":[],"clips":[]}}'
```

Projects are individual JSON files in `DATA_DIR/projects`, written with `write → rename` and per-id serialization. No database is required. IDs are validated before touching the filesystem, names are cleaned, and payloads are capped.

## MCP Server — DAW control for external AI agents

`server/mcp/server.js` exposes the producer agent and DAW controls over the
official Model Context Protocol SDK (`@modelcontextprotocol/sdk`), so OpenCode,
Claude and custom MCP clients can drive Artraw Studio directly.

**Transports** (one `McpServer`, three ways in):

| Transport | How | Use |
| --- | --- | --- |
| stdio | `npm run mcp` (`node server/mcp/server.js`) | Local Termux CLI / desktop clients that spawn the server |
| SSE (legacy) | `GET /mcp/sse`, `POST /mcp/messages?sessionId=…` | Remote/mobile agents against the running API |
| Streamable HTTP | `POST /mcp` (session via `mcp-session-id` header) | Modern MCP clients |

Disable the HTTP transports with `MCP_ENABLED=false` (stdio is unaffected).

**Tools** (all take a saved `project_id` first and persist the result; in sqlite
mode every edit is recorded in `AgentHistory` with a before-snapshot, so it stays
undoable via the REST undo endpoint):

- `import_audio_to_track(project_id, file_path_or_url, track_name?, track_type?)` —
  `file_path_or_url` accepts an upload id from `POST /api/audio/upload`, an
  http(s) URL, a `/media/…` URL, or a local audio file path (probed with ffprobe).
- `adjust_track_mix(project_id, track_id, volume_db?, volume?, pan?, mute?, solo?)` —
  `volume_db` is relative (engine gain law `(fader/76)²`); `track_id` also accepts an exact track name.
- `apply_fx_preset(project_id, track_id, preset?, eq_settings?, compressor_settings?, reverb_mix?, delay_mix?, …)`
- `align_and_sync(project_id, vocal_track_id, beat_track_id?, target_bpm?)`
- `render_final_track(project_id, format)` — records `project.renderRequest`; the web Audio Engine bounces WAV.
- `run_producer_prompt(project_id, prompt, file_path_or_url?)` — the full producer loop
  (inspect → plan → execute → verify → summary + undo) in one call.

**Resources:**

- `daw://projects` — every saved project (SQLite, or the file store when `STORAGE_DRIVER=files`).
- `daw://project/{id}/state` — live JSON state: BPM/transport, tracks (with active FX), clips.

**Register in OpenCode:** merge the snippet from the repo-root `mcp-config.json`
into `opencode.json` (`artraw-studio` = local stdio via `node server/mcp/server.js`;
`artraw-studio-remote` = SSE at `http://127.0.0.1:8787/mcp/sse` against a running API).

```bash
npm run mcp                 # stdio MCP server
npm run test:mcp            # discovery + execution on in-memory, SSE, Streamable HTTP and stdio
```
## Database (SQLite + Prisma)

Set `STORAGE_DRIVER=sqlite` to serve the same `/api/projects` routes from relational tables instead of JSON files. The store is a single SQLite file (`DATABASE_PATH`, default `$DATA_DIR/artraw.db`) accessed through Prisma 7 with the native `node:sqlite` driver adapter — zero-cost, no database server, and it works on Termux where Prisma's glibc migrate binary cannot run.

Schema (`prisma/schema.prisma`, migrations in `prisma/migrations/`):

| Table | Columns |
| --- | --- |
| `Users` | `id`, `username` (unique), `email` (unique, nullable), `created_at` |
| `Projects` | `id`, `user_id` → Users, `title`, `bpm` (default 120), `time_signature`, `master_volume`, `snapshot_json`, `created_at`, `updated_at` |
| `Tracks` | `id`, `project_id` → Projects, `client_id`, `name`, `type`, `order_index`, `volume`, `pan`, `is_muted`, `is_solo`, `is_armed`, `color`, `fx_chain_json` |
| `AudioClips` | `id`, `track_id` → Tracks, `client_id`, `name`, `file_url`, `start_time_seconds`, `offset_seconds`, `duration_seconds`, `*_beats`, `source_bpm`, `kind`, `seed`, `waveform_peaks_json` |
| `AgentHistory` | `id`, `project_id` → Projects, `user_prompt`, `agent_actions_json`, `before_snapshot_json`, `after_snapshot_json`, `timestamp` |

Notes on the mapping:

- `fx_chain_json`, `waveform_peaks_json` and `agent_actions_json` are JSON strings (Prisma `String`), parsed by the serializer in `server/lib/snapshot.js`.
- Track `type` stores the frontend value verbatim (`audio`, `midi`, plus `vocal`, `instrumental`, `beat`) so saving never loses information.
- Clips keep **both** beat positions (source of truth for the DAW) and derived second positions required by the schema.
- `client_id` (the frontend `trk-…`/`clip-…` ids) is unique per project/track, so the same demo project can be saved by many users.

```bash
npm run db:generate   # regenerate the Prisma client into server/generated/
npm run db:migrate    # apply pending migrations (idempotent)
STORAGE_DRIVER=sqlite npm run server
```

Migrations are SQL files (`prisma/migrations/<name>/migration.sql`) applied exactly once by `scripts/migrate-db.mjs` / `runMigrations()` and tracked in `_artraw_migrations`. On a standard Linux/macOS host the same files can be applied with `prisma migrate deploy`. To move to Postgres (e.g. Supabase free tier), change the datasource provider to `postgresql`, set `DATABASE_URL`, point the client at `@prisma/adapter-pg`, and re-run migrations — the models and snapshot format stay the same.

### Relational API (`/api/db`)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/db/health` | Row counts + driver status (migrates a fresh file on first use) |
| `POST` | `/api/db/migrate` | Apply pending migrations |
| `POST` / `GET` | `/api/db/users` | Create (201; duplicate → 409) / list users |
| `GET` | `/api/db/users/:id/projects` | Projects owned by a user |
| `POST` / `GET` | `/api/db/projects` | Create `{ title, userId, project }` / list (`?userId=`) |
| `GET` / `PUT` / `DELETE` | `/api/db/projects/:id` | Load / replace / delete (cascades tracks, clips, history) |
| `GET` | `/api/db/projects/:id/snapshot` | The full project as a single JSON snapshot |
| `POST` / `GET` | `/api/db/projects/:id/agent-history` | Record / list agent edits (with before/after snapshots) |
| `POST` | `/api/db/projects/:id/agent-history/:historyId/undo` | Restore the before-snapshot |

In sqlite mode, `POST /api/agent/command` with a stored `projectId` also writes an `AgentHistory` row (prompt, validated actions, before/after snapshots) and returns its `historyId`, so AI edits to saved projects are undoable. Project ids are `prj-<row id>` in both route families.

### Snapshot (single-JSON) format

`serializeProject(project, { title, userId })` (server/lib/snapshot.js) converts the frontend project into one JSON object: transport scalars as columns, loop/playhead/selections under `transport`/`playhead`, tracks with parsed `fx`, and clips with `startBeats/lengthBeats/offsetBeats` plus derived `startSeconds/durationSeconds` and `peaks`. `snapshotToProject(snapshot)` converts back to the exact store shape the DAW expects (`bufferId: null`, `hasAudio` from `fileUrl`). The same snapshot is stored in `Projects.snapshot_json`, so a project can be exported/imported without touching the row tables.

## Agent — Autonomous AI Music Producer

`POST /api/agent/command` (alias `POST /api/agent/produce`) runs the full producer loop:

1. **Inspect** — the project is compacted (peaks/buffers stripped) and annotated with track roles (vocal/beat/bass/keys) plus any uploaded files.
2. **Plan** — an expert-producer persona (`server/lib/producer/knowledge.js`) translates the prompt into an ordered list of tool calls. Mixing language maps to concrete values: *crisp vocals* → EQ low −2.5 / mid +2.5 / high +3.5 dB, −22 dB @ 3.5:1, plate 14%; *remove muddiness* → low −3, mid −2.5 dB (300–500 Hz lives in the mid band); *radio vocal* → low −6 / mid +4 / high −2 dB, −18 dB @ 4:1, 8% room; *slight hall reverb* → 20% wet, 3.2 s decay; *sync to beat* → tempo-lock + grid snap.
3. **Execute** — calls run sequentially against the validated project reducer, so later steps can target tracks created by earlier ones. Unknown ids/files are skipped with warnings, never fatal.
4. **Verify + summarise** — invariants are checked (imported clips present, tempo in range, render has tracks), then a numbers-first summary is returned with an `undo` descriptor.

```bash
# 1) upload raw stems (analyze=true gives the producer BPM + waveform peaks)
curl -F file=@vocal.wav -F kind=vocal -F analyze=true http://localhost:8787/api/audio/upload
curl -F file=@beat.wav  -F kind=instrumental http://localhost:8787/api/audio/upload

# 2) one prompt in, mixed + synced + rendered project out
curl -X POST http://localhost:8787/api/agent/produce \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Mix my vocals cleanly over this beat with a slight hall reverb and export",
       "fileIds":["<vocal-upload-id>","<beat-upload-id>"],
       "project":{ "transport":{}, "tracks":[], "clips":[] }}'
```

Producer tools (JSON Schemas; see `GET /api/agent/tools` for the live catalog + preset list):

| Tool | Arguments | Semantics |
| --- | --- | --- |
| `import_audio_to_track` | `file_id`, `track_name?`, `track_type?` (`vocal`/`beat`/`instrumental`/`audio`/`midi`) | Imports an uploaded file onto a new or matching track, with analysed peaks/BPM |
| `adjust_track_mix` | `track_id`, `volume_db?`, `volume?`, `pan?`, `mute?`, `solo?` | `volume_db` is a *relative* dB change using the engine gain law `(fader/76)²` (×10^(ΔdB/40)); `volume` is the absolute 0–100 fader |
| `apply_fx_preset` | `track_id`, `preset?`, `eq_settings?`, `compressor_settings?`, `reverb_mix?`, `delay_mix?` | Presets: `clean_vocal`, `crisp_vocals`, `remove_muddiness`, `radio_vocal`, `warm`, `bright`, `punch_drums`, `hall_reverb`, `room_reverb`, `plate_reverb`, `slap_delay`, `lofi`, `sidechain_kick` |
| `align_and_sync` | `vocal_track_id`, `beat_track_id?`, `target_bpm?` | Sets project tempo, snaps the vocal to the beat track's start, tempo-locks clip `sourceBpm` (engine rate = bpm/sourceBpm) |
| `render_final_track` | `format` (`wav`/`mp3`/`ogg`/`flac`) | Records a render request on the project; the web client bounces it through the Audio Engine (`window.artraw.exportMix`) |

Legacy DAW actions (`set_bpm`, `set_effect`, `update_track`, …) remain accepted tool names and appear in `actions` (producer steps normalise to them, e.g. `adjust_track_mix` → `update_track` with `via`).

Response (additive — `reply/actions/project/warnings/source/…` unchanged):

```json
{
  "reply": "Lead Vocal: EQ …",
  "summary": "Synced \"Lead Vocal\" to \"Indie Kit\" at 118 BPM …\nLead Vocal: EQ low -2 / mid +1.5 / high +2 dB; … reverb 20% wet, 3.2 s decay [clean_vocal hall_reverb].\n…",
  "summaryLines": ["Synced …", "…"],
  "toolCalls": [{ "tool": "align_and_sync", "args": { "vocal_track_id": "trk-lead" } }],
  "steps": [{ "tool": "apply_fx_preset", "status": "applied", "summary": "…", "actions": [] }],
  "renderRequest": { "format": "wav", "engine": "frontend", "status": "requested" },
  "undo": { "available": true, "mode": "client_snapshot" },
  "actions": [{ "type": "set_effect", "via": "apply_fx_preset", "trackId": "trk-lead", "effect": "eq", "low": -2, "mid": 1.5, "high": 2 }]
}
```

**Undo:** in sqlite mode (`STORAGE_DRIVER=sqlite` + stored `projectId`) the edit is written to `AgentHistory` with before/after snapshots and `undo.endpoint` points at `POST /api/db/projects/:id/agent-history/:historyId/undo`. In files mode `undo.mode` is `client_snapshot` — the client keeps its pre-edit project (the bundled sidebar does this automatically and shows an *Undo producer edit* button).

**LLM client:** one OpenAI SDK client (`server/lib/llm.js`, `new OpenAI({ baseURL, apiKey })` + `chat.completions.create`) for every provider — OpenRouter, Groq and NVIDIA NIM are swapped purely via `.env` (`LLM_PROVIDER`, `*_API_KEY`, `*_MODEL`, `*_BASE_URL`). With no key (or `LLM_PROVIDER=none`) the deterministic producer rules (`server/lib/producer/rules.js`) plan the same tools offline; the response then carries `source: "rules"`, `degraded: true`.

### `GET /api/agent/tools`

Returns the producer tool JSON Schemas, preset catalog and frequency map.

### `GET /api/agent/providers`

```json
{
  "configured": [{ "name": "openrouter", "model": "meta/muse-ember-1.1:free" }],
  "providerPreference": "auto",
  "sdk": "openai",
  "rulesFallback": true
}
```

## Errors

```json
{
  "error": {
    "code": "UNSUPPORTED_MEDIA",
    "message": "File contents are not a valid WAV, MP3 or OGG stream.",
    "requestId": "…"
  }
}
```

| Status | Codes |
| --- | --- |
| `400` | `BAD_REQUEST`, `INVALID_JSON`, `UPLOAD_ERROR` |
| `403` | `CORS_FORBIDDEN` |
| `404` | `NOT_FOUND` |
| `413` | `PAYLOAD_TOO_LARGE` |
| `415` | `UNSUPPORTED_MEDIA` |
| `429` | `RATE_LIMITED` |
| `503` | `UNAVAILABLE` (ffmpeg missing/failed) |

`5xx` details are hidden in production; every response carries `X-Request-Id`.

## Deployment notes

The service is intentionally single-instance and file-backed, which fits Render/Fly/Railway free tiers and a small VPS.

- Install `ffmpeg` in the image/build step (`apt-get install -y ffmpeg`).
- Mount a persistent volume at `DATA_DIR`; free instances often have ephemeral disks.
- Put the API behind HTTPS and set `PUBLIC_BASE_URL`, `CORS_ORIGINS` to the real frontend origin.
- The in-memory rate limiter is per process. For multiple replicas, move limits and project locks to Redis/Upstash.
- To use Cloudflare R2 or S3, keep the same upload contract and swap the local `diskStorage` for an S3 client: store the object key in `storedName`, upload with `PutObject`, and redirect `/media/:key` to a presigned URL (or serve through the worker). Analysis still needs a local temp file for ffmpeg. For projects, the Prisma/SQLite store (`STORAGE_DRIVER=sqlite`) can move to Postgres by swapping the datasource and adapter — see the Database section above.

## Tests

```bash
npm run test:server
npm run test:db
npm run test:producer
npm run test:mcp
```

The API suite starts the app on an ephemeral port with a temp data dir and covers:

- health and limits;
- extension/magic-byte rejection;
- WAV/MP3/OGG upload + playable media;
- 120 BPM / A-minor detection on a generated arpeggio;
- project create/list/load/update/meta/delete;
- invalid project payloads;
- agent rules fallback, saved-project loading, action validation and error cases.

The DB suite (`server/test/db.test.mjs`) covers the snapshot serializer round-trip, SQLite migrations, user/project CRUD through `/api/db`, the legacy `/api/projects` routes served from sqlite tables, agent-history recording + undo, and cascade deletes.

The producer suite (`server/test/producer.test.mjs`) covers the knowledge presets (crisp/mud/radio/hall/sidechain values), tool-call normalisation, the ordered rules plan for “mix my vocals cleanly over this beat with a slight hall reverb and export”, the execution loop (sync snap, dB fader law, sidechain duck), upload→import→mix→render through the API with summary + undo, and the `/api/agent/tools` catalog.

No network or API key is used by the tests (`LLM_PROVIDER=none`).
