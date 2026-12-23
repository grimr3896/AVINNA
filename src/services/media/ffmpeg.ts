import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ClipAspectRatio, ClipCropPosition } from '../../shared/types.ts';

const execFileAsync = promisify(execFile);

export interface FfmpegCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  summary: string;
}

let cachedCapabilities: FfmpegCapabilities | null = null;

export function detectFfmpegCapabilities(forceRefresh = false): FfmpegCapabilities {
  if (cachedCapabilities && !forceRefresh) return cachedCapabilities;

  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  cachedCapabilities = {
    ffmpegAvailable,
    ffprobeAvailable,
    summary:
      ffmpegAvailable && ffprobeAvailable
        ? 'FFmpeg & FFprobe available for video inspection, trimming, aspect-ratio cropping, and subtitle burn-in.'
        : 'FFmpeg/FFprobe binary not detected in deployment runtime. Install ffmpeg to enable AI Clipper media processing.',
  };
  return cachedCapabilities;
}

export function isValidVideoMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.byteLength < 12) return false;
  if (mimeType === 'video/webm') {
    return (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    );
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    const atom = buffer.subarray(4, 8).toString('ascii');
    return atom === 'ftyp' || atom === 'moov' || atom === 'mdat' || atom === 'wide' || atom === 'free';
  }
  return false;
}

export interface VideoMetadataResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  hasAudio: boolean;
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 30;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 30;
}

export async function probeVideoMetadata(filePath: string): Promise<VideoMetadataResult> {
  const caps = detectFfmpegCapabilities();
  if (!caps.ffprobeAvailable) {
    throw new Error('FFprobe is not available in this deployment environment.');
  }

  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
  );

  const parsed = JSON.parse(stdout || '{}') as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream) {
    throw new Error('Uploaded file does not contain a readable video stream.');
  }
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const rawDuration = Number(parsed.format?.duration ?? videoStream.duration ?? 0);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration * 100) / 100 : 0;

  return {
    durationSec,
    width: Number(videoStream.width ?? 0) || 1280,
    height: Number(videoStream.height ?? 0) || 720,
    fps: parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    codec: videoStream.codec_name || 'unknown',
    hasAudio,
  };
}

function formatSrtTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function buildSrtContent(rawSubtitle: string, clipDurationSec: number): string {
  const trimmed = rawSubtitle.trim();
  // If user already supplied valid SRT timestamps, keep them cleanly
  if (/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(trimmed)) {
    return trimmed;
  }

  const lines = trimmed
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return '';
  const sliceDuration = Math.max(0.4, clipDurationSec / lines.length);

  return lines
    .map((line, index) => {
      const start = index * sliceDuration;
      const end = index === lines.length - 1 ? clipDurationSec : (index + 1) * sliceDuration;
      return `${index + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${line}\n`;
    })
    .join('\n');
}

function resolveTargetDimensions(aspectRatio: ClipAspectRatio): { width: number; height: number } | null {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 720, height: 720 };
    case '4:5':
      return { width: 720, height: 900 };
    case 'original':
    default:
      return null;
  }
}

function resolveCropOffsets(cropPosition: ClipCropPosition): { x: string; y: string } {
  switch (cropPosition) {
    case 'left':
      return { x: '0', y: '(ih-oh)/2' };
    case 'right':
      return { x: '(iw-ow)', y: '(ih-oh)/2' };
    case 'top':
      return { x: '(iw-ow)/2', y: '0' };
    case 'bottom':
      return { x: '(iw-ow)/2', y: '(ih-oh)' };
    case 'center':
    default:
      return { x: '(iw-ow)/2', y: '(ih-oh)/2' };
  }
}

export interface ProcessVideoClipInput {
  sourcePath: string;
  outputPath: string;
  startSec: number;
  endSec: number;
  aspectRatio: ClipAspectRatio;
  cropPosition: ClipCropPosition;
  subtitleText?: string;
}

export async function processVideoClip(input: ProcessVideoClipInput): Promise<{ fileSizeBytes: number }> {
  const caps = detectFfmpegCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    throw new Error('FFmpeg/FFprobe binaries are required in the runtime to export video clips.');
  }

  if (!Number.isFinite(input.startSec) || !Number.isFinite(input.endSec) || input.startSec < 0) {
    throw new Error('Invalid clip start/end timestamps.');
  }
  const duration = input.endSec - input.startSec;
  if (duration < 0.25) {
    throw new Error('Clip duration must be at least 0.25 seconds.');
  }

  const meta = await probeVideoMetadata(input.sourcePath);
  if (meta.durationSec > 0 && input.startSec >= meta.durationSec) {
    throw new Error('Clip start timestamp exceeds video duration.');
  }

  const filters: string[] = [];
  const target = resolveTargetDimensions(input.aspectRatio);
  if (target) {
    const offsets = resolveCropOffsets(input.cropPosition);
    filters.push(
      `scale=${target.width}:${target.height}:force_original_aspect_ratio=increase`,
      `crop=${target.width}:${target.height}:${offsets.x}:${offsets.y}`,
    );
  } else {
    filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }

  let tempSrtPath: string | null = null;
  try {
    const srtBody = input.subtitleText?.trim() ? buildSrtContent(input.subtitleText, duration) : '';
    if (srtBody) {
      tempSrtPath = path.join(os.tmpdir(), `avinna-sub-${crypto.randomUUID()}.srt`);
      fs.writeFileSync(tempSrtPath, srtBody, 'utf8');
      const escapedSrt = tempSrtPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      filters.push(`subtitles='${escapedSrt}'`);
    }

    const args: string[] = [
      '-ss',
      input.startSec.toFixed(3),
      '-i',
      input.sourcePath,
      '-t',
      duration.toFixed(3),
      '-vf',
      filters.join(','),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
    ];

    if (meta.hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '128k');
    } else {
      args.push('-an');
    }

    args.push('-movflags', '+faststart', '-y', input.outputPath);

    await execFileAsync('ffmpeg', args, { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });

    const stat = fs.statSync(input.outputPath);
    return { fileSizeBytes: stat.size };
  } finally {
    if (tempSrtPath && fs.existsSync(tempSrtPath)) {
      fs.unlinkSync(tempSrtPath);
    }
  }
}
