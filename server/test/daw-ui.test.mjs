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

test('complete mixer: console strips, insert slots, sends, stereo meters, master modes, automation', () => {
  const mixer = read('src/components/Mixer.jsx');
  for (const marker of [
    'StereoMeter', 'INSERT_SLOTS', 'setPreGain', 'togglePhase', 'setWidth',
    'setSend', 'toggleAutomation', 'recordAutomationPoint',
    'Mute All', 'Unmute All', 'Clear Solo', 'Center Pan', 'Unity 0 dB', 'Reset Mix',
    'Auto-Mix Vocals', 'MONO', 'DIM', 'LIM',
  ]) {
    assert.match(mixer, new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), marker);
  }

  const store = read('src/store/useDawStore.js');
  for (const action of [
    'setPreGain', 'togglePhase', 'setWidth', 'setSend',
    'toggleAutomation', 'recordAutomationPoint', 'clearAutomation',
    'muteAllTracks', 'unmuteAllTracks', 'clearAllSolos', 'centerAllPans', 'unityMix', 'resetMixer',
    'setMasterMono', 'setMasterDim', 'setLimiterOn',
  ]) {
    assert.match(store, new RegExp(`${action}:`), action);
  }
  // Console defaults keep legacy projects sounding identical.
  assert.match(store, /preGainDb: 0/);
  assert.match(store, /width: 100/);
  assert.match(store, /phaseInvert: false/);

  const fx = read('src/audio/fx.js');
  assert.match(fx, /dbToGain/);
  assert.match(fx, /getMeters/);
  assert.match(fx, /setAutomationGain/);

  const engine = read('src/audio/engine.js');
  assert.match(engine, /createMasterPost/);
  assert.match(engine, /automationValueAt/);
  assert.match(engine, /masterMeter/);
  // Legacy numeric level contract (QA scripts + TopBar) must survive.
  assert.match(engine, /levels\[id\] = chain\.getLevel\(\)/);
});

test('BandLab plugin suite: 19 native plugins wired through engine, store, producer and snapshot', () => {
  const catalog = read('src/lib/plugins.js');
  const keys = [
    'eq', 'gate', 'saturation', 'distortion', 'multiband', 'compressor', 'limiter',
    'chorus', 'flanger', 'phaser', 'tremolo', 'autopan', 'ringmod', 'wah', 'pitch',
    'bitcrush', 'imager', 'reverb', 'delay',
  ];
  for (const key of keys) assert.match(catalog, new RegExp(`key: '${key}'`), key);
  assert.match(catalog, /PLUGIN_CATALOG/);

  const fx = read('src/audio/fx.js');
  for (const node of ['gateShaper', 'phaserFilters', 'chorusDelayL', 'flangerDelay', 'pitchDelay', 'ringAmp', 'wahFilter', 'autopan', 'crushShaper', 'imagerSplitter', 'mbBranchLow', 'limiter']) {
    assert.match(fx, new RegExp(node), node);
  }
  assert.match(fx, /driveCurve|saturationCurve|gateCurve|crushCurve/);

  const store = read('src/store/useDawStore.js');
  for (const key of keys) assert.match(store, new RegExp(`${key}: \\{ on:`), `store default ${key}`);

  const actions = read('server/lib/actions.js');
  for (const key of keys) assert.match(actions, new RegExp(`'${key}'`), `server effect ${key}`);
  assert.match(actions, /EFFECT_PARAMS[\s\S]*bitcrush/);

  const snapshot = read('server/lib/snapshot.js');
  assert.match(snapshot, /bitcrush: \{ on: false/);
  assert.match(snapshot, /imager: \{ on: false, width: 100/);

  const knowledge = read('server/lib/producer/knowledge.js');
  assert.match(knowledge, /PLUGIN_PARAMS/);
  assert.match(knowledge, /chorus: \{ on: true/);
  assert.match(knowledge, /distortion: \{ on: true/);

  const rack = read('src/components/EffectsRack.jsx');
  assert.match(rack, /PLUGIN_CATALOG/);
  assert.match(rack, /PLUGIN_CATEGORIES/);
});
