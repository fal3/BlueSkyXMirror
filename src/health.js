import http from 'node:http';
import { log } from './utils.js';
import { getCursor, pendingCounts } from './state.js';

const startTime = Date.now();
let lastEventTime = null;

export function recordEvent() {
  lastEventTime = Date.now();
}

/**
 * GET /healthz → 200 always (liveness)
 * GET /readyz  → 200 if receiving events, 503 if stale (>5min)
 */
export function startHealthServer(port = 8080) {
  if (!port || port <= 0) return null;

  const server = http.createServer((req, res) => {
    const status = {
      status: 'ok',
      uptime: Math.floor((Date.now() - startTime) / 1000),
      cursor: getCursor(),
      pending: pendingCounts(),
      lastEvent: lastEventTime ? new Date(lastEventTime).toISOString() : null,
      lastEventAgo: lastEventTime ? Math.floor((Date.now() - lastEventTime) / 1000) : null,
    };

    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status));
    } else if (req.url === '/readyz') {
      const stale = lastEventTime && (Date.now() - lastEventTime) > 300_000;
      const code = (!lastEventTime || stale) ? 503 : 200;
      status.status = code === 200 ? 'ready' : 'not_ready';
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status));
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  server.listen(port, () => {
    log(`Health check server listening on :${port} (/healthz, /readyz)`);
  });

  return server;
}
