import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = path.join(ROOT, '.shots');
const URL = 'http://127.0.0.1:4173';

fs.mkdirSync(SHOTS, { recursive: true });

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeWav(filePath, seconds = 1, frequency = 440, sampleRate = 44100) {
  const samples = Math.floor(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    const envelope = Math.min(1, i / 400) * Math.min(1, (samples - i) / 4000);
    const value = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 0.55 * envelope;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buffer);
}

const wavPath = path.join(SHOTS, 'test-tone.wav');
makeWav(wavPath);

const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/data/data/com.termux/files/usr/bin/chromium-browser',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});
page.on('requestfailed', (request) => {
  const url = request.url();
  if (!url.includes('fonts.googleapis') && !url.includes('fonts.gstatic')) {
    errors.push(`requestfailed: ${url} (${request.failure()?.errorText})`);
  }
});

const clickByText = async (text) => {
  const clicked = await page.evaluate((needle) => {
    const button = [...document.querySelectorAll('button')].find((item) =>
      item.textContent.toLowerCase().includes(needle.toLowerCase()),
    );
    if (!button) return false;
    button.click();
    return true;
  }, text);
  if (!clicked) throw new Error(`Button not found: ${text}`);
};

const clickByLabel = async (label) => {
  await page.click(`[aria-label="${label}"]`);
};

const clipCount = () => page.$$eval('[data-clip-id]', (nodes) => nodes.length);
const trackCount = () => page.$$eval('[aria-label$=" track"]', (nodes) => nodes.length);
const timecode = () =>
  page.$eval('[role="timer"]', (node) => node.textContent.replace(/\s+/g, ' ').trim());

