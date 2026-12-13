import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { badRequest, unsupportedMedia } from './errors.js';

const execFileAsync = promisify(execFile);

export const ALLOWED_EXTENSIONS = ['.wav', '.mp3', '.ogg', '.oga'];
export const MAX_ANALYSIS_BYTES = 512 * 1024 * 1024;

const EXTENSION_BY_TYPE = {
  wav: ['.wav'],
  mp3: ['.mp3'],
  ogg: ['.ogg', '.oga'],
};

export const newId = (prefix) => `${prefix}-${crypto.randomUUID()}`;

/** Reads just enough bytes to identify the container by its magic number. */
export async function detectAudioType(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead < 4) return null;

    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') {
      return 'wav';
    }
    if (buffer.toString('ascii', 0, 4) === 'OggS') return 'ogg';
    if (buffer.toString('ascii', 0, 3) === 'ID3') return 'mp3';
    if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'mp3';
    return null;
  } finally {
    await handle.close();
  }
}

/** Cheap pre-save check: extension and declared MIME type. */
export function assertAudioExtension(originalName = '', mimetype = '') {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw unsupportedMedia(
      `Unsupported file extension "${ext || 'none'}". Upload WAV, MP3 or OGG audio.`,
      { allowed: ALLOWED_EXTENSIONS },
    );
  }
  const declared = String(mimetype || '').toLowerCase();
  const knownAudio =
    !declared ||
    declared.startsWith('audio/') ||
    declared === 'application/ogg' ||
    declared === 'application/octet-stream';
  if (!knownAudio) {
    throw unsupportedMedia(`Unsupported content type "${declared}".`, { allowed: ALLOWED_EXTENSIONS });
  }
  return ext;
}

/** Post-save check: the bytes must match WAV, MP3 or OGG, and match the extension. */
export async function assertAudioMagic(filePath, originalName) {
  const type = await detectAudioType(filePath);
  if (!type) {
    throw unsupportedMedia('File contents are not a valid WAV, MP3 or OGG stream.', {
      allowed: ALLOWED_EXTENSIONS,
    });
  }
  const ext = path.extname(originalName).toLowerCase();
  if (!EXTENSION_BY_TYPE[type].includes(ext)) {
    throw unsupportedMedia(`File extension "${ext}" does not match its ${type.toUpperCase()} contents.`);
  }
  return type;
}

export function safeOriginalName(name = '') {
  const withoutPath = String(name).split(/[\\/]/).pop() || 'audio';
  const cleaned = withoutPath
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return cleaned || 'audio';
}

/** ffprobe metadata. Works for every container ffmpeg can demux. */
export async function probeAudio(filePath, config) {
  let stdout;
  try {
    ({ stdout } = await execFileAsync(
      config.ffprobePath,
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { timeout: 25000, maxBuffer: 4 * 1024 * 1024 },
    ));
  } catch (error) {
    throw unsupportedMedia('ffprobe could not read this audio file.', {
      reason: error?.stderr?.toString().slice(0, 300) || error.message,
    });
  }

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw unsupportedMedia('Audio metadata could not be parsed.');
  }

  const stream = (parsed.streams || []).find((item) => item.codec_type === 'audio');
  if (!stream) throw unsupportedMedia('The file has no audio stream.');

  const duration = Number(parsed.format?.duration ?? stream.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw unsupportedMedia('The audio stream has no usable duration.');
  }

  return {
    duration: Math.round(duration * 1000) / 1000,
    sampleRate: Number(stream.sample_rate) || 0,
    channels: Number(stream.channels) || 0,
    channelLayout: stream.channel_layout || '',
    codec: stream.codec_name || '',
    bitrate: Number(parsed.format?.bit_rate || stream.bit_rate) || 0,
    format: parsed.format?.format_name || '',
  };
}

export function mediaUrl(req, filename, config) {
  const base = config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
  return `${base}/media/${encodeURIComponent(filename)}`;
}

export async function writeJsonAtomic(filePath, value) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(tmp, filePath);
}

export async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

export async function removeQuietly(filePath) {
  if (!filePath) return;
  await fs.rm(filePath, { force: true }).catch(() => {});
}

export async function ensureDirs(config) {
  await Promise.all([
    fs.mkdir(config.uploadsDir, { recursive: true }),
    fs.mkdir(config.audioMetaDir, { recursive: true }),
    fs.mkdir(config.projectsDir, { recursive: true }),
    fs.mkdir(config.tmpDir, { recursive: true }),
  ]);
}
