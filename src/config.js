import 'dotenv/config';

function envBool(key, fallback = true) {
  const val = process.env[key];
  if (val === undefined) return fallback;
  return val === 'true' || val === '1';
}

const demo = process.argv.slice(2).includes('--demo');
const dryRun = demo || process.argv.slice(2).includes('--dry-run') || envBool('DRY_RUN', false);
const destination = process.env.DESTINATION || 'x';
if (!['x', 'outbox'].includes(destination)) throw new Error('DESTINATION must be x or outbox');
if (process.env.DRY_RUN && !['true', '1', 'false', '0'].includes(process.env.DRY_RUN)) {
  throw new Error('DRY_RUN must be true, false, 1 or 0');
}

function count(name, fallback, minimum) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < minimum) throw new Error('Invalid ' + name);
  return n;
}

const config = {
  demo, dryRun, destination,
  outbox: process.env.OUTBOX_DIR || './outbox',
  bskyDid: demo ? 'did:plc:example' : process.env.BSKY_DID || '',
  bskyHandle: process.env.BSKY_HANDLE || '',
  xurlApp: process.env.XURL_APP || '',
  watermarkEnabled: envBool('WATERMARK_ENABLED', true),
  watermarkText: process.env.WATERMARK_TEXT || '',
  stateFile: process.env.STATE_FILE || (destination === 'x' ? './state.json' : './outbox-state.json'),
  maxStoredUris: count('MAX_STORED_URIS', 500, 1),
  mirrorReposts: envBool('MIRROR_REPOSTS', true),
  mirrorReplies: demo ? 'self' : process.env.MIRROR_REPLIES || 'self',
  maxRetries: count('MAX_RETRIES', 3, 0),
  reconnectDelayMs: parseInt(process.env.RECONNECT_DELAY_MS || '5000', 10),
  videoProcessWaitMs: parseInt(process.env.VIDEO_PROCESS_WAIT_MS || '15000', 10),
  jetstreamUrl: process.env.JETSTREAM_URL || 'wss://jetstream2.us-east.bsky.network/subscribe',
  healthPort: parseInt(process.env.HEALTH_PORT || '8080', 10),
};

if (!config.watermarkText) {
  config.watermarkText = `via Bluesky · @${config.bskyHandle || config.bskyDid}`;
}

if (!['none', 'all', 'self'].includes(config.mirrorReplies)) throw new Error('Invalid MIRROR_REPLIES');

if (!config.bskyDid) {
  console.error('Error: BSKY_DID is required. Set it in .env or as an environment variable.');
  console.error('Find a DID: curl "https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=someone.bsky.social"');
  process.exit(1);
}

if (!dryRun && destination === 'x' && !config.xurlApp) {
  console.error('Error: XURL_APP is required. Set it in .env or as an environment variable.');
  console.error('See docs/setup-xurl.md for setup instructions.');
  process.exit(1);
}

export default config;
