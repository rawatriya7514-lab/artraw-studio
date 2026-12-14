# mcp-bridge + frontend — BandLab & FL Studio-inspired web DAW

A complete, runnable, **local-first** DAW controlled by MCP. Any terminal
coding agent (Codex, OpenCode, Claude Code) composes beats, melodies and
mixes programmatically; the browser DAW mirrors every change live over
WebSocket — no page reload. **Zero external paid APIs**: all sound is
built-in Web Audio synthesis (Tone.js PolySynth/FMSynth/MembraneSynth/
MetalSynth), so beats play out of the box.

- **`mcp-bridge/`** (this folder) — Node/TypeScript MCP server
  (`@modelcontextprotocol/sdk` + `ws`). stdio transport for terminal agents,
  Streamable HTTP/SSE on port **3001**, WebSocket bridge on
  **ws://localhost:8765**. In-memory `ProjectState` autosaves to
  `project.daw.json` on every mutation.
- **`../frontend`** — React + TypeScript + **Tailwind** + Tone.js + Zustand.
  FL-style Channel Rack (step sequencer) + Piano Roll, BandLab-style
  multi-track timeline + mixer, **`.mid` export** and **WAV bounce**
  (record the master bus in-browser → downloadable WAV).

## Launch (exact instructions)

```bash
# 0) Register with Codex (builds the bridge, then: codex mcp add daw-studio -- node …/mcp-bridge/dist/index.js)
bash setup_mcp.sh

# 1) MCP bridge + WebSocket bridge (terminal A)
npm --prefix mcp-bridge start          # HTTP :3001 + ws :8765

# 2) Web DAW (terminal B)
npm --prefix frontend install && npm --prefix frontend run dev
#   → http://localhost:5173 — press ▶ once to unlock audio
```

stdio mode (what Codex/OpenCode spawn): `node mcp-bridge/dist/index.js --stdio`

## Tools (stdio)

| Tool | What it does |
|---|---|
| `init_project` | New project: name, BPM, key/scale, time signature (resets channels/timeline) |
| `add_instrument` | Add Drum / 808 / Pluck / Lead / Pad / Keys channel (Tone synth voice) |
| `set_step_sequencer` | 16/32-step grids per channel, or `{kick,snare,hihat,perc}` in one call; velocity 0–127 |
| `insert_midi_notes` | pitch (name `"F#3"`/MIDI), step or startBeat, length or durationBeats, velocity |
| `place_timeline_block` | Timeline blocks on Intro/Verse/Chorus/Drop/Bridge/Outro bars |
| `mix_track` | volume, pan, filter cutoff, reverb, delay, mute, solo |
| `transport_control` | play / pause / stop + loop bar range |
| `set_bpm_and_key`, `daw_get_state` | bonus: tempo/key anytime, full state inspection |

Channels resolve by id or exact name; missing channels auto-create.
All parameters are strict Zod schemas.

## Compose your first track via prompt

With the server registered (`daw-studio`) and the DAW open, prompt your agent:

> "Compose a 4-bar Lo-Fi beat at 82 BPM in F# minor — init_project, drums
> with set_step_sequencer, a pluck melody with insert_midi_notes, arrange
> Intro→Verse→Drop→Outro with place_timeline_block, mix_track, then
> transport_control play."

Then use the header buttons: **Export .mid** (opens in FL Studio/BandLab/
any DAW) and **Bounce WAV** (records the master bus to a WAV download).

## Verify end-to-end (no browser)

```bash
npm --prefix mcp-bridge start &            # :3001 + ws :8765
npm --prefix mcp-bridge run verify:compose # init_project → … → transport_control play
```
