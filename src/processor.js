import config from './config.js';
import { log, logError, withRetry, sleep } from './utils.js';
import { uploadImage, uploadVideo } from './twitter.js';
import {
  downloadFile, watermarkImage, downloadAndWatermarkVideo,
  cleanupFiles, extractImages, extractVideo,
} from './media.js';

/**
 * Build tweet text from a Bluesky post record.
 * Appends link embeds, quote-post links. Truncates to 280 chars.
 */
export function buildText(record) {
  let text = record.text || '';
  if (record.embed) {
    const embed = record.embed;
    if (embed.$type === 'app.bsky.embed.external' && embed.external?.uri) {
      text = text ? `${text}\n${embed.external.uri}` : embed.external.uri;
    }
    if (embed.$type === 'app.bsky.embed.record' && embed.record?.uri) {
      const m = embed.record.uri.match(/at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/(.+)/);
      if (m) {
        const quoteUrl = `https://bsky.app/profile/${m[1]}/post/${m[2]}`;
        text = text ? `${text}\n\n${quoteUrl}` : quoteUrl;
      }
    }
    if (embed.$type === 'app.bsky.embed.recordWithMedia' && embed.record?.record?.uri) {
      const m = embed.record.record.uri.match(/at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/(.+)/);
      if (m) {
        const quoteUrl = `https://bsky.app/profile/${m[1]}/post/${m[2]}`;
        text = text ? `${text}\n\n${quoteUrl}` : quoteUrl;
      }
    }
  }
  if (text.length > 280) text = text.slice(0, 277) + '...';
  return text;
}

/**
 * Download + upload media from a raw Bluesky record (for own posts).
 */
async function processMedia(record, did) {
  const mediaIds = [];
  const tmpFiles = [];

  const videoUrl = extractVideo(record, did);
  if (videoUrl) {
    log('Post has video, downloading + watermarking...');
    try {
      const videoFile = await withRetry(() => downloadAndWatermarkVideo(videoUrl), 'video download', config.maxRetries);
      tmpFiles.push(videoFile);
      const mediaId = await withRetry(() => uploadVideo(videoFile), 'video upload', config.maxRetries);
      mediaIds.push(mediaId);
      log(`Video uploaded: ${mediaId}, waiting ${config.videoProcessWaitMs}ms for X processing...`);
      await sleep(config.videoProcessWaitMs);
    } catch (err) {
      logError(`Video failed, posting without: ${err.message}`);
    }
  }

  // Images only if no video (X doesn't allow mixing)
  if (mediaIds.length === 0) {
    const images = extractImages(record, did);
    if (images.length > 0) {
      log(`Post has ${images.length} image(s), downloading...`);
      for (const img of images) {
        try {
          const imgFile = await withRetry(() => downloadFile(img.url), 'image download', config.maxRetries);
          tmpFiles.push(imgFile);
          const wmFile = await watermarkImage(imgFile);
          if (wmFile !== imgFile) tmpFiles.push(wmFile);
          const mediaId = await withRetry(() => uploadImage(wmFile), 'media upload', config.maxRetries);
          mediaIds.push(mediaId);
          log(`Uploaded media: ${mediaId}`);
        } catch (err) {
          logError(`Failed to process image ${img.url}: ${err.message}`);
        }
      }
    }
  }
  return { mediaIds, tmpFiles };
}

/**
 * Download + upload media from a resolved/hydrated Bluesky embed (for reposts).
 */
async function processResolvedMedia(resolvedEmbed) {
  const mediaIds = [];
  const tmpFiles = [];
  const mediaEmbed = resolvedEmbed?.$type === 'app.bsky.embed.recordWithMedia#view'
    ? resolvedEmbed.media
    : resolvedEmbed;

  if (mediaEmbed?.$type === 'app.bsky.embed.video#view' && mediaEmbed.playlist) {
    try {
      const videoFile = await withRetry(() => downloadAndWatermarkVideo(mediaEmbed.playlist), 'repost video download', config.maxRetries);
      tmpFiles.push(videoFile);
      const mediaId = await withRetry(() => uploadVideo(videoFile), 'repost video upload', config.maxRetries);
      mediaIds.push(mediaId);
      log(`Repost video uploaded: ${mediaId}`);
      await sleep(config.videoProcessWaitMs);
    } catch (err) {
      logError(`Repost video failed: ${err.message}`);
    }
  }

  if (mediaIds.length === 0 && mediaEmbed?.$type === 'app.bsky.embed.images#view' && mediaEmbed.images) {
    for (const img of mediaEmbed.images) {
      const imgUrl = img.fullsize;
      if (!imgUrl) continue;
      try {
        const imgFile = await withRetry(() => downloadFile(imgUrl), 'repost image download', config.maxRetries);
        tmpFiles.push(imgFile);
        const wmFile = await watermarkImage(imgFile);
        if (wmFile !== imgFile) tmpFiles.push(wmFile);
        const mediaId = await withRetry(() => uploadImage(wmFile), 'repost media upload', config.maxRetries);
        mediaIds.push(mediaId);
      } catch (err) {
        logError(`Repost image failed: ${err.message}`);
      }
    }
  }
  return { mediaIds, tmpFiles };
}

export function shouldMirror(commit) {
  const record = commit?.record;
  if (!commit?.rkey || !record || commit.operation !== 'create') return false;
  if (commit.collection === 'app.bsky.feed.repost') {
    return config.mirrorReposts && Boolean(record.subject?.uri);
  }
  if (commit.collection !== 'app.bsky.feed.post' || (!record.text && !record.embed)) return false;
  const parent = record.reply?.parent?.uri;
  if (record.reply && typeof parent !== 'string') return false;
  if (!parent) return true;
  return config.mirrorReplies === 'all' ||
    (config.mirrorReplies === 'self' && parent.startsWith(`at://${config.bskyDid}/`));
}

export function selfParent(commit) {
  const uri = commit.record.reply?.parent?.uri;
  return uri?.startsWith(`at://${config.bskyDid}/`) ? uri : null;
}

// Preparation may fetch or upload media but cannot publish a post.
export async function prepare(commit) {
  const { record } = commit;
  if (config.dryRun || config.destination === 'outbox') {
    return { text: record.subject?.uri || buildText(record), mediaIds: [], tmpFiles: [] };
  }
  if (commit.collection === 'app.bsky.feed.repost') {
    const subject = encodeURIComponent(record.subject.uri);
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${subject}`,
      { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Bluesky API returned ${res.status}`);
    const { posts } = await res.json();
    const post = posts?.[0];
    if (!post?.author?.handle || !post.record) throw new Error('Original post unavailable');
    const text = buildText({ text: `RT @${post.author.handle}:\n${post.record.text || ''}`, embed: post.record.embed });
    return { text, ...await processResolvedMedia(post.embed) };
  }
  return { text: buildText(record), ...await processMedia(record, config.bskyDid) };
}

export async function cleanup(payload) {
  if (payload?.tmpFiles?.length) await cleanupFiles(payload.tmpFiles);
}