try {
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await delay(500);
  await page.screenshot({ path: path.join(SHOTS, 'qa-01-desktop.png') });

  // AI sidebar
  await clickByLabel('Toggle AI co-producer');
  await delay(500);
  await clickByText('Auto-Mix Vocals');
  await delay(1200);
  await page.screenshot({ path: path.join(SHOTS, 'qa-02-ai-actions.png') });
  await clickByLabel('Close AI panel');
  await delay(450);

  // FX rack
  await clickByText('FX Rack');
  await delay(450);
  await page.screenshot({ path: path.join(SHOTS, 'qa-03-fx-rack.png') });

  // Back to mixer, add-track menu
  await clickByText('Mixer');
  await delay(250);
  await clickByText('Add track');
  await delay(300);
  await page.screenshot({ path: path.join(SHOTS, 'qa-04-add-track.png') });
  await page.keyboard.press('Escape');

  // Split a clip at the playhead
  const clipsBefore = await clipCount();
  await page.click('[data-clip-id="clip-vox-1"]', { offset: { x: 40, y: 40 } });
  await page.keyboard.press('KeyS');
  await delay(350);
  const clipsAfter = await clipCount();

  // Transport
  await clickByLabel('Return to start (Home)');
  const beforePlay = await timecode();
  await page.keyboard.press('Space');
  await delay(900);
  const whilePlaying = await timecode();
  await page.screenshot({ path: path.join(SHOTS, 'qa-05-playing.png') });
  await page.keyboard.press('Space');

  // Upload a real WAV through the AI panel
  const tracksBefore = await trackCount();
  const clipsBeforeImport = await clipCount();
  await clickByLabel('Toggle AI co-producer');
  await delay(300);
  const fileInput = await page.$('input[type="file"]');
  await fileInput.uploadFile(wavPath);
  await page.waitForFunction(
    () => document.body.innerText.includes('Stems imported'),
    { timeout: 15000 },
  );
  await delay(500);
  const tracksAfter = await trackCount();
  const clipsAfterImport = await clipCount();
  const importedText = await page.evaluate(() => document.body.innerText);
  await page.screenshot({ path: path.join(SHOTS, 'qa-06-import.png') });

  // Audio engine: real graph, levels, mute, bounce
  const engineInfo = await page.evaluate(() => window.cadence.snapshot());
  const audio = await page.evaluate(async () => {
    const { store, engine } = window.cadence;
    const clip = [...store.getState().clips].reverse().find((item) => item.bufferId);
    store.getState().seek(clip.start);
    await engine.play(clip.start);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const levels = engine.getLevels();
    engine.pause();
    return {
      clipId: clip.id,
      trackId: clip.trackId,
      maxTrackLevel: Math.max(0, ...Object.values(levels.tracks)),
      masterLevel: levels.master,
    };
  });
  const muted = await page.evaluate(async ({ trackId, clipId }) => {
    const { store, engine } = window.cadence;
    const clip = store.getState().clips.find((item) => item.id === clipId);
    store.getState().toggleMute(trackId);
    store.getState().seek(clip.start);
    await engine.play(clip.start);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const levels = engine.getLevels();
    engine.pause();
    store.getState().toggleMute(trackId);
    return { level: levels.tracks[trackId] ?? 0 };
  }, audio);
  const mix = await page.evaluate(async () => {
    const result = await window.cadence.exportMix({ bitDepth: 24, pitchLock: true, sampleRate: 48000 });
    return {
      duration: result.duration,
      clips: result.clipsRendered,
      peak: result.peak,
      wavBytes: result.wav.byteLength,
      sampleRate: result.sampleRate,
    };
  });

  // Engine panel + microphone capture
  await clickByText('Engine');
  await delay(450);
  await page.screenshot({ path: path.join(SHOTS, 'qa-11-engine.png') });
  await clickByLabel('Start microphone recording');
  await delay(1300);
  await page.screenshot({ path: path.join(SHOTS, 'qa-12-recording.png') });
  await clickByLabel('Stop microphone recording');
  await delay(1000);
  const take = await page.evaluate(() => {
    const state = window.cadence.store.getState();
    const clip = state.clips.filter((item) => item.bufferId).slice(-1)[0];
    const meta = clip ? window.cadence.engine.buffers.get(clip.bufferId) : null;
    let peak = 0;
    if (meta?.buffer) {
      const data = meta.buffer.getChannelData(0);
      for (const value of data) peak = Math.max(peak, Math.abs(value));
    }
    return {
      name: state.lastTake?.name,
      duration: state.lastTake?.duration,
      size: state.lastTake?.size,
      tracks: state.tracks.length,
      clips: state.clips.filter((item) => item.bufferId).length,
      engineBuffers: window.cadence.snapshot().buffers,
      playing: state.transport.playing,
      recording: state.transport.recording,
      peak,
    };
  });
  await page.screenshot({ path: path.join(SHOTS, 'qa-13-take.png') });

  // Mobile
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: 'networkidle0' });
  await delay(500);
  await page.screenshot({ path: path.join(SHOTS, 'qa-07-mobile.png') });
  await clickByLabel('Toggle AI co-producer');
  await delay(500);
  await page.screenshot({ path: path.join(SHOTS, 'qa-08-mobile-ai.png') });
  await clickByLabel('Close AI panel');
  await delay(400);
  await clickByText('FX Rack');
  await delay(450);
  await page.screenshot({ path: path.join(SHOTS, 'qa-09-mobile-fx.png') });
  await clickByText('Add track');
  await delay(350);
  await page.screenshot({ path: path.join(SHOTS, 'qa-10-mobile-menu.png') });

  const metrics = await page.evaluate(() => ({
    bodyScrollWidth: document.body.scrollWidth,
    viewport: window.innerWidth,
    topbarWidth: document.querySelector('header')?.getBoundingClientRect().width ?? null,
  }));

  console.log(
    JSON.stringify(
      {
        clipsBefore,
        clipsAfter,
        splitWorked: clipsAfter === clipsBefore + 1,
        beforePlay,
        whilePlaying,
        transportAdvanced: beforePlay !== whilePlaying,
        tracksBefore,
        tracksAfter,
        importAddedTrack: tracksAfter === tracksBefore + 1,
        clipsBeforeImport,
        clipsAfterImport,
        importAddedClip: clipsAfterImport === clipsBeforeImport + 1,
        importDecoded: importedText.toLowerCase().includes('waveform decoded'),
        engineReady: engineInfo.ready && engineInfo.contextState === 'running',
        importRegistered: engineInfo.clipsWithAudio >= 1,
        playbackLevel: Number(audio.maxTrackLevel.toFixed(3)),
        levelsWorked: audio.maxTrackLevel > 0.02,
        muteLevel: Number(muted.level.toFixed(3)),
        muteWorked: muted.level < Math.max(0.01, audio.maxTrackLevel * 0.25),
        bounce: {
          clips: mix.clips,
          peak: Number(mix.peak.toFixed(3)),
          seconds: Number(mix.duration.toFixed(2)),
          megabytes: Number((mix.wavBytes / 1024 / 1024).toFixed(2)),
          sampleRate: mix.sampleRate,
        },
        bounceWorked: mix.peak > 0.02 && mix.clips >= 1 && mix.wavBytes > 10000,
        take,
        takeCaptured: Boolean(take.size > 44 && take.duration > 0.2 && take.peak > 0.01),
        metrics,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
