# Artraw Studio API

Lightweight Node 24 + Express 5 backend for Artraw Studio. It handles audio uploads, BPM/key analysis, project persistence and AI orchestration, and runs without a database, paid API, or Python install.

```
browser / DAW
   │  multipart audio, project JSON, prompts
   ▼
Express API ──► ffprobe/ffmpeg ──► PCM ──► JS DSP (BPM, key, peaks)
   │
   ├── local disk: server/data/uploads, projects, audio-meta
   └── free LLM: OpenRouter / NVIDIA NIM ──► validated tool calls ──► patched project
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
| `LLM_PROVIDER` | `auto` | `auto`, `openrouter`, `nvidia`, `none` |
| `OPENROUTER_API_KEY` | — | Free OpenRouter key |
| `OPENROUTER_MODEL` | `meta/muse-ember-1.1:free` | Tool-calling free model |
| `NVIDIA_API_KEY` | — | NVIDIA NIM key (fallback) |
| `NVIDIA_MODEL` | `nvidia/nemotron-3.5-lightning-30b-a3b` | NIM model |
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

## Agent

### `POST /api/agent/command`

```json
{
  "prompt": "Set 128 BPM, add reverb to the lead vocal and loop the first 8 bars",
  "project": { "transport": {}, "tracks": [], "clips": [] }
}
```

Use `{ "prompt": "...", "projectId": "prj-…" }` to load a saved project instead of sending the JSON.

Response:

```json
{
  "reply": "Done — tempo 128 BPM, reverb on, loop 0–32 beats.",
  "actions": [
    { "type": "set_bpm", "bpm": 128 },
    { "type": "set_effect", "trackId": "trk-lead", "effect": "reverb", "enabled": true, "mix": 20 },
    { "type": "set_loop", "enabled": true, "start": 0, "end": 32 }
  ],
  "project": { "transport": { "bpm": 128, "...": "..." }, "tracks": [], "clips": [] },
  "warnings": [],
  "source": "llm",
  "provider": "openrouter",
  "model": "meta/muse-ember-1.1:free",
  "degraded": false,
  "latencyMs": 5102,
  "usage": { "prompt_tokens": 1840, "completion_tokens": 120, "total_tokens": 1960 }
}
```

The server compacts the project first (removing peaks/buffers) and sends it with 13 allowlisted tools:

`set_bpm`, `set_master`, `set_loop`, `add_track`, `update_track`, `set_effect`, `auto_mix`, `add_clip`, `move_clip`, `trim_clip`, `duplicate_clip`, `delete_clip`, `noop`.

Every returned call is validated: unknown track/clip ids are ignored with a warning, numbers are clamped, and only known FX parameters are accepted. The response contains the patched project, so the client can replace its store state directly.

Routing:

1. Try each configured provider (OpenRouter first, NVIDIA second, or the one selected by `LLM_PROVIDER`).
2. If the model ignores tools, retry once with a strict JSON instruction.
3. If a provider is rate-limited or errors, move to the next.
4. If all fail (or no keys), use the deterministic rules engine and set `source: "rules"`, `degraded: true`, and a short `fallbackReason`.

The rules engine understands tempo, effect on/off, auto-mix, mute/solo, volume, track-targeted commands and bar-based loops. This keeps local demos and offline development functional.

### `GET /api/agent/providers`

```json
{
  "configured": [{ "name": "openrouter", "model": "meta/muse-ember-1.1:free" }],
  "providerPreference": "auto",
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

No network or API key is used by the tests (`LLM_PROVIDER=none`).
