---
name: Bug Report
about: Something isn't working correctly
title: "[BUG] "
labels: bug
assignees: ''
---

## Describe the bug
A clear description of what's going wrong.

## Steps to reproduce
1. Configure with '...'
2. Run '...'
3. See error

## Expected behavior
What should have happened.

## Logs
```
Paste relevant log output here (redact any API keys/tokens).
```

## Environment
- Node.js version: 
- OS: 
- xurl version: 
- ffmpeg version (if media-related): 
- Docker (yes/no): 

## Health check output
```bash
curl http://localhost:8080/healthz
```
```json
# paste response here
```

## Configuration (redact secrets)
```env
BSKY_DID=
MIRROR_REPOSTS=
MIRROR_REPLIES=
WATERMARK_ENABLED=
```
