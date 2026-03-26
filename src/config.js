import 'dotenv/config';

function envBool(key, fallback = true) {
  const val = process.env[key];
  if (val === undefined) return fallback;
  return val === 'true' || val === '1';
}

const config = {
  bskyDid: process.env.BSKY_DID || '',
  bskyHandle: process.env.BSKY_HANDLE || '',
  xurlApp: process.env.XURL_APP || '',
  watermarkEnabled: envBool('WATERMARK_ENABLED', true),
  watermarkText: process.env.WATERMARK_TEXT || '',
  stateFile: process.env.STATE_FILE || './state.json',
  maxStoredUris: parseInt(process.env.MAX_STORED_URIS || '500', 10),
  mirrorReposts: envBool('MIRROR_REPOSTS', true),
  mirrorReplies: process.env.MIRROR_REPLIES || 'self',
  maxRetries: parseInt(process.env.MAX_RETRIES || '3', 10),
  reconnectDelayMs: parseInt(process.env.RECONNECT_DELAY_MS || '5000', 10),
  videoProcessWaitMs: parseInt(process.env.VIDEO_PROCESS_WAIT_MS || '15000', 10),
  jetstreamUrl: process.env.JETSTREAM_URL || 'wss://jetstream2.us-east.bsky.network/subscribe',
  healthPort: parseInt(process.env.HEALTH_PORT || '8080', 10),
};

if (!config.watermarkText) {
  config.watermarkText = `via Bluesky · @${config.bskyHandle || config.bskyDid}`;
}

if (!config.bskyDid) {
  console.error('Error: BSKY_DID is required. Set it in .env or as an environment variable.');
  console.error('Find a DID: curl "https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=someone.bsky.social"');
  process.exit(1);
}

if (!config.xurlApp) {
  console.error('Error: XURL_APP is required. Set it in .env or as an environment variable.');
  console.error('See docs/setup-xurl.md for setup instructions.');
  process.exit(1);
}

export default config;
