import WebSocket from 'ws';
import config from './config.js';
import { log, logError } from './utils.js';
import { getCursor } from './state.js';
import { stage, schedule } from './delivery.js';
import { recordEvent } from './health.js';

let ws = null;
let reconnectTimer;
let intake = Promise.resolve();

function fatal(error) {
  logError(`Stopping after delivery state failure: ${error.message}`);
  process.exit(1);
}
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
    // Jetstream includes the cursor. Rewinding farther can replay records
    // already evicted from a small history window.
    params.append('cursor', String(cursor));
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

  ws.on('message', (data) => {
    let event;
    try {
      event = JSON.parse(data.toString());
    } catch {
      logError('Ignoring malformed stream message');
      return;
    }
    recordEvent();
    intake = intake.then(async () => {
      if (await stage(event)) schedule().catch(fatal);
    });
    intake.catch(fatal);
  });

  ws.on('close', (code, reason) => {
    log(`WebSocket closed (${code}): ${reason || 'no reason'}. Reconnecting in ${reconnectDelay}ms...`);
    reconnectTimer = setTimeout(() => connect(), reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
  });

  ws.on('error', (err) => {
    logError(`WebSocket error: ${err.message}`);
    ws.close();
  });

  return ws;
}

export function disconnect() {
  clearTimeout(reconnectTimer);
  if (ws) {
    ws.removeAllListeners();
    ws.on('error', () => {});
    ws.close();
    ws = null;
  }
  return intake;
}
