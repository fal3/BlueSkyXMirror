import config from './config.js';
import { log, logError } from './utils.js';
import { loadState, saveState } from './state.js';
import { idle, schedule, stage } from './delivery.js';
import { connect, disconnect } from './jetstream.js';
import { startHealthServer } from './health.js';

async function resolveHandleIfNeeded() {
  if (config.bskyHandle) return;
  try {
    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(config.bskyDid)}`, { signal: AbortSignal.timeout(10_000) },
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
  await disconnect();
  await idle();
  await saveState();
  process.exit(0);
}

async function main() {
  if (process.argv.slice(2).some(arg => !['--demo', '--dry-run'].includes(arg))) {
    throw new Error('Expected --demo, --dry-run or no arguments');
  }
  if (config.demo) {
    const parent = `at://${config.bskyDid}/app.bsky.feed.post/a`;
    for (const [rkey, record] of [['a', { text: 'Hello from Bluesky' }],
      ['b', { text: 'A threaded reply', reply: { parent: { uri: parent } } }]]) {
      await stage({ did: config.bskyDid, kind: 'commit', time_us: 1,
        commit: { collection: 'app.bsky.feed.post', operation: 'create', rkey, record } });
    }
    return schedule();
  }
  log(`BlueSkyXMirror starting (${config.dryRun ? 'dry run' : config.destination})`);
  log(`   DID:       ${config.bskyDid}`);
  log(`   Handle:    ${config.bskyHandle || '(resolving...)'}`);
  log(`   App:       ${config.xurlApp}`);
  log(`   Reposts:   ${config.mirrorReposts ? 'yes' : 'no'}`);
  log(`   Replies:   ${config.mirrorReplies}`);
  log(`   Watermark: ${config.watermarkEnabled ? config.watermarkText : 'disabled'}`);

  await loadState();
  if (!config.dryRun && config.destination === 'x') await resolveHandleIfNeeded();
  // Check that the snapshot can be replaced before opening the stream.
  await saveState();
  schedule().catch(err => {
    logError(`Delivery stopped: ${err.message}`);
    process.exit(1);
  });

  // Before startup completes, a signal must never persist uninitialized state.
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  if (config.healthPort > 0) {
    startHealthServer(config.healthPort);
  }

  connect();
}

main().catch((err) => {
  logError(`Fatal: ${err.message}`);
  process.exit(1);
});
