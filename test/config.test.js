import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

describe('config', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Clear module cache for fresh config import
    delete process.env.BSKY_DID;
    delete process.env.XURL_APP;
    delete process.env.BSKY_HANDLE;
    delete process.env.WATERMARK_ENABLED;
    delete process.env.WATERMARK_TEXT;
    delete process.env.MIRROR_REPOSTS;
    delete process.env.MIRROR_REPLIES;
    delete process.env.MAX_RETRIES;
    delete process.env.STATE_FILE;
    delete process.env.HEALTH_PORT;
  });

  afterEach(() => {
    Object.assign(process.env, originalEnv);
  });

  it('should exit if BSKY_DID is missing', async () => {
    process.env.XURL_APP = 'test-app';
    const originalExit = process.exit;
    let exitCode = null;
    process.exit = (code) => { exitCode = code; throw new Error('exit'); };
    try {
      // Dynamic import to re-evaluate config
      await import(`../src/config.js?t=${Date.now()}`);
    } catch {
      // expected
    }
    process.exit = originalExit;
    assert.equal(exitCode, 1);
  });

  it('should exit if XURL_APP is missing', async () => {
    process.env.BSKY_DID = 'did:plc:test123';
    const originalExit = process.exit;
    let exitCode = null;
    process.exit = (code) => { exitCode = code; throw new Error('exit'); };
    try {
      await import(`../src/config.js?t=${Date.now()}a`);
    } catch {
      // expected
    }
    process.exit = originalExit;
    assert.equal(exitCode, 1);
  });

  it('should load valid config with defaults', async () => {
    process.env.BSKY_DID = 'did:plc:abc123';
    process.env.XURL_APP = 'test-app';
    process.env.BSKY_HANDLE = 'test.bsky.social';
    const mod = await import(`../src/config.js?t=${Date.now()}b`);
    const config = mod.default;
    assert.equal(config.bskyDid, 'did:plc:abc123');
    assert.equal(config.xurlApp, 'test-app');
    assert.equal(config.mirrorReplies, 'self');
    assert.equal(config.mirrorReposts, true);
    assert.equal(config.maxRetries, 3);
    assert.equal(config.watermarkEnabled, true);
  });
});
