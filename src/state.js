import fs from 'node:fs/promises';
import { log, logError } from './utils.js';
import config from './config.js';

const state = {
  postedUris: [],
  cursor: null,
  tweetMap: {},
};

export async function loadState() {
  try {
    const raw = await fs.readFile(config.stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    state.postedUris = parsed.postedUris || [];
    state.cursor = parsed.cursor || null;
    state.tweetMap = parsed.tweetMap || {};
    log(`Loaded state: ${state.postedUris.length} posted URIs, cursor=${state.cursor}`);
  } catch {
    log('No existing state file, starting fresh.');
  }
}

export async function saveState() {
  try {
    await fs.writeFile(config.stateFile, JSON.stringify(state, null, 2));
  } catch (err) {
    logError(`Failed to save state: ${err.message}`);
  }
}

export function isPosted(uri) {
  return state.postedUris.includes(uri);
}

export function trackUri(uri, tweetId) {
  state.postedUris.push(uri);
  if (tweetId) state.tweetMap[uri] = tweetId;
  if (state.postedUris.length > config.maxStoredUris) {
    const removed = state.postedUris.splice(0, state.postedUris.length - config.maxStoredUris);
    for (const r of removed) delete state.tweetMap[r];
  }
}

export function getTweetId(bskyUri) {
  return state.tweetMap[bskyUri] || null;
}

export function getCursor() {
  return state.cursor;
}

export function setCursor(cursor) {
  state.cursor = cursor;
}

export default state;
