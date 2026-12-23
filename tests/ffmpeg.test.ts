import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachAvinnaErrorHandler, createAvinnaApp } from '../src/server/app.ts';
import { resetStoreForTesting } from '../src/server/db/index.ts';
import { clearIdempotencyCacheForTesting } from '../src/server/middleware/idempotency.ts';
import { detectFfmpegCapabilities, probeVideoMetadata } from '../src/services/media/ffmpeg.ts';

const SAVED_ENV = {
  AVINNA_DATA_DIR: process.env.AVINNA_DATA_DIR,
  NODE_ENV: process.env.NODE_ENV,
};

let tempDir = '';

function buildTestApp() {
  const app = createAvinnaApp({ enableRateLimiter: false });
  attachAvinnaErrorHandler(app);
  return app;
}

describe('AVINNA AI Clipper Real FFmpeg Processing Pipeline Tests', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avinna-ffmpeg-test-'));
    process.env.AVINNA_DATA_DIR = tempDir;
    process.env.NODE_ENV = 'test';
    resetStoreForTesting();
    clearIdempotencyCacheForTesting();
  });

  afterEach(() => {
    resetStoreForTesting();
    clearIdempotencyCacheForTesting();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  afterAll(() => {
    for (const [key, val] of Object.entries(SAVED_ENV)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
    resetStoreForTesting();
  });

  it('rejects non-video spoofed magic bytes with 400 INVALID_VIDEO_BYTES', async () => {
    const app = buildTestApp();
    const fakeBuffer = Buffer.from('not-a-real-mp4-video-payload-at-all');

    const res = await request(app)
      .post('/api/clipper/jobs/upload')
      .set('Content-Type', 'video/mp4')
      .set('x-clipper-filename', 'spoof.mp4')
      .send(fakeBuffer);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_VIDEO_BYTES');
  });

  it('uploads real MP4 video, probes duration/dimensions, trims & crops 9:16 with SRT subtitles via FFmpeg, and streams output', async () => {
    const caps = await detectFfmpegCapabilities();
    if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
      // Skip only if environment lacks FFmpeg binary
      return;
    }

    const app = buildTestApp();
    const samplePath = path.join(tempDir, 'sample-testsrc.mp4');

    // Create genuine 2-second 320x240 MP4 test source video via FFmpeg
    execFileSync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=2:size=320x240:rate=15',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      samplePath,
    ]);

    const mp4Bytes = fs.readFileSync(samplePath);

    // 1. Upload raw MP4 binary
    const uploadRes = await request(app)
      .post('/api/clipper/jobs/upload')
      .set('Content-Type', 'video/mp4')
      .set('x-clipper-filename', 'sample-testsrc.mp4')
      .set('x-clipper-title', 'Real FFmpeg Sample')
      .send(mp4Bytes);

    expect(uploadRes.status).toBe(201);
    const job = uploadRes.body.job;
    expect(job.sourceWidth).toBe(320);
    expect(job.sourceHeight).toBe(240);
    expect(job.sourceDurationSec).toBeGreaterThan(1.5);
    expect(job.sourcePublicUrl).toContain('/api/assets/');

    // 2. Process trim (0 -> 1.2s) + vertical 9:16 crop + subtitle burn-in via FFmpeg
    const exportRes = await request(app)
      .post(`/api/clipper/jobs/${job.id}/clips`)
      .send({
        name: 'Vertical Reel 9x16',
        startSec: 0,
        endSec: 1.2,
        aspectRatio: '9:16',
        cropPosition: 'center',
        subtitleText: 'AVINNA Clipper Test',
      });

    expect(exportRes.status).toBe(201);
    const clip = exportRes.body.clip;
    expect(clip.exportStatus).toBe('completed');
    expect(clip.fileSizeBytes).toBeGreaterThan(500);
    expect(clip.outputPublicUrl).toContain('/api/assets/');

    // 3. Verify exported MP4 asset streams properly via GET and Range request
    const assetRes = await request(app)
      .get(clip.outputPublicUrl)
      .set('Range', 'bytes=0-127');
    expect(assetRes.status).toBe(206);
    expect(assetRes.headers['content-type']).toContain('video/mp4');
    expect(assetRes.headers['accept-ranges']).toBe('bytes');

    // 4. Probe exported file directly on disk to confirm real 9:16 (720x1280) dimensions & trimmed duration
    const diskExportPath = path.join(tempDir, 'uploads', clip.outputStoragePath);
    expect(fs.existsSync(diskExportPath)).toBe(true);
    const exportedMeta = await probeVideoMetadata(diskExportPath);
    expect(exportedMeta.width).toBe(720);
    expect(exportedMeta.height).toBe(1280);
    expect(exportedMeta.durationSec).toBeLessThanOrEqual(1.6);

    // 5. Delete clip & verify cleanup
    const delClipRes = await request(app).delete(`/api/clipper/jobs/${job.id}/clips/${clip.id}`);
    expect(delClipRes.status).toBe(200);
    expect(delClipRes.body.job.clips).toHaveLength(0);
    expect(fs.existsSync(diskExportPath)).toBe(false);

    // 6. Delete job
    const delJobRes = await request(app).delete(`/api/clipper/jobs/${job.id}`);
    expect(delJobRes.status).toBe(200);
  });
});
