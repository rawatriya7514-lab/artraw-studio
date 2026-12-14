#!/usr/bin/env bash
# setup_mcp.sh — build the daw-studio MCP bridge and register it with Codex.
#
# Usage:  bash setup_mcp.sh
# Effect: builds mcp-bridge/dist (if needed), then runs
#           codex mcp add daw-studio -- node /absolute/path/to/mcp-bridge/dist/index.js
#         so Codex (stdio transport) can drive the BandLab + FL web DAW.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRIDGE="$ROOT/mcp-bridge"
ENTRY="$BRIDGE/dist/index.js"

echo "[setup] daw-studio MCP bridge"
echo "[setup] bridge entry: $ENTRY"

if [ ! -f "$ENTRY" ]; then
  echo "[setup] dist/index.js missing — installing + building mcp-bridge…"
  (cd "$BRIDGE" && npm install --silent && npm run build)
fi
echo "[setup] bridge built ✓"

if command -v codex >/dev/null 2>&1; then
  codex mcp add daw-studio -- node "$ENTRY"
  echo "[setup] registered 'daw-studio' with Codex ✓"
else
  echo "[setup] 'codex' CLI not found on PATH — register manually with:"
  echo "  codex mcp add daw-studio -- node $ENTRY"
  echo "[setup] or add this to ~/.codex/config.toml:"
  printf '\n[mcp_servers.daw-studio]\ncommand = "node"\nargs = ["%s"]\n' "$ENTRY"
fi

cat <<EOF

[setup] Next — launch the DAW (two terminals):
  1) MCP bridge + WebSocket:   npm --prefix "$ROOT/mcp-bridge" start
  2) Web frontend:             npm --prefix "$ROOT/frontend" install && npm --prefix "$ROOT/frontend" run dev
     → http://localhost:5173  (press ▶ once to unlock audio)

[setup] Then prompt your agent (Codex/OpenCode/Claude with the daw-studio MCP server):
  "Compose a 4-bar Lo-Fi beat at 82 BPM in F# minor: init_project, add drums with
   set_step_sequencer, insert_midi_notes for a pluck melody, place_timeline_block
   Intro→Verse→Drop→Outro, mix_track, then transport_control play."
EOF
