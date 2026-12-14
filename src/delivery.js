import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import config from './config.js';
import { log, logError, sleep } from './utils.js';
import { postToX } from './twitter.js';
import { shouldMirror, selfParent, prepare, cleanup } from './processor.js';
import state, {
  atomicWrite, getTweetId, isPosted, removePending, saveState, setCursor, trackUri, uriOf,
} from './state.js';

// No public write can start until both the event and cursor are durable.
export async function stage(event) {
  if (event?.did !== config.bskyDid || event.kind !== 'commit') return false;
  const { commit, time_us: timestamp } = event;
  if (!commit?.rkey || !['app.bsky.feed.post', 'app.bsky.feed.repost'].includes(commit.collection)) {
    return false;
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error('Invalid event timestamp');
  const uri = uriOf(commit);
  let added = false;
  if (commit.operation === 'delete') {
    // Never withdraw a public post automatically. Discard only unsent work.
    if (['queued', 'failed'].includes(state.pending[uri]?.status)) removePending(uri);
  } else if (!state.pending[uri] && !isPosted(uri) && shouldMirror(commit)) {
    if (Object.keys(state.pending).length >= 1000) throw new Error('Pending queue full. Reconcile before restarting.');
    state.pending[uri] = { commit, timestamp, status: 'queued' };
    added = true;
  }
  setCursor(timestamp);
  await saveState();
  return added;
}

// Treat an opaque CLI exit as ambiguous. Parsing the command line itself could
// misclassify user-authored post text as an HTTP rejection.
export function rejection(error) {
  if (['ENOENT', 'EACCES', 'E2BIG'].includes(error.code)) return true;
  if (error.signal || error.killed || error.code === 'ETIMEDOUT') return false;
  const stderr = String(error.stderr || '');
  let status = error.status;
  for (const text of [error.stdout, stderr]) {
    try {
      const body = JSON.parse(text);
      if (body?.data?.id) return false;
      status ??= body?.status;
    } catch { /* xurl can print a plain HTTP error */ }
  }
  if (!status) status = Number(stderr.match(/HTTP error:\s*(\d{3})\b/i)?.[1]);
  return Number.isInteger(status) && status >= 400 && status < 500 && status !== 408;
}

async function publish(uri, commit, payload, parentId) {
  const key = createHash('sha256').update(uri).digest('hex');
  if (config.dryRun) {
    log(`Preview ${uri}: ${payload.text || '[media]'}`);
    return key;
  }
  if (config.destination === 'outbox') {
    // A deterministic filename makes replay after an interrupted rename idempotent.
    await fs.mkdir(config.outbox, { recursive: true, mode: 0o700 });
    const document = { uri, parentId, record: commit.record };
    await atomicWrite(path.join(config.outbox, key + '.json'), JSON.stringify(document) + '\n');
    return key;
  }
  const result = await postToX(payload.text, { mediaIds: payload.mediaIds, replyToId: parentId });
  const id = result?.data?.id;
  if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id)) {
    const error = new Error('Missing X post ID');
    error.status = result?.status;
    throw error;
  }
  return id;
}

async function deliver(uri, item, send) {
  const { commit } = item;
  const parent = selfParent(commit);
  const parentId = parent ? getTweetId(parent) : null;
  let payload;
  try {
    payload = await prepare(commit);
    if (!payload.text && !payload.mediaIds.length && config.destination === 'x' && !config.dryRun) {
      throw new Error('No text or uploadable media');
    }
  } catch {
    if (state.pending[uri] === item) {
      item.status = 'failed';
      logError(`Preparation failed for ${uri}. Retained for restart.`);
      await saveState();
    }
    await cleanup(payload);
    return;
  }

  try {
    for (let attempt = 0; state.pending[uri] === item; attempt++) {
      item.status = 'sending';
      await saveState();
      let id;
      try {
        id = await send(uri, commit, payload, parentId);
      } catch (error) {
        const safe = config.destination === 'outbox' || rejection(error);
        item.status = safe ? 'failed' : 'uncertain';
        await saveState();
        logError(`Delivery ${item.status} for ${uri}`);
        if (!safe || attempt >= config.maxRetries) return;
        const delay = error.status === 429 || /429/.test(error.stderr || '') ? 15000 : 2000;
        await sleep(Math.min(delay * 2 ** attempt, 60000));
        continue;
      }
      // A persistence error here must stop the process. On disk this remains
      // 'sending', so restart cannot accidentally repeat an accepted post.
      trackUri(uri, id, item.timestamp);
      await saveState();
      log(`Recorded ${uri} (id=${id})`);
      return;
    }
  } finally {
    await cleanup(payload);
  }
}

export async function drain(send = publish) {
  for (;;) {
    const next = Object.entries(state.pending).find(([, item]) => {
      if (item.status !== 'queued' || !shouldMirror(item.commit)) return false;
      const parent = selfParent(item.commit);
      return !parent || getTweetId(parent);
    });
    if (!next) return;
    await deliver(...next, send);
  }
}

// Serialize all drains, including reconnects. Network intake need not wait for
// slow media work, and a new item arriving at the end of a drain gets a turn.
let worker = Promise.resolve();
export function schedule() {
  worker = worker.then(() => drain());
  return worker;
}

export function idle() {
  return worker;
}

export function reconcile(action, uri, id) {
  const item = state.pending[uri];
  const missingParent = Object.values(state.pending).some(entry => selfParent(entry.commit) === uri);
  if (action === 'sent' && (item || missingParent) && !getTweetId(uri) && /^[1-9]\d*$/.test(id)) {
    trackUri(uri, id, item?.timestamp);
  } else if (action === 'retry' && !id && item?.status === 'uncertain') {
    item.status = 'queued';
  } else {
    throw new Error('Expected a pending URI or missing parent and a valid decision');
  }
}
