import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mirror-delivery-'));
Object.assign(process.env, {
  BSKY_DID: 'did:plc:example', XURL_APP: 'fixture', MAX_RETRIES: '0', MAX_STORED_URIS: '2',
  MIRROR_REPOSTS: 'true', MIRROR_REPLIES: 'self', DRY_RUN: 'false', DESTINATION: 'x',
  STATE_FILE: path.join(folder, 'state.json'),
});
const { default: config } = await import('../src/config.js');
const { default: state, loadState, saveState, getTweetId, isPosted, pendingCounts } = await import('../src/state.js');
const { stage, drain, reconcile, rejection } = await import('../src/delivery.js');

const uri = key => `at://${config.bskyDid}/app.bsky.feed.post/${key}`;
function event(key, time, parent) {
  const record = { text: key };
  if (parent) record.reply = { parent: { uri: parent } };
  return { kind: 'commit', time_us: time, did: config.bskyDid,
    commit: { operation: 'create', collection: 'app.bsky.feed.post', rkey: key, record } };
}

const snapshot = async () => JSON.parse(await fs.readFile(config.stateFile, 'utf8'));

after(async () => fs.rm(folder, { recursive: true, force: true }));
beforeEach(async () => {
  config.destination = 'x';
  config.dryRun = false;
  config.maxRetries = 0;
  config.maxStoredUris = 2;
  await fs.rm(config.stateFile, { force: true });
  await loadState();
});

