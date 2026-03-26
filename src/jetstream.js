import WebSocket from 'ws';
import config from './config.js';
import { log, logError } from './utils.js';
import { getCursor, setCursor, saveState } from './state.js';
import { enqueuePost, processRepost } from './processor.js';
import { recordEvent } from './health.js';

let ws = null;
let reconnectDelay = config.reconnectDelayMs;
const MAX_RECONNECT_DELAY = 60_000;

function buildUrl() {
  const params = new URLSearchParams();
  params.append('wantedDids', config.bskyDid);
  params.append('wantedCollections', 'app.bsky.feed.post');
  if (config.mirrorReposts) {
    params.append('wantedCollections', 'app.bsky.feed.repost');
  }
  const cursor = getCursor();
  if (cursor) {
    params.append('cursor', cursor);
    log(`Resuming from cursor: ${cursor}`);
  }
  return `${config.jetstreamUrl}?${params.toString()}`;
}

export function connect() {
  const url = buildUrl();
  log('Connecting to Jetstream...');
  ws = new WebSocket(url);

  ws.on('open', () => {
    log('✅ Connected to Bluesky Jetstream');
    reconnectDelay = config.reconnectDelayMs;
  });

  ws.on('message', async (data) => {
    try {
      const event = JSON.parse(data.toString());
      if (event.time_us) setCursor(event.time_us);
      recordEvent();

      if (event.kind !== 'commit') return;
      if (event.commit?.operation !== 'create') return;
      if (event.did !== config.bskyDid) return;

      const { collection, rkey } = event.commit;
      if (collection === 'app.bsky.feed.repost' && config.mirrorReposts) {
        log(`New repost detected: ${rkey}`);
        await processRepost(event.commit);
      } else if (collection === 'app.bsky.feed.post') {
        log(`New post detected: ${rkey}`);
        enqueuePost(event.commit);
      }
    } catch (err) {
      logError(`Error processing message: ${err.message}`);
    }
  });

  ws.on('close', (code, reason) => {
    log(`WebSocket closed (${code}): ${reason || 'no reason'}. Reconnecting in ${reconnectDelay}ms...`);
    saveState().catch(() => {});
    setTimeout(() => connect(), reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
  });

  ws.on('error', (err) => {
    logError(`WebSocket error: ${err.message}`);
    ws.close();
  });

  return ws;
}

export function disconnect() {
  if (ws) {
    ws.removeAllListeners();
    ws.close();
    ws = null;
  }
}
