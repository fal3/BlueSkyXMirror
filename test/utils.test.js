import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/utils.js';

describe('withRetry', () => {
  it('should return on first success', async () => {
    const result = await withRetry(() => Promise.resolve('ok'), 'test', 3);
    assert.equal(result, 'ok');
  });

  it('should retry on failure then succeed', async () => {
    let attempts = 0;
    const result = await withRetry(() => {
      attempts++;
      if (attempts < 3) throw new Error('fail');
      return Promise.resolve('recovered');
    }, 'test', 3);
    assert.equal(result, 'recovered');
    assert.equal(attempts, 3);
  });

  it('should throw after max retries', async () => {
    await assert.rejects(
      () => withRetry(() => { throw new Error('always fail'); }, 'test', 1),
      { message: 'always fail' },
    );
  });
});