describe('durable deliveries', () => {
  it('persists before sending, retains a rejection and keeps unrelated work moving', async () => {
    await stage(event('A', 100));
    await stage(event('B', 200));
    await drain(async key => {
      const disk = await snapshot();
      assert.equal(disk.pending[key].status, 'sending');
      assert.equal(disk.cursor, 200);
      if (key === uri('A')) throw Object.assign(new Error(), { status: 429 });
      return '202';
    });
    assert.equal((await snapshot()).pending[uri('A')].status, 'failed');
    assert.equal(getTweetId(uri('B')), '202');
    await loadState();
    const attempts = [];
    await drain(async key => { attempts.push(key); return '101'; });
    assert.deepEqual(attempts, [uri('A')]);
    assert.equal(await stage(event('B', 200)), false);
    assert.deepEqual((await snapshot()).pending, {});
  });

  it('holds a child until a timed-out parent is reconciled, even across restarts', async () => {
    await stage(event('reply', 101, uri('root')));
    await stage(event('root', 100));
    config.maxRetries = 3;
    let calls = 0;
    await drain(async () => { calls++; throw Object.assign(new Error(), { code: 'ETIMEDOUT' }); });
    assert.equal(calls, 1);
    await loadState();
    await stage(event('root', 100));
    await drain(async () => { calls++; });
    assert.equal(calls, 1);
    assert.equal(state.cursor, 101);
    assert.deepEqual(pendingCounts(), { queued: 1, failed: 0, uncertain: 1, sending: 0 });
    assert.throws(() => reconcile('sent', uri('root'), 'unknown'));
    reconcile('sent', uri('root'), '1001');
    await saveState();
    await loadState();
    let reply;
    await drain(async (key, _commit, _payload, parent) => { reply = [key, parent]; return '1002'; });
    assert.deepEqual(reply, [uri('reply'), '1001']);
    assert.equal(getTweetId(uri('reply')), '1002');
  });

  it('recovers an interrupted public write as uncertain and requires an explicit retry', async () => {
    await stage(event('A', 100));
    state.pending[uri('A')].status = 'sending';
    await saveState();
    await loadState();
    assert.equal(state.pending[uri('A')].status, 'uncertain');
    assert.throws(() => reconcile('retry', uri('other')));
    reconcile('retry', uri('A'));
    await saveState();
    await loadState();
    await drain(async () => '11');
    assert.equal(getTweetId(uri('A')), '11');
  });

  it('does not let a legacy unknown ID become a reply target', async () => {
    const legacy = { postedUris: [uri('old')], cursor: '99', tweetMap: { [uri('old')]: 'unknown' } };
    await fs.writeFile(config.stateFile, JSON.stringify(legacy));
    await loadState();
    assert.equal(getTweetId(uri('old')), null);
    await stage(event('new', 102, uri('old')));
    await drain(async () => '99');
    assert.equal(isPosted(uri('new')), false);
    reconcile('sent', uri('old'), '547');
    await drain(async () => '99');
    assert.equal(isPosted(uri('new')), true);
  });

  it('keeps boundary IDs with identical timestamps even when history is pruned', async () => {
    config.maxStoredUris = 1;
    await Promise.all(['A', 'B', 'C'].map(key => stage(event(key, 500))));
    await drain(async () => '42');
    await loadState();
    for (const key of ['A', 'B', 'C']) assert.equal(await stage(event(key, 500)), false);
    assert.equal(state.postedUris.length, 1);
    assert.equal(state.cursor, 500);
    assert.equal((await fs.readdir(folder)).filter(f => f.endsWith('.tmp')).length, 0);
  });

  it('keeps a boundary-only parent until its last reply is resolved, including after restart', async () => {
    config.maxStoredUris = 1;
    await stage(event('A', 100));
    await stage(event('B', 100));
    await drain(async key => key === uri('A') ? '101' : '102');
    assert.deepEqual(state.postedUris, [uri('B')]);
    assert.deepEqual(state.boundary, [uri('A'), uri('B')]);

    await stage(event('first', 101, uri('A')));
    await stage(event('second', 102, uri('A')));
    await loadState();
    assert.equal(getTweetId(uri('A')), '101');
    assert.equal(await stage(event('A', 100)), false);
    const sent = [];
    await drain(async (key, _commit, _payload, parent) => {
      sent.push([key, parent]);
      if (key === uri('second')) throw new Error('lost response');
      return '103';
    });
    assert.deepEqual(sent, [[uri('first'), '101'], [uri('second'), '101']]);
    await loadState();
    assert.equal(getTweetId(uri('A')), '101');
    assert.equal(state.pending[uri('second')].status, 'uncertain');
    reconcile('sent', uri('second'), '104');
    await saveState();
    assert.deepEqual((await snapshot()).tweetMap, { [uri('second')]: '104' });
  });

  it('releases a pruned parent on reply deletion without evicting recent posts', async () => {
    config.maxStoredUris = 1;
    await stage(event('A', 100));
    await drain(async () => '101');
    await stage(event('B', 101));
    await stage(event('child', 102, uri('A')));
    await drain(async key => {
      if (key === uri('child')) throw Object.assign(new Error(), { status: 429 });
      return '102';
    });
    assert.equal(getTweetId(uri('A')), '101');
    assert.equal(getTweetId(uri('B')), '102');
    const removed = event('child', 102);
    removed.commit.operation = 'delete';
    await stage(removed);
    assert.deepEqual((await snapshot()).tweetMap, { [uri('B')]: '102' });
  });

  it('preserves the previous snapshot on a stray temp file and refuses corrupt or mismatched state', async () => {
    await stage(event('A', 1));
    await fs.writeFile(config.stateFile + '.orphan.tmp', '{');
    await loadState();
    assert.equal(state.cursor, 1);
    config.destination = 'outbox';
    await assert.rejects(loadState(), /destination changed/);
    config.destination = 'x';
    for (const raw of ['{', '{}', '{"postedUris":[],"pending":{"bad":{}}}']) {
      await fs.writeFile(config.stateFile, raw);
      await assert.rejects(loadState());
      assert.equal(await fs.readFile(config.stateFile, 'utf8'), raw);
    }
  });

  it('filters unrelated accounts and removes only unsent work on source deletion', async () => {
    assert.equal(await stage({ ...event('A', 100), did: 'did:plc:other' }), false);
    assert.equal(await stage(event('foreign', 1, 'at://did:plc:other/app.bsky.feed.post/post')), false);
    await stage(event('A', 2));
    const removed = event('A', 3);
    removed.commit.operation = 'delete';
    await stage(removed);
    assert.equal(state.cursor, 3);
    assert.deepEqual(state.pending, {});
  });

  it('routes reposts through the same durable delivery path', async t => {
    t.mock.method(globalThis, 'fetch', async () => ({
      ok: true, json: async () => ({ posts: [{ author: { handle: 'demo.invalid' }, record: { text: 'original' } }] }),
    }));
    const entry = event('share', 4);
    entry.commit.collection = 'app.bsky.feed.repost';
    entry.commit.record = { subject: { uri: uri('original') } };
    await stage(entry);
    let actual;
    await drain(async (_uri, _commit, payload) => { actual = payload.text; return '901'; });
    assert.equal(actual, 'RT @demo.invalid:\noriginal');
    assert.equal(await stage(entry), false);
    assert.equal(state.postedUris.length, 1);
  });

  it('writes one local document per URI without calling another service', async () => {
    config.destination = 'outbox';
    config.outbox = path.join(folder, 'outbox');
    await loadState();
    await stage(event('A', 20));
    const before = await snapshot();
    await drain();
    const id = getTweetId(uri('A'));
    const file = path.join(config.outbox, id + '.json');
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).record.text, 'A');
    before.pending[uri('A')].status = 'sending';
    await fs.writeFile(config.stateFile, JSON.stringify(before));
    await loadState();
    await drain();
    assert.deepEqual(await fs.readdir(config.outbox), [id + '.json']);
  });

  it('separates explicit rejections from ambiguous transports and post text', () => {
    for (const error of [{ status: 408 }, { status: 503 }, { code: 1 }, { signal: 'SIGKILL' },
      { message: 'command xurl post HTTP error: 400' }, { stdout: '{"data":{"id":"1"}}', status: 400 }]) {
      assert.equal(rejection(error), false);
    }
    for (const error of [{ code: 'ENOENT' }, { stdout: '{"status":429}' }, { stderr: 'HTTP error: 400 Bad Request' }]) {
      assert.equal(rejection(error), true);
    }
  });
});
