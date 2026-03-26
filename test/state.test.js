import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Set up env before config loads
const tmpState = path.join(os.tmpdir(), `bsky-test-state-${Date.now()}.json`);
process.env.BSKY_DID = process.env.BSKY_DID || 'did:plc:testdid123';
process.env.XURL_APP = process.env.XURL_APP || 'test-app';
process.env.STATE_FILE = tmpState;
process.env.MAX_STORED_URIS = '5';

const { loadState, saveState, isPosted, trackUri, getTweetId, getCursor, setCursor } =
  await import('../src/state.js');

describe('state', () => {
  beforeEach(async () => {
    await fs.unlink(tmpState).catch(() => {});
    // Reset cursor to null for isolation
    setCursor(null);
  });

  it('should start with empty state', async () => {
    await loadState();
    assert.equal(getCursor(), null);
  });

  it('should track URIs and tweet IDs', () => {
    trackUri('at://test/post/1', '12345');
    assert.equal(isPosted('at://test/post/1'), true);
    assert.equal(getTweetId('at://test/post/1'), '12345');
  });

  it('should persist and reload state', async () => {
    trackUri('at://test/post/persist', '99999');
    setCursor(1234567890);
    await saveState();

    const raw = JSON.parse(await fs.readFile(tmpState, 'utf8'));
    assert.ok(raw.postedUris.includes('at://test/post/persist'));
    assert.equal(raw.tweetMap['at://test/post/persist'], '99999');
    assert.equal(raw.cursor, 1234567890);
  });

  it('should prune old URIs beyond maxStoredUris', () => {
    for (let i = 0; i < 10; i++) {
      trackUri(`at://test/post/${i}`, `tweet-${i}`);
    }
    assert.equal(isPosted('at://test/post/0'), false);
    assert.equal(isPosted('at://test/post/4'), false);
    assert.equal(isPosted('at://test/post/5'), true);
    assert.equal(isPosted('at://test/post/9'), true);
    assert.equal(getTweetId('at://test/post/0'), null);
    assert.equal(getTweetId('at://test/post/9'), 'tweet-9');
  });

  it('should manage cursor', () => {
    assert.equal(getCursor(), null);
    setCursor(999);
    assert.equal(getCursor(), 999);
  });
});
