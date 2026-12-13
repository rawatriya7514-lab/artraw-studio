# DAW Studio - BandLab-Inspired Digital Audio Workstation

A modern, responsive, dark-mode DAW frontend built with React, Tailwind CSS, and Lucide icons. Inspired by BandLab's interface and workflow.

## Features

### 🎛️ Transport Bar
- Play, Pause, Stop, Record, Loop controls
- BPM counter with +/- buttons and direct input
- Time Signature selector (4/4, 3/4, 6/8, 5/4, 7/8)
- Master Volume slider with dB display
- Digital Timecode display (Bars:Beats:Ticks)
- Follow playhead toggle

### 🎵 Multi-Track Timeline
- Unlimited audio/MIDI/Instrument tracks
- Track headers with:
  - Track name (editable)
  - Mute (M), Solo (S), Arm Record (R), Input Monitoring (I)
  - Volume fader with dB readout
  - Pan knob with visual indicator
  - Color-coded track strips
  - Level meters
- Drag-to-reorder tracks
- Collapsible track list

### 📊 Waveform Canvas
- Visual audio waveform rendering
- Drag clips to move (with grid snapping)
- Trim clip edges (left/right handles)
- Split clips at playhead (double-click)
- Duplicate clips (Ctrl+D)
- Delete clips (Delete/Backspace)
- Fade in/out handles
- Gain badges
- Selection rectangle for multi-select

### 🎚️ Bottom Drawer (Mixer & Effects)
**Mixer View:**
- Vertical channel strips for each track
- Volume faders with dB scaling
- Pan knobs
- Mute/Solo/Arm buttons
- Real-time level meters with peak hold
- Send levels
- Collapsible effect slots per channel

**Effects Rack:**
- 7 built-in effect types:
  - **EQ** - 7-band parametric
  - **Compressor** - Threshold, Ratio, Attack, Release, Knee, Makeup
  - **Reverb** - Room Size, Decay, Wet/Dry, Pre-Delay, Damping
  - **Delay** - Time, Feedback, Wet/Dry, Filter
  - **Gate** - Threshold, Ratio, Attack, Release, Hold
  - **Saturation** - Drive, Mix, Tone
  - **Limiter** - Ceiling, Release
- Drag to reorder effects
- Enable/disable per effect
- Real-time parameter controls

### 🤖 AI Agent Sidebar
- Chat interface with message history
- File upload (drag & drop or click)
- Quick action chips:
  - Auto-Mix Vocals
  - Match BPM
  - Add Reverb
  - Remove Noise
  - Time Align
  - Generate MIDI
- Context-aware (shows selected track)
- Copy assistant responses
- Voice input placeholder

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play/Pause |
| `Enter` | Stop |
| `R` | Record |
| `L` | Toggle Loop |
| `M` | Mute selected track |
| `S` | Solo selected track |
| `Delete` / `Backspace` | Delete selected clips |
| `Ctrl+D` | Duplicate selected clips |
| `Ctrl+Z` | Undo (planned) |
| `Ctrl+Shift+Z` | Redo (planned) |
| `Ctrl++` / `Ctrl+-` | Zoom in/out |
| `Escape` | Deselect all |
| `[` / `]` | Previous/Next bar |

## Tech Stack

- **React 18** - UI framework
- **TypeScript** - Type safety
- **Tailwind CSS** - Styling
- **Lucide React** - Icons
- **Zustand** - State management
- **Vite** - Build tool
- **Web Audio API** - Audio processing (planned)

## Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## Project Structure

```
src/
├── components/
│   ├── TransportBar.tsx      # Top transport controls
│   ├── TrackHeader.tsx       # Track header with controls
│   ├── TimelineGrid.tsx      # Main timeline with waveforms
│   ├── BottomDrawer.tsx      # Mixer & Effects rack
│   └── AISidebar.tsx         # AI Assistant chat
├── hooks/
│   └── useDawStore.ts        # Zustand store (all state)
├── utils/
│   ├── time.ts               # Time/beat calculations
│   └── waveform.ts           # Waveform generation
├── types/
│   └── daw.ts                # TypeScript interfaces
├── App.tsx                   # Main app component
├── main.tsx                  # Entry point
└── index.css                 # Tailwind + custom styles
```

## State Management

All state is managed through a single Zustand store (`useDawStore`) with:
- Project, tracks, clips
- Transport state
- Grid/view settings
- Mixer channels & effects
- AI chat messages
- Audio buffers
- UI state (drawer sizes, sidebar)
- Undo/redo history (50 steps)

## Customization

### Colors
Edit `tailwind.config.js` to customize the color palette:
```js
colors: {
  daw: {
    primary: '#00d4aa',    // Main accent (teal)
    accent: '#ff6b4a',     // Record/alert (orange-red)
    bg: '#0d0d0d',         // Background
    surface: '#1a1a1a',    // Panel backgrounds
    // ... more colors
  }
}
```

### Track Colors
Modify `TRACK_COLORS` array in `useDawStore.ts`

### Effects
Add new effect types in `BottomDrawer.tsx`:
1. Add to `effectParams` object
2. Add icon to `effectIcons`
3. Add color to `effectColors`
4. Add to `availableEffects` array

## Planned Features

- [ ] Web Audio API integration for real playback
- [ ] Audio file import with waveform analysis
- [ ] MIDI input/output support
- [ ] Automation lanes
- [ ] Plugin format support (VST/AU via WebAssembly)
- [ ] Project save/load (JSON)
- [ ] Collaboration (WebRTC)
- [ ] More AI actions
- [ ] Theme editor
- [ ] Mobile responsive layout

## License

MIT License - Feel free to use and modify for your projects.

## Credits

- Inspired by [BandLab](https://www.bandlab.com/)
- Icons by [Lucide](https://lucide.dev/)
- Built with [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/), [Zustand](https://github.com/pmndrs/zustand)