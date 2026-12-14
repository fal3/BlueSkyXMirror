import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { log } from './utils.js';
import config from './config.js';

const execFileAsync = promisify(execFile);

function tmpPath(ext = '.jpg') {
  return path.join(os.tmpdir(), `bsky-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
}

export async function downloadFile(url, ext = '.jpg') {
  const outPath = tmpPath(ext);
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${url}`);
  await pipeline(res.body, createWriteStream(outPath));
  return outPath;
}

export async function watermarkImage(inputPath) {
  if (!config.watermarkEnabled) return inputPath;
  const outFile = inputPath.replace(/(\.\w+)$/, '-wm$1');
  const escaped = config.watermarkText.replace(/'/g, "'\\''");
  await execFileAsync('ffmpeg', [
    '-y', '-i', inputPath,
    '-vf', `drawtext=text='${escaped}':fontsize=16:fontcolor=white:borderw=1:bordercolor=black@0.7:x=10:y=h-30`,
    outFile,
  ], { timeout: 30_000 });
  return outFile;
}

export async function downloadAndWatermarkVideo(playlistUrl) {
  const outFile = tmpPath('.mp4');
  log('Downloading + watermarking video...');
  const args = ['-y', '-i', playlistUrl];
  if (config.watermarkEnabled) {
    const escaped = config.watermarkText.replace(/'/g, "'\\''");
    args.push('-vf', `drawtext=text='${escaped}':fontsize=20:fontcolor=white:borderw=2:bordercolor=black@0.7:x=20:y=h-40`);
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-c:a', 'aac', '-movflags', '+faststart', outFile);
  await execFileAsync('ffmpeg', args, { timeout: 300_000 });
  const stat = await fs.stat(outFile);
  log(`Video ready: ${(stat.size / 1024 / 1024).toFixed(1)}MB`);
  return outFile;
}

export async function cleanupFiles(files) {
  for (const f of files) await fs.unlink(f).catch(() => {});
}

export function extractImages(record, did) {
  const images = [];
  const embed = record.embed;
  if (!embed) return images;
  let imageArray = null;
  if (embed.$type === 'app.bsky.embed.images' && embed.images) imageArray = embed.images;
  else if (embed.$type === 'app.bsky.embed.recordWithMedia' && embed.media?.$type === 'app.bsky.embed.images') imageArray = embed.media.images;
  if (imageArray) {
    for (const img of imageArray) {
      const ref = img.image?.ref?.$link || img.image?.ref;
      if (ref) {
        images.push({ url: `https://cdn.bsky.app/img/feed_fullsize/plain/${did}/${ref}@jpeg`, alt: img.alt || '' });
      }
    }
  }
  return images;
}

export function extractVideo(record, did) {
  const embed = record.embed;
  if (!embed) return null;
  let videoRef = null;
  if (embed.$type === 'app.bsky.embed.video') videoRef = embed.video?.ref?.$link || embed.video?.ref;
  else if (embed.$type === 'app.bsky.embed.recordWithMedia' && embed.media?.$type === 'app.bsky.embed.video') videoRef = embed.media.video?.ref?.$link || embed.media.video?.ref;
  if (videoRef) return `https://video.bsky.app/watch/${encodeURIComponent(did)}/${videoRef}/playlist.m3u8`;
  return null;
}
