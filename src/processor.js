import config from './config.js';
import { log, logError, withRetry, sleep } from './utils.js';
import { postToX, uploadImage, uploadVideo } from './twitter.js';
import {
  downloadFile, watermarkImage, downloadAndWatermarkVideo,
  cleanupFiles, extractImages, extractVideo,
} from './media.js';
import { isPosted, trackUri, getTweetId, saveState } from './state.js';

// Sequential queue ensures self-reply threads post in order
const postQueue = [];
let processing = false;

export function enqueuePost(commit) {
  postQueue.push(commit);
  if (!processing) drainQueue();
}

async function drainQueue() {
  processing = true;
  while (postQueue.length > 0) {
    const next = postQueue.shift();
    try {
      await processPost(next);
    } catch (err) {
      logError(`Queue item failed: ${err.message}`);
    }
  }
  processing = false;
}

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

/**
 * Process a new post from the mirrored Bluesky account.
 */
async function processPost(commit) {
  const uri = `at://${config.bskyDid}/${commit.collection}/${commit.rkey}`;
  if (isPosted(uri)) { log(`Skipping already-posted: ${uri}`); return; }

  const record = commit.record;
  if (!record || (!record.text && !record.embed)) { log(`Skipping empty record: ${uri}`); return; }

  // Reply filtering
  if (record.reply?.parent?.uri) {
    const parentDid = record.reply.parent.uri.match(/at:\/\/(did:[^/]+)\//)?.[1];
    if (config.mirrorReplies === 'none') { log(`Skipping reply (MIRROR_REPLIES=none): ${uri}`); return; }
    if (config.mirrorReplies === 'self' && parentDid !== config.bskyDid) { log(`Skipping reply to other user: ${uri}`); return; }
  }

  const text = buildText(record);

  // Self-reply threading
  let replyToTweetId = null;
  if (record.reply?.parent?.uri) {
    replyToTweetId = getTweetId(record.reply.parent.uri);
    if (replyToTweetId) log(`Threading as reply to X tweet ${replyToTweetId}`);
  }

  const { mediaIds, tmpFiles } = await processMedia(record, config.bskyDid);
  try {
    if (!text && mediaIds.length === 0) {
      log(`Skipping post with no text or uploadable media: ${uri}`);
      return;
    }
    const result = await withRetry(() => postToX(text, { mediaIds, replyToId: replyToTweetId }), 'post to X', config.maxRetries);
    const tweetId = result?.data?.id || 'unknown';
    log(`✅ Posted to X (id=${tweetId}): ${(text || '[media-only]').slice(0, 80)}...`);
    trackUri(uri, tweetId);
    await saveState();
  } catch (err) {
    logError(`Failed to post to X: ${err.message}`);
  } finally {
    await cleanupFiles(tmpFiles);
  }
}

/**
 * Process a repost — fetch original, format as "RT @handle: text", post with media.
 */
export async function processRepost(commit) {
  const uri = `at://${config.bskyDid}/app.bsky.feed.repost/${commit.rkey}`;
  if (isPosted(uri)) { log(`Skipping already-reposted: ${uri}`); return; }

  const subjectUri = commit.record?.subject?.uri;
  if (!subjectUri) { log('Repost has no subject URI, skipping.'); return; }

  log(`Fetching reposted post: ${subjectUri}`);
  try {
    const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(subjectUri)}`);
    if (!res.ok) throw new Error(`Bluesky API returned ${res.status}`);
    const data = await res.json();
    const post = data.posts?.[0];
    if (!post) throw new Error('Post not found in API response');

    const originalText = post.record?.text || '';
    const authorHandle = post.author?.handle || 'unknown';
    let text = `RT @${authorHandle}:\n${originalText}`;
    const embed = post.record?.embed;
    if (embed?.$type === 'app.bsky.embed.external' && embed.external?.uri) {
      text += `\n${embed.external.uri}`;
    }
    if (text.length > 280) text = text.slice(0, 277) + '...';

    const { mediaIds, tmpFiles } = await processResolvedMedia(post.embed);
    try {
      const result = await withRetry(() => postToX(text, { mediaIds }), 'repost to X', config.maxRetries);
      const tweetId = result?.data?.id || 'unknown';
      log(`✅ Reposted to X (id=${tweetId}): ${text.slice(0, 80)}...`);
      trackUri(uri, tweetId);
      await saveState();
    } catch (err) {
      logError(`Failed to repost to X: ${err.message}`);
    } finally {
      await cleanupFiles(tmpFiles);
    }
  } catch (err) {
    logError(`Failed to fetch reposted post: ${err.message}`);
  }
}
