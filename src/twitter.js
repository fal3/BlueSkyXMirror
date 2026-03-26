import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { log } from './utils.js';
import config from './config.js';

const execFileAsync = promisify(execFile);

/**
 * Execute an xurl command and return parsed JSON response.
 */
async function xurl(args) {
  const fullArgs = [...args, '--app', config.xurlApp];
  log(`xurl ${fullArgs.join(' ').slice(0, 200)}`);
  const { stdout } = await execFileAsync('xurl', fullArgs, { timeout: 120_000 });
  return JSON.parse(stdout);
}

/**
 * Post a tweet, optionally as a reply and/or with media.
 */
export async function postToX(text, { mediaIds = [], replyToId = null } = {}) {
  if (replyToId) {
    const args = ['reply', replyToId, text];
    for (const id of mediaIds) args.push('--media-id', id);
    return xurl(args);
  }
  const args = ['post', text];
  for (const id of mediaIds) args.push('--media-id', id);
  return xurl(args);
}

/**
 * Upload an image to X.
 * IMPORTANT: Must use --category tweet_image --media-type image/jpeg
 * (xurl defaults to amplify_video which breaks image uploads)
 */
export async function uploadImage(filePath) {
  const result = await xurl([
    'media', 'upload', filePath,
    '--category', 'tweet_image',
    '--media-type', 'image/jpeg',
  ]);
  const mediaId = result?.data?.id || result?.media_id_string || result?.media_id;
  if (!mediaId) throw new Error(`No media_id in upload response: ${JSON.stringify(result)}`);
  return String(mediaId);
}

/**
 * Upload a video to X.
 * Caller should wait ~15s after upload for X processing.
 */
export async function uploadVideo(filePath) {
  const result = await xurl([
    'media', 'upload', filePath,
    '--category', 'tweet_video',
    '--media-type', 'video/mp4',
  ]);
  const mediaId = result?.data?.id || result?.media_id_string || result?.media_id;
  if (!mediaId) throw new Error(`No media_id in upload response: ${JSON.stringify(result)}`);
  return String(mediaId);
}
