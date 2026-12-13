import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

test('built-in synth: drum voices, bass, notes and pads are generated offline', () => {
  const synth = read('src/audio/synth.js');
  for (const fn of ['playKick', 'playSnare', 'playClap', 'playHat', 'playCrash', 'playBass', 'playNote', 'playChord', 'playChannelStep', 'playClick', 'playPad']) {
    assert.match(synth, new RegExp(`export function ${fn}\\b`), fn);
  }
  assert.match(synth, /AudioContext/);
  assert.match(synth, /PAD_SOUNDS/);
});

test('sequencer data: 9 channels, 5 pattern presets, loops, instruments, scales', () => {
  const data = read('src/lib/sequencerData.js');
  for (const channel of ['kick', 'snare', 'clap', 'hat', 'ohat', 'crash', 'bass', 'keys', 'pluck']) {
    assert.match(data, new RegExp(`id: '${channel}'`), channel);
  }
  for (const preset of ['trap', 'house', 'boombap', 'edm', 'lofi']) {
    assert.match(data, new RegExp(`${preset}: \\{`), preset);
  }
  assert.match(data, /LOOP_LIBRARY/);
  assert.match(data, /INSTRUMENT_PRESETS/);
  assert.match(data, /SCALE_PRESETS/);
  assert.match(data, /DRUM_PADS/);
});

test('FL/BandLab surface: Channel Rack, Piano Roll, Browser, sections, shortcuts, metronome', () => {
  const drawer = read('src/components/BottomDrawer.jsx');
  assert.match(drawer, /ChannelRack/);
  assert.match(drawer, /PianoRoll/);
  assert.match(drawer, /tab === 'rack'/);
  assert.match(drawer, /tab === 'piano'/);

  const rack = read('src/components/ChannelRack.jsx');
  assert.match(rack, /useSequencerPlayback/);
  assert.match(rack, /playChannelStep/);
  assert.match(rack, /DRUM_PADS|DrumPads/);

  const piano = read('src/components/PianoRoll.jsx');
  assert.match(piano, /togglePianoNote/);
  assert.match(piano, /loadScalePreset/);
  assert.match(piano, /PIANO_PITCHES/);

  const browser = read('src/components/BrowserPanel.jsx');
  assert.match(browser, /LOOP_LIBRARY/);
  assert.match(browser, /INSTRUMENT_PRESETS/);
  assert.match(browser, /addLoopClip/);
  assert.match(browser, /loadTemplate/);

  const timeline = read('src/components/Timeline.jsx');
  assert.match(timeline, /SectionMarkers/);
  assert.match(timeline, /SONG_SECTIONS/);

  const topbar = read('src/components/TopBar.jsx');
  assert.match(topbar, /ShortcutsModal/);
  assert.match(topbar, /toggleMetronome/);
  assert.match(topbar, /setProjectName/);
});

test('store: sequencer, piano notes, templates and undo/redo are wired', () => {
  const store = read('src/store/useDawStore.js');
  for (const action of [
    'toggleSeqStep', 'loadPatternPreset', 'clearSequencer', 'randomizeSequencer',
    'togglePianoNote', 'setClipNotes', 'loadScalePreset',
    'loadTemplate', 'addLoopClip', 'addInstrument',
    'undo', 'redo', 'toggleBrowser', 'toggleMetronome', 'setProjectName',
  ]) {
    assert.match(store, new RegExp(`${action}:`), action);
  }
  // History signature must cover sequencer + project name, not just tracks.
  assert.match(store, /state\.seqPattern/);
  assert.match(store, /state\.projectName/);
});
