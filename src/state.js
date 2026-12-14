import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import config from './config.js';

function emptyState() {
  return {
    postedUris: [], cursor: null, tweetMap: {}, pending: {}, boundary: [],
    source: config.bskyDid,
    destination: config.destination === 'x' ? 'x:' + config.xurlApp : 'outbox:' + path.resolve(config.outbox),
  };
}

const state = emptyState();
let writes = Promise.resolve();

export function uriOf(commit) {
  return `at://${config.bskyDid}/${commit.collection}/${commit.rkey}`;
}

export function validId(id) {
  return typeof id === 'string' && id.trim().length > 0 && id !== 'unknown';
}

export async function loadState({ resume = true } = {}) {
  const next = emptyState();
  if (!config.dryRun) {
    let raw;
    try {
      raw = await fs.readFile(config.stateFile, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (raw !== undefined) {
      const data = JSON.parse(raw);
      if (!Array.isArray(data?.postedUris) || data.postedUris.some(uri => typeof uri !== 'string')) {
        throw new Error('Invalid delivery history');
      }
      if ((data.source !== undefined && data.source !== next.source) ||
          (data.destination !== undefined && data.destination !== next.destination) ||
          (data.destination === undefined && config.destination !== 'x')) {
        throw new Error('Source or destination changed. Use a separate state file.');
      }
      // Original snapshots have only cursor, postedUris and tweetMap.
      for (const key of ['postedUris', 'cursor', 'tweetMap', 'pending', 'boundary']) {
        if (Object.hasOwn(data, key)) next[key] = data[key];
      }
      if (next.cursor !== null && (!Number.isSafeInteger(Number(next.cursor)) || Number(next.cursor) < 0)) {
        throw new Error('Invalid cursor');
      }
      if (next.cursor !== null) next.cursor = Number(next.cursor);
      if (!Array.isArray(next.boundary) || ![next.pending, next.tweetMap].every(value =>
        value && typeof value === 'object' && !Array.isArray(value))) {
        throw new Error('Invalid delivery state');
      }
      for (const [uri, item] of Object.entries(next.pending)) {
        if (!item?.commit?.record || uri !== uriOf(item.commit) || next.postedUris.includes(uri) ||
            !['queued', 'failed', 'sending', 'uncertain'].includes(item.status)) {
          throw new Error('Invalid pending delivery');
        }
        // An interrupted send may already have been accepted. Never infer rejection.
        if (item.status === 'sending') item.status = config.destination === 'outbox' ? 'queued' : 'uncertain';
        if (resume && item.status === 'failed') item.status = 'queued';
      }
    }
  }
  Object.assign(state, next);
}

export async function atomicWrite(file, body) {
  const temp = file + '.' + randomUUID() + '.tmp';
  const handle = await fs.open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(body);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, file);
    // Windows does not support opening directories for fsync via Node.
    if (process.platform === 'win32') return;
    const directory = await fs.open(path.dirname(file), 'r');
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } finally {
    await fs.unlink(temp).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

// Serialize immutable snapshots. A failed write permanently stops this worker.
export function saveState() {
  if (config.dryRun) return Promise.resolve();
  const body = JSON.stringify(state) + '\n';
  writes = writes.then(() => atomicWrite(config.stateFile, body));
  return writes;
}

export function isPosted(uri) {
  return state.postedUris.includes(uri) || state.boundary.includes(uri);
}

export function trackUri(uri, id, timestamp) {
  if (!validId(id)) throw new Error('Missing destination ID');
  if (!state.postedUris.includes(uri)) state.postedUris.push(uri);
  if (timestamp === state.cursor && !state.boundary.includes(uri)) state.boundary.push(uri);
  state.tweetMap[uri] = id;
  delete state.pending[uri];
  // A queued child must keep its parent's ID even with a tiny history limit.
  const protectedUris = new Set(Object.values(state.pending).map(item => item.commit.record.reply?.parent?.uri));
  while (state.postedUris.length > config.maxStoredUris) {
    const index = state.postedUris.findIndex(key => !protectedUris.has(key));
    if (index < 0) break;
    const [removed] = state.postedUris.splice(index, 1);
    if (!state.boundary.includes(removed)) delete state.tweetMap[removed];
  }
}

export function getTweetId(uri) {
  const id = state.tweetMap[uri];
  return validId(id) ? id : null;
}

export function getCursor() {
  return state.cursor;
}

export function setCursor(cursor) {
  if (cursor === null || (Number.isSafeInteger(cursor) && cursor > (state.cursor ?? -1))) {
    for (const uri of state.boundary) {
      if (!state.postedUris.includes(uri)) delete state.tweetMap[uri];
    }
    state.boundary = [];
    state.cursor = cursor;
  }
}

export function pendingCounts() {
  const counts = { queued: 0, failed: 0, sending: 0, uncertain: 0 };
  for (const item of Object.values(state.pending)) counts[item.status]++;
  return counts;
}

export default state;
