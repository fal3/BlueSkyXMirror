# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Persist new posts and reposts atomically with the resume cursor. Restore failed deliveries across restarts, hold uncertain sends for reconciliation and keep replies behind their parent.
- Add offline demo, dry run, local JSON destination and pending counts. Docker users should [migrate the state file](docs/recovery.md) before the first start.

## [1.0.1] - 2026-11-29

### Fixed
- Resolve 4 npm dependency vulnerabilities (`ws` `GHSA-58qx-3vcg-4xpx` / `GHSA-96hv-2xvq-fx4p`, `brace-expansion`, `js-yaml`, `@humanfs/node`) and upgrade `eslint` to v10
- Mirror media-only, link-only, and quote-only Bluesky posts (with empty `record.text`) instead of skipping them, and unwrap `recordWithMedia#view` media on reposts
- Update `xurl` repository links, installation commands, OAuth 2.0 setup flow (`xdevplatform/xurl`), Docker image `xurl` install, and `~/.xurl` auth directory mount
- Add Node.js 24 LTS to CI test matrix

## [1.0.0] - 2026-03-26

### Added
- Real-time mirroring via Bluesky Jetstream WebSocket
- Text post mirroring with 280-char truncation
- Image mirroring with optional ffmpeg watermark
- Video mirroring (HLS download → MP4 transcode) with optional watermark
- Repost mirroring as "RT @handle: text" format
- Self-reply threading (tracks bsky_uri → x_tweet_id mapping)
- Quote post support (appends Bluesky link)
- External link embed passthrough
- Configurable reply filtering (self/all/none)
- State persistence with JSON file (survives restarts)
- Exponential backoff retries with rate limit awareness
- Graceful shutdown on SIGINT/SIGTERM
- Auto-reconnect on WebSocket disconnect with backoff
- Health check HTTP endpoints (/healthz, /readyz)
- Docker support with docker-compose
- setup.sh for automated deployment
- Comprehensive test suite using node:test
- ESLint configuration
- CI/CD with GitHub Actions
