# Contributing to BlueSkyXMirror

Thanks for your interest! Here's how to contribute.

## Development Setup

```bash
git clone https://github.com/fal3/BlueSkyXMirror.git
cd BlueSkyXMirror
npm install
cp .env.example .env
# Edit .env with your test credentials
```

## Code Style

- ESM imports (`import`/`export`, no `require`)
- Run `npm run lint` before committing
- No `var` — use `const` by default, `let` when mutation is needed
- Strict equality (`===`) always
- Prefix unused parameters with `_`

## Running Tests

```bash
npm test           # run all tests
npm run lint       # lint check
```

Tests use Node's built-in `node:test` runner — no external test framework needed.

## Project Structure

```
src/
├── index.js       # Entry point — startup, shutdown, handle resolution
├── config.js      # Environment variable loading and validation
├── jetstream.js   # Bluesky Jetstream WebSocket connection + reconnect
├── processor.js   # Post/repost formatting, filtering and media preparation
├── delivery.js    # Durable queue, destination dispatch and recovery
├── reconcile.js   # Offline reconciliation CLI for a stopped X mirror
├── media.js       # Image/video download, watermark, URL extraction
├── twitter.js     # xurl CLI wrapper (post, reply, upload)
├── state.js       # Atomic delivery state, pending records, cursor and ID map
├── health.js      # HTTP health check server (/healthz, /readyz)
└── utils.js       # Logging, sleep, retry with backoff
test/
├── config.test.js
├── delivery.test.js
├── restart.test.js
├── processor.test.js
├── media.test.js
├── state.test.js
└── utils.test.js
```

## Making Changes

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Make your changes
4. Run `npm run lint && npm test`
5. Commit with a descriptive message
6. Open a PR against `main`

## PR Guidelines

- One feature/fix per PR
- Include tests for new functionality
- Update README if you change configuration options
- Update CHANGELOG.md under `## [Unreleased]`

## Reporting Issues

Use the GitHub issue templates for bug reports and feature requests.
Include logs (with secrets redacted) for bug reports.

## Architecture Notes for AI Agents

If you're an AI agent modifying this codebase:

- **Config** is centralized in `src/config.js` — all env vars are loaded there
- **State** is managed by `src/state.js` — it's the single source of truth for what's been posted
- **Media processing** is isolated in `src/media.js` — extraction (pure) and download/watermark (side effects) are separate functions
- **Twitter API** calls go through `src/twitter.js` — it wraps the `xurl` CLI
- **Post queue** in `src/processor.js` ensures sequential processing for threading
- **Tests** use `node:test` — no mocking framework, tests import directly
- The config module calls `process.exit(1)` on validation failure — tests use dynamic `import()` with query strings to get fresh module evaluations
