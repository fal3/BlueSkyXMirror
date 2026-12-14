import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';

const main = fileURLToPath(new URL('../src/index.js', import.meta.url));
const reconcile = fileURLToPath(new URL('../src/reconcile.js', import.meta.url));
const did = 'did:plc:fixture';
const uri = key => `at://${did}/app.bsky.feed.post/${key}`;
const inputs = ['A', 'B', 'C', 'D', 'E'].map((key, index) => ({
  time_us: (index + 1) * 1000000, kind: 'commit', did,
  commit: { collection: 'app.bsky.feed.post', rkey: key, operation: 'create', record: { text: key } },
}));
inputs[4].commit.record.reply = { parent: { uri: uri('A') } };

async function fixture(t, events = inputs) {
  const dir = await mkdtemp(join(tmpdir(), 'mirror-test-'));
  const state = join(dir, 'state.json');
  const attempts = join(dir, 'attempts');
  // Empty PATH apart from our fixture. A real xurl executable can never run.
  const env = { HOME: dir, PATH: dir, BSKY_DID: did, BSKY_HANDLE: 'demo.invalid',
    STATE_FILE: state, XURL_APP: 'test-only', MAX_RETRIES: '0', HEALTH_PORT: '0', ATTEMPTS: attempts };
  await writeFile(join(dir, 'xurl'), [
    '#!/bin/sh',
    'echo "$1 $2" >> "$ATTEMPTS"',
    'if [ "$2" = A ] && [ "$ROUND" = 1 ]; then echo \'{"status":429}\' >&2; exit 1; fi',
    'if [ "$2" = C ]; then echo \'{"data":{}}\'; exit 0; fi',
    'if [ "$2" = D ]; then echo "connection lost" >&2; exit 1; fi',
    'if [ "$2" = A ]; then echo \'{"data":{"id":"123"}}\'; exit 0; fi',
    'echo \'{"data":{"id":"456"}}\'',
  ].join('\n') + '\n', { mode: 0o700 });

  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(async () => {
    for (const client of server.clients) client.terminate();
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  await once(server, 'listening');
  env.JETSTREAM_URL = `ws://127.0.0.1:${server.address().port}/subscribe`;
  const cursors = [];
  server.on('connection', (socket, req) => {
    const cursor = Number(new URL(req.url, env.JETSTREAM_URL).searchParams.get('cursor'));
    cursors.push(cursor);
    for (const item of events) if (item.time_us >= cursor) socket.send(JSON.stringify(item));
  });

  async function run(args, extra, until) {
    const child = spawn(process.execPath, args, { cwd: dir, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = once(child, 'close');
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
    const deadline = Date.now() + 15000;
    try {
      while (Date.now() < deadline && child.exitCode === null) {
        if (until && until(output)) break;
        await delay(25);
      }
      if (until) assert.ok(until(output), output);
      else assert.equal(child.exitCode, 0, output);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
      const [code] = await closed;
      assert.equal(code, 0, output);
    }
    return output;
  }
  return { dir, run, cursors, state, attempts };
}

test('a restart retries A and posts its reply once, while C and D await reconciliation', async t => {
  const { run, state, attempts, cursors } = await fixture(t);
  await run([main], { ROUND: '1' }, output => output.includes('Delivery uncertain for ' + uri('D')));
  const first = JSON.parse(await readFile(state, 'utf8'));
  assert.equal(first.cursor, 5000000);
  assert.deepEqual(first.postedUris, [uri('B')]);
  assert.equal(first.pending[uri('A')].status, 'failed');
  assert.equal(first.pending[uri('E')].status, 'queued');
  const list = await run([reconcile, 'list'], {});
  assert.ok(list.includes(uri('C')) && list.includes(uri('D')));
  await run([main], { ROUND: '2' }, output => cursors.length === 2 && output.includes('Recorded ' + uri('E')));
  const second = JSON.parse(await readFile(state, 'utf8'));
  assert.equal(cursors[1], 5000000);
  assert.deepEqual(second.postedUris, [uri('B'), uri('A'), uri('E')]);
  assert.equal(second.pending[uri('C')].status, 'uncertain');
  assert.equal(second.pending[uri('D')].status, 'uncertain');
  assert.deepEqual((await readFile(attempts, 'utf8')).trim().split('\n'),
    ['post A', 'post B', 'post C', 'post D', 'post A', 'reply 123']);
  await run([reconcile, 'sent', uri('C'), '999'], {});
  assert.equal(JSON.parse(await readFile(state, 'utf8')).tweetMap[uri('C')], '999');
});

test('inclusive replay skips an aged-out neighbor but accepts new events at the cursor', async t => {
  const events = [{ ...inputs[0], time_us: 99 }, { ...inputs[1], time_us: 100 }];
  const { run, state, attempts, cursors } = await fixture(t, events);
  const env = { MAX_STORED_URIS: '1' };
  await run([main], env, output => output.includes('Recorded ' + uri('B')));
  assert.deepEqual(JSON.parse(await readFile(state, 'utf8')).postedUris, [uri('B')]);

  const late = structuredClone(events[1]);
  late.commit.rkey = 'F';
  late.commit.record.text = 'F';
  events.push(late);
  await run([main], env, output => output.includes('Recorded ' + uri('F')));
  assert.deepEqual((await readFile(attempts, 'utf8')).trim().split('\n'), ['post A', 'post B', 'post F']);
  assert.deepEqual(cursors, [0, 100]);
  assert.deepEqual(JSON.parse(await readFile(state, 'utf8')).boundary, [uri('B'), uri('F')]);
});

test('preview requires no X account, avoids media and never touches production state', async t => {
  const { run, dir, state } = await fixture(t);
  await writeFile(state, 'deliberately not a snapshot');
  const original = await readdir(dir);
  const preview = await run([main, '--dry-run'], { XURL_APP: '' }, output => output.includes('Preview ' + uri('E')));
  assert.match(preview, /dry run/);
  assert.equal(await readFile(state, 'utf8'), 'deliberately not a snapshot');
  assert.deepEqual(await readdir(dir), original);
  const demo = await run([main, '--demo'], { BSKY_DID: '', XURL_APP: '' });
  assert.match(demo, /threaded reply/);
  assert.deepEqual(await readdir(dir), original);
});
