# Artraw DAW MCP Server

AI-native DAW control for agents: compose beats, melodies and mixes with
strictly-typed MCP tools. One in-memory `ProjectState` is the single source
of truth — every mutation auto-saves to `project.daw.json` and broadcasts
live to frontends over WebSocket.

## Run

```bash
npm install
npm run build

# Streamable HTTP (:3001) + SSE, plus WS bridge (:8765)
npm start

# stdio (Claude Code / OpenCode / Codex spawn this)
npm run start:stdio
```

Endpoints: `POST /mcp` (Streamable HTTP), `GET /sse` + `POST /messages`
(legacy SSE), `GET /health`. WebSocket bridge: `ws://localhost:8765`
(broadcasts `{type:'project-update', project}` on every mutation; accepts
`{type:'mixer'}` / `{type:'transport'}` from frontends).

Env: `PORT` (3001), `WS_PORT` (8765), `DAW_PROJECT_PATH` (state file),
`MCP_TRANSPORT=stdio` (force stdio).

## Tools

| Tool | What it does |
|---|---|
| `daw_get_state` | BPM, scale, transport, channels, patterns, notes, mixer, timeline |
| `daw_add_channel` | Add Drum / 808 / Pluck / Lead / Pad / Keys channel |
| `daw_program_drums` | 16/32-step manual steps and/or Euclidean rhythms, velocity 0–127 |
| `daw_compose_midi` | Melodies + chord progressions from note names (`F#3`) or MIDI numbers |
| `daw_arrange_timeline` | Place patterns on Intro/Verse/Chorus/Drop/Bridge/Outro sections |
| `daw_mix_channel` | Volume, pan, filter cutoff, reverb, delay per channel |
| `daw_transport` | Play / stop / pause + loop bar range |

Channel references accept channel ids or exact names. All parameters are
Zod-validated — agents can't hallucinate shapes.

## Register with your agent

**Claude Code** (on this machine it's already registered in `~/.claude.json`):

```bash
claude mcp add artraw-daw -- node "$PWD/dist/index.js" --stdio
```

**Claude Desktop / generic `mcpServers`:**

```json
{
  "mcpServers": {
    "artraw-daw": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server/dist/index.js", "--stdio"],
      "env": { "DAW_PROJECT_PATH": "/absolute/path/to/mcp-server/project.daw.json" }
    }
  }
}
```

**OpenCode:**

```json
{
  "mcp": {
    "artraw-daw": {
      "type": "local",
      "command": ["node", "mcp-server/dist/index.js", "--stdio"],
      "enabled": true
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.artraw-daw]
command = "node"
args = ["mcp-server/dist/index.js", "--stdio"]
```

**Remote/IDE agents** — point them at the HTTP transport instead:
`http://localhost:3001/mcp` (Streamable HTTP) or `http://localhost:3001/sse`.

## Self-test

Composes a 4-bar Lo-Fi beat (F#m7–D–A–E) using only the `daw_*` tools and
verifies live WebSocket broadcasts:

```bash
npm start &        # server on :3001 + ws :8765
npm run test:compose
```

## Frontend

`../client` — React + Tone.js DAW that mirrors this state live: animated
step grid, piano roll, mixer faders, timeline sections, transport.
`npm --prefix ../client run dev` → http://localhost:5173

> Note: the repo-root app (`src/`, `server/`) is the original Artraw Studio
> web app with its own producer MCP tools (`set_project_settings`, …) and
> plugin suite. This `mcp-server/` + `client/` pair is the spec-shaped
> TypeScript stack (`daw_*` tools) and connects to the same WebSocket port.
