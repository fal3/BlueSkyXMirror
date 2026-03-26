import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Config needs to be loaded before media import
process.env.BSKY_DID = process.env.BSKY_DID || 'did:plc:testdid123';
process.env.XURL_APP = process.env.XURL_APP || 'test-app';

const { extractImages, extractVideo } = await import('../src/media.js');

const DID = 'did:plc:abc123';

describe('extractImages', () => {
  it('should return empty array for posts without embeds', () => {
    assert.deepEqual(extractImages({}, DID), []);
    assert.deepEqual(extractImages({ embed: null }, DID), []);
  });

  it('should extract images from app.bsky.embed.images', () => {
    const record = {
      embed: {
        $type: 'app.bsky.embed.images',
        images: [
          { image: { ref: { $link: 'bafkreiaaaa' } }, alt: 'A photo' },
          { image: { ref: { $link: 'bafkreibbbb' } }, alt: '' },
        ],
      },
    };
    const result = extractImages(record, DID);
    assert.equal(result.length, 2);
    assert.ok(result[0].url.includes('bafkreiaaaa'));
    assert.ok(result[0].url.includes(DID));
    assert.equal(result[0].alt, 'A photo');
    assert.equal(result[1].alt, '');
  });

  it('should extract images from recordWithMedia', () => {
    const record = {
      embed: {
        $type: 'app.bsky.embed.recordWithMedia',
        media: {
          $type: 'app.bsky.embed.images',
          images: [{ image: { ref: { $link: 'bafkreicccc' } }, alt: 'test' }],
        },
      },
    };
    const result = extractImages(record, DID);
    assert.equal(result.length, 1);
    assert.ok(result[0].url.includes('bafkreicccc'));
  });

  it('should handle images with plain ref string', () => {
    const record = {
      embed: {
        $type: 'app.bsky.embed.images',
        images: [{ image: { ref: 'bafkreidddd' }, alt: '' }],
      },
    };
    const result = extractImages(record, DID);
    assert.equal(result.length, 1);
    assert.ok(result[0].url.includes('bafkreidddd'));
  });
});

describe('extractVideo', () => {
  it('should return null for posts without video', () => {
    assert.equal(extractVideo({}, DID), null);
    assert.equal(extractVideo({ embed: { $type: 'app.bsky.embed.images' } }, DID), null);
  });

  it('should extract video URL from app.bsky.embed.video', () => {
    const record = {
      embed: {
        $type: 'app.bsky.embed.video',
        video: { ref: { $link: 'bafkreivideo' } },
      },
    };
    const result = extractVideo(record, DID);
    assert.ok(result.includes('bafkreivideo'));
    assert.ok(result.includes('playlist.m3u8'));
    assert.ok(result.includes(encodeURIComponent(DID)));
  });

  it('should extract video from recordWithMedia', () => {
    const record = {
      embed: {
        $type: 'app.bsky.embed.recordWithMedia',
        media: {
          $type: 'app.bsky.embed.video',
          video: { ref: { $link: 'bafkreivid2' } },
        },
      },
    };
    const result = extractVideo(record, DID);
    assert.ok(result.includes('bafkreivid2'));
  });
});
