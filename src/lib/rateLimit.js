export function createRateLimiter({ limit, windowMs, now = Date.now } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('Rate limit must be a positive whole number');
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) throw new TypeError('Rate-limit window must be a positive whole number');
  if (typeof now !== 'function') throw new TypeError('Rate-limit clock must be a function');

  const clients = new Map();
  let callsSinceCleanup = 0;

  return Object.freeze({
    consume(key) {
      if (typeof key !== 'string' || !key) throw new TypeError('Rate-limit key is required');
      const currentTime = now();
      if (!Number.isSafeInteger(currentTime) || currentTime < 0) throw new TypeError('Rate-limit clock returned an invalid time');

      if (++callsSinceCleanup >= 256) {
        for (const [client, state] of clients) {
          if (state.windowEndsAt <= currentTime) clients.delete(client);
        }
        callsSinceCleanup = 0;
      }

      let state = clients.get(key);
      if (!state || state.windowEndsAt <= currentTime) {
        state = { count: 0, windowEndsAt: currentTime + windowMs };
        clients.set(key, state);
      }
      if (state.count >= limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((state.windowEndsAt - currentTime) / 1000)),
        };
      }
      state.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    },
  });
}
