import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { analyzeAudioFile } from '../lib/analysis.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  assertAudioExtension,
  assertAudioMagic,
  mediaUrl,
  probeAudio,
  readJson,
  removeQuietly,
  safeOriginalName,
  writeJsonAtomic,
} from '../lib/files.js';
import { rateLimit } from '../lib/rateLimit.js';

const UPLOAD_FIELD = 'file';

function uploader(config) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, done) => done(null, config.uploadsDir),
      filename: (_req, file, done) => {
        const ext = path.extname(file.originalname).toLowerCase();
        done(null, `${Date.now().toString(36)}-${crypto.randomUUID()}${ext}`);
      },
    }),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, done) => {
      try {
        assertAudioExtension(file.originalname, file.mimetype);
        done(null, true);
      } catch (error) {
        done(error);
      }
    },
  });
}

const asBool = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

export function audioRouter(config) {
  const router = express.Router();
  const upload = uploader(config);
  const limiter = rateLimit({
    windowMs: 60_000,
    max: config.uploadRateLimit,
    name: 'uploads',
  });

  router.post('/upload', limiter, upload.single(UPLOAD_FIELD), async (req, res, next) => {
    if (!req.file) throw badRequest(`Attach an audio file in the "${UPLOAD_FIELD}" field.`);
    const filePath = req.file.path;

    try {
      const kind = req.body.kind === 'vocal' ? 'vocal' : 'instrumental';
      const type = await assertAudioMagic(filePath, req.file.originalname);
      const metadata = await probeAudio(filePath, config);
      const analyze = asBool(req.body.analyze, kind === 'instrumental');

      let analysis = null;
      let analysisError = null;
      if (analyze) {
        try {
          analysis = await analyzeAudioFile(filePath, config, metadata);
        } catch (error) {
          analysisError = error.message || 'Audio analysis failed.';
        }
      }

      const id = path.basename(req.file.filename, path.extname(req.file.filename));
      const originalName = safeOriginalName(req.file.originalname);
      const relativeUrl = `/media/${req.file.filename}`;
      const record = {
        id,
        kind,
        originalName,
        storedName: req.file.filename,
        path: relativeUrl,
        url: mediaUrl(req, req.file.filename, config),
        size: req.file.size,
        format: type,
        metadata,
        analysis,
        analysisError,
        uploadedAt: new Date().toISOString(),
      };

      await writeJsonAtomic(path.join(config.audioMetaDir, `${id}.json`), record);
      res.status(201).json(record);
    } catch (error) {
      await removeQuietly(filePath);
      throw error;
    }
  });

  router.get('/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^[a-z0-9-]{6,80}$/.test(id)) throw badRequest('Invalid audio id.');
    let record;
    try {
      record = await readJson(path.join(config.audioMetaDir, `${id}.json`));
    } catch (error) {
      if (error.code === 'ENOENT') throw notFound('Audio upload not found.');
      throw error;
    }
    const stored = path.join(config.uploadsDir, record.storedName);
    await fs.access(stored).catch(() => {
      throw notFound('Audio file no longer exists.');
    });
    res.json({ ...record, url: mediaUrl(req, record.storedName, config) });
  });

  return router;
}
