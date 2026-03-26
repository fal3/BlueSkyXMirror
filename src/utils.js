export function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

export function logError(msg) {
  console.error(`[${new Date().toISOString()}] ERROR: ${msg}`);
}

export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Retry with exponential backoff. Rate-limit (429) errors use longer delays.
 */
export async function withRetry(fn, label, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isRateLimit = err.message?.includes('429') || err.message?.includes('rate');
      const delay = isRateLimit
        ? Math.min(60_000, 15_000 * Math.pow(2, attempt))
        : Math.min(30_000, 2_000 * Math.pow(2, attempt));

      if (attempt === maxRetries) {
        logError(`${label} failed after ${maxRetries + 1} attempts: ${err.message}`);
        throw err;
      }
      log(`${label} attempt ${attempt + 1} failed (${err.message}), retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }
}
