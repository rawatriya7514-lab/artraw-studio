# daw-mcp + daw-web — modular local-first BandLab + FL Studio clone

A terminal coding agent (OpenCode, Claude Code, Codex, any MCP client)
produces music programmatically; the browser DAW mirrors every change live
over WebSocket with no page reload.

- **`../daw-mcp`** (this folder) — Node/TypeScript MCP server
  (`@modelcontextprotocol/sdk` + `ws`). stdio transport for terminal agents,
  Streamable HTTP/SSE on port **3001** for IDE agents, WebSocket bridge on
  **ws://localhost:8765**. In-memory `ProjectState` is the single source of
  truth, autosaved to `project.daw.json` on every mutation.
- **`../daw-web`** — Vite + React + Tone.js + Zustand frontend. Three views:
  FL-style Channel Rack (16-step grid + instrument selector), FL-style
  interactive Piano Roll, BandLab-style Arrangement timeline + Mixer.
  UI edits (steps, notes, mixer, instrument, transport) flow back through
  the same WebSocket and broadcast to every connected frontend.

## Run

```bash
# terminal 1 — MCP server (HTTP :3001 + WS :8765)
npm --prefix daw-mcp install && npm --prefix daw-mcp run build
npm --prefix daw-mcp start

# terminal 2 — web DAW
npm --prefix daw-web install
npm --prefix daw-web run dev        # http://localhost:5174
```

stdio mode (what OpenCode/Claude Code spawn): `node daw-mcp/dist/index.js --stdio`

## Tools

| Tool | What it does |
|---|---|
| `create_beat_pattern` | kick / snare / hihat / perc step grids, 16 or 32 steps, velocity 0–127 (1/true = default hit) |
| `add_melody_notes` | pitch (name `"F#3"` or MIDI), step (16ths) or startBeat, length (16ths) or durationBeats, velocity |
| `set_bpm_and_key` | BPM 40–240, key/scale (`F#` + `minor` → `F# minor`), time signature |
| `add_track_arrangement` | place tracks on Intro/Verse/Chorus/Drop/Bridge/Outro timeline bars |
| `set_mixer_levels` | volume, pan, filter cutoff, reverb, delay per track |
| `play_or_stop` | play / pause / stop + loop bar range |
| `daw_get_state` | full project inspection (bonus) |

Channels resolve by id or exact name; missing drum/melody channels are
auto-created. All parameters are strict Zod schemas.

## OpenCode registration

Repo root `opencode.json` already registers this server:

```json
{
  "mcp": {
    "daw-mcp": {
      "type": "local",
      "command": ["node", "/absolute/path/to/daw-mcp/dist/index.js", "--stdio"],
      "enabled": true
    }
  }
}
```

## Verify end-to-end (MCP → browser, no reload)

```bash
npm --prefix daw-mcp start &        # :3001 + ws :8765
npm --prefix daw-mcp run verify:compose   # composes a Lo-Fi beat via the spec tools
npm --prefix daw-web run dev        # open http://localhost:5174, press ▶ for audio
```

> The repo-root app (`src/`, `server/`, `mcp-server/`, `client/`) remains the
> original Artraw Studio stack (producer tools, 19-plugin suite, APK). This
> `daw-mcp` + `daw-web` pair is the modular spec stack; run only one WS
> bridge on port 8765 at a time.
