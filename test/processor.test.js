import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// We need config loaded first, so set env vars before import
process.env.BSKY_DID = 'did:plc:testdid123';
process.env.XURL_APP = 'test-app';
process.env.BSKY_HANDLE = 'test.bsky.social';

const { buildText } = await import('../src/processor.js');

describe('buildText', () => {
  it('should return plain text for simple posts', () => {
    assert.equal(buildText({ text: 'Hello world' }), 'Hello world');
  });

  it('should truncate text longer than 280 chars', () => {
    const longText = 'A'.repeat(300);
    const result = buildText({ text: longText });
    assert.equal(result.length, 280);
    assert.ok(result.endsWith('...'));
  });

  it('should append external link embeds', () => {
    const record = {
      text: 'Check this out',
      embed: {
        $type: 'app.bsky.embed.external',
        external: { uri: 'https://example.com' },
      },
    };
    assert.equal(buildText(record), 'Check this out\nhttps://example.com');
  });

  it('should append quote post links', () => {
    const record = {
      text: 'Interesting',
      embed: {
        $type: 'app.bsky.embed.record',
        record: { uri: 'at://did:plc:abc/app.bsky.feed.post/xyz123' },
      },
    };
    const result = buildText(record);
    assert.ok(result.includes('https://bsky.app/profile/did:plc:abc/post/xyz123'));
  });

  it('should handle recordWithMedia quote posts', () => {
    const record = {
      text: 'Look at this',
      embed: {
        $type: 'app.bsky.embed.recordWithMedia',
        record: { record: { uri: 'at://did:plc:abc/app.bsky.feed.post/xyz' } },
        media: { $type: 'app.bsky.embed.images', images: [] },
      },
    };
    const result = buildText(record);
    assert.ok(result.includes('https://bsky.app/profile/did:plc:abc/post/xyz'));
  });

  it('should handle empty text', () => {
    assert.equal(buildText({}), '');
    assert.equal(buildText({ text: '' }), '');
  });

  it('should format link-only and quote-only posts without leading newlines', () => {
    assert.equal(
      buildText({
        text: '',
        embed: { $type: 'app.bsky.embed.external', external: { uri: 'https://example.com' } },
      }),
      'https://example.com',
    );
    assert.equal(
      buildText({
        text: '',
        embed: { $type: 'app.bsky.embed.record', record: { uri: 'at://did:plc:abc/app.bsky.feed.post/xyz123' } },
      }),
      'https://bsky.app/profile/did:plc:abc/post/xyz123',
    );
  });
});
