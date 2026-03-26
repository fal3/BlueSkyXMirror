import config from './config.js';
import { log, logError } from './utils.js';
import { loadState, saveState } from './state.js';
import { connect, disconnect } from './jetstream.js';
import { startHealthServer } from './health.js';

async function resolveHandleIfNeeded() {
  if (config.bskyHandle) return;
  try {
    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(config.bskyDid)}`,
    );
    if (res.ok) {
      const data = await res.json();
      if (data.handle) {
        config.bskyHandle = data.handle;
        if (!process.env.WATERMARK_TEXT) {
          config.watermarkText = `via Bluesky · @${config.bskyHandle}`;
        }
        log(`Resolved handle: ${config.bskyHandle}`);
      }
    }
  } catch {
    log('Could not resolve handle from DID, using DID in watermark.');
  }
}

async function shutdown(signal) {
  log(`${signal} received, shutting down gracefully...`);
  disconnect();
  await saveState();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

async function main() {
  log('🔄 BlueSkyXMirror starting...');
  log(`   DID:       ${config.bskyDid}`);
  log(`   Handle:    ${config.bskyHandle || '(resolving...)'}`);
  log(`   App:       ${config.xurlApp}`);
  log(`   Reposts:   ${config.mirrorReposts ? 'yes' : 'no'}`);
  log(`   Replies:   ${config.mirrorReplies}`);
  log(`   Watermark: ${config.watermarkEnabled ? config.watermarkText : 'disabled'}`);

  await resolveHandleIfNeeded();
  await loadState();

  if (config.healthPort > 0) {
    startHealthServer(config.healthPort);
  }

  connect();
}

main().catch((err) => {
  logError(`Fatal: ${err.message}`);
  process.exit(1);
});
