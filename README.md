# BlueSkyXMirror

[![CI](https://github.com/fal3/BlueSkyXMirror/actions/workflows/ci.yml/badge.svg)](https://github.com/fal3/BlueSkyXMirror/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)
[![Docker](https://img.shields.io/badge/docker-ready-blue.svg)](Dockerfile)

Mirror any Bluesky account's posts to X (Twitter) in real-time. Uses Bluesky's [Jetstream](https://docs.bsky.app/blog/jetstream) WebSocket API for instant delivery and [xurl](https://github.com/xdevplatform/xurl) CLI for posting to X. Supports text posts, images, videos, reposts, self-reply threading, quote posts, link embeds, and optional watermarking.

## Try it without accounts

From a checkout, use Node.js 20 or newer.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
```

The offline demo previews a synthetic post and reply in memory. To preview a real public Bluesky feed with no X credentials, run `BSKY_DID=did:plc:YOUR_DID npm start -- --dry-run`. This contacts Jetstream. It skips media downloads, repost lookups and all publication. Preview text goes to your terminal. Neither mode reads or modifies the delivery snapshot.

For a local export, set `DESTINATION=outbox` and a source DID. Each create event becomes a JSON document in `OUTBOX_DIR`, named by a stable SHA-256 of the source URI. Read [recovery and local export](docs/recovery.md) before switching destinations or upgrading an existing mirror.

## Features

- **Real-time** — WebSocket-based, not polling. Posts appear on X within seconds.
- **Images** — Downloads from Bluesky CDN, optional watermark, uploads to X.
- **Videos** — Downloads HLS playlist, transcodes to MP4, optional watermark.
- **Self-reply threading** — Maintains thread structure on X.
- **Reposts** — Posts as "RT @handle: text" with original media.
- **Quote posts** — Includes link to original Bluesky post.
- **Link embeds** — Passes through external URLs.
- **State persistence** — Save pending work with the cursor. Retry rejections after restart, hold ambiguous sends for review and wait for a real parent ID before threading.
- **Auto-reconnect** — Exponential backoff on WebSocket disconnect.
- **Health checks** — HTTP `/healthz` and `/readyz` endpoints.
- **Configurable** — Reply filtering, watermark text, repost toggle, all via env vars.

## Prerequisites

| Tool | Version | Required | Purpose |
|------|---------|----------|---------|
| [Node.js](https://nodejs.org) | ≥ 20 | ✅ | Runtime |
| [xurl](https://github.com/xdevplatform/xurl) | latest | X only | Post to X |
| [ffmpeg](https://ffmpeg.org) | any | ❌ | Media watermarking (optional) |

## Quick Start

The commands below preview public Bluesky activity. Use an account you have permission to mirror. For a new live deployment, check the source, X account and state directory before starting. **With the default destination, `npm start` without `--dry-run` can publish to X.** The Docker and systemd examples also start the live worker unless you set `DRY_RUN=true`.

### With the setup script

```bash
git clone https://github.com/fal3/BlueSkyXMirror.git
cd BlueSkyXMirror
./setup.sh --handle YOUR_HANDLE --xurl-app my-mirror
npm start -- --dry-run
```

### Manual setup

```bash
git clone https://github.com/fal3/BlueSkyXMirror.git
cd BlueSkyXMirror
npm ci
cp .env.example .env
# Edit .env with your settings (see Configuration below)
npm start -- --dry-run
```

## Finding a Bluesky DID

Every Bluesky account has a DID (Decentralized Identifier). You need this to configure the mirror.

```bash
curl -s "https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=someone.bsky.social" | jq .did
```

Or use the setup script, which resolves it automatically from the handle.

## Configuration

All configuration is via environment variables or a `.env` file.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BSKY_DID` | ✅ | — | Bluesky DID to mirror (e.g., `did:plc:xxx`) |
| `XURL_APP` | X only | — | xurl app name for X authentication |
| `DRY_RUN` | ❌ | `false` | Preview without publication or state-file access |
| `DESTINATION` | ❌ | `x` | Choose `x` or `outbox` |
| `OUTBOX_DIR` | ❌ | `./outbox` | Local JSON destination |
| `BSKY_HANDLE` | ❌ | *(auto-resolved)* | Bluesky handle for display/watermark |
| `WATERMARK_ENABLED` | ❌ | `true` | Add watermark to images/videos |
| `WATERMARK_TEXT` | ❌ | `via Bluesky · @{handle}` | Custom watermark text |
| `MIRROR_REPOSTS` | ❌ | `true` | Mirror reposts |
| `MIRROR_REPLIES` | ❌ | `self` | `self` (own threads), `all`, or `none` |
| `STATE_FILE` | ❌ | `./state.json` | Atomic snapshot. Outbox defaults to `./outbox-state.json` |
| `MAX_RETRIES` | ❌ | `3` | Extra attempts for preparation operations and definite rejections |
| `HEALTH_PORT` | ❌ | `8080` | Health check HTTP port (0 to disable) |
| `MAX_STORED_URIS` | ❌ | `500` | Target history length. Pending parents and the cursor boundary are protected |
| `VIDEO_PROCESS_WAIT_MS` | ❌ | `15000` | Wait time after video upload for X processing |
| `RECONNECT_DELAY_MS` | ❌ | `5000` | Initial WebSocket reconnect delay |
| `JETSTREAM_URL` | ❌ | `wss://jetstream2.us-east.bsky.network/subscribe` | Compatible `/subscribe` endpoint with inclusive microsecond cursors |

## Setting Up xurl

See [docs/setup-xurl.md](docs/setup-xurl.md) for the complete guide. Quick version:

```bash
# 1. Install xurl
brew install --cask xdevplatform/tap/xurl    # macOS
# Linux (x86_64, pinned v1.3.4 + SHA-256 verified):
# curl -fsSL -o /tmp/xurl.tar.gz https://github.com/xdevplatform/xurl/releases/download/v1.3.4/xurl_Linux_x86_64.tar.gz
# echo "930b93e49d46664b8720fbdab3d16705641ba8c0c232b2f72b739ce635f57e43  /tmp/xurl.tar.gz" | sha256sum -c -
# sudo tar -xzf /tmp/xurl.tar.gz -C /usr/local/bin xurl && rm -f /tmp/xurl.tar.gz

# 2. Create an X Developer App at https://console.x.com
#    Enroll in Pay-per-use (Production), set permissions to Read+Write,
#    and set Callback URI to http://localhost:8080/callback

# 3. Register and authorize with xurl
xurl auth apps add my-mirror --client-id YOUR_CLIENT_ID --client-secret YOUR_CLIENT_SECRET
xurl auth oauth2 --app my-mirror

# 4. Check the registered account locally. Keep this output private.
xurl auth status
```

## Docker

### Build and run

Mount a directory so the snapshot can be atomically replaced. **Before upgrading**, stop the old instance, back up its state and copy the existing `state.json` into `./data/`. Ensure the container user can write there. Never start with a blank snapshot when migrating.

```bash
mkdir -p data
docker build -t bluesky-x-mirror .
docker run -d --name mirror \
  --env-file .env \
  -e STATE_FILE=/app/data/state.json \
  -v "$PWD/data:/app/data" \
  -v ~/.xurl:/home/node/.xurl \
  -p 8080:8080 \
  bluesky-x-mirror
```

### Docker Compose

```bash
cp .env.example .env
# Edit .env
docker compose up -d
```

## Running as a systemd Service

```ini
# /etc/systemd/system/bluesky-mirror.service
[Unit]
Description=BlueSkyXMirror
After=network.target

[Service]
Type=simple
User=mirror
WorkingDirectory=/opt/BlueSkyXMirror
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=10
EnvironmentFile=/opt/BlueSkyXMirror/.env

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now bluesky-mirror
sudo journalctl -u bluesky-mirror -f
```

## Health Checks

```bash
# Liveness — always 200 if process is running
curl http://localhost:8080/healthz

# Readiness — 200 if receiving events, 503 if stale (>5 min)
curl http://localhost:8080/readyz
```

Response:
```json
{
  "status": "ok",
  "uptime": 3600,
  "cursor": 1711500000000000,
  "pending": { "queued": 0, "failed": 0, "sending": 0, "uncertain": 0 },
  "lastEvent": "2026-03-26T20:00:00.000Z",
  "lastEventAgo": 5
}
```

## Agent Setup Guide

Start in a fresh checkout. These commands only install dependencies and preview a synthetic thread.

```bash
git clone https://github.com/fal3/BlueSkyXMirror.git
cd BlueSkyXMirror
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
```

For a public feed, [resolve the intended DID](#finding-a-bluesky-did) and substitute it below. The command connects to Jetstream and prints previews until you stop it. It needs no X app and leaves existing delivery state alone.

```bash
BSKY_DID=did:plc:YOUR_DID npm start -- --dry-run
```

Check [liveness](#health-checks) in another terminal. An idle account can have a healthy connection with no recent events. Before enabling publication, confirm the source and destination with the operator and follow the [upgrade steps](docs/recovery.md) for any existing mirror.

## Error Reference

| Error | Code | Cause | Fix |
|-------|------|-------|-----|
| `BSKY_DID is required` | EXIT 1 | Missing DID in config | Set `BSKY_DID` in `.env` |
| `XURL_APP is required` | EXIT 1 | Missing xurl app name | Set `XURL_APP` in `.env` |
| `Download failed: 404` | — | Bluesky media not found | Image/video was deleted; skipped automatically |
| `Download failed: 429` | — | Bluesky CDN rate limit | Auto-retried with backoff |
| `No media_id in upload response` | — | xurl upload failed | Check xurl app permissions (need Read+Write) |
| `xurl post failed: 403` | — | X API permission denied | Regenerate X app with Read+Write permissions |
| `xurl post failed: 429` | — | X API rate limit | Check [current limits](https://docs.x.com/x-api/fundamentals/rate-limits). Confirmed rejections retry with backoff. |
| `WebSocket closed (1006)` | — | Network interruption | Auto-reconnects with exponential backoff |
| `WebSocket error: ECONNREFUSED` | — | Jetstream server down | Auto-reconnects; try alternate Jetstream URL |
| `/readyz returns 503` | 503 | No events in >5 minutes | Check Jetstream connection; verify DID is correct |

## Known Limitations

- Check the X developer console for current rates and limits. The mirror cannot guarantee exactly-once remote delivery. Use one writer per state file and [reconcile uncertain sends](docs/recovery.md) before retrying.
- **280 character limit**: Long Bluesky posts are truncated with "..." at 277 chars.
- **No image alt text on X**: X's API doesn't support alt text via the upload endpoint used by xurl.
- **Video processing**: X needs ~15 seconds to process uploaded videos before they can be attached to tweets.
- **No DM mirroring**: Only public posts and reposts.
- **Single account**: Mirrors one Bluesky account per instance. Run multiple instances for multiple accounts.

## License

[MIT](LICENSE) © Alex Fallah
