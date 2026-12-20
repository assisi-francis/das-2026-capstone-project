// Build 9: in-memory per-IP rate limiter for sensitive endpoints (login, check-in).

import { DomainError } from '../domain/errors.js';

export function getClientIp(request) {
  const forwarded = request.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim() !== '') {
    return forwarded.split(',', 1)[0].trim();
  }
  return request.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter({ max = 20, windowMs = 60_000, now = Date.now } = {}) {
  const buckets = new Map();

  function prune(currentMs) {
    if (buckets.size < 1000) return;
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= currentMs) buckets.delete(key);
    }
  }

  return {
    check(key) {
      const currentMs = now();
      prune(currentMs);
      let entry = buckets.get(key);
      if (!entry || entry.resetAt <= currentMs) {
        entry = { count: 0, resetAt: currentMs + windowMs };
        buckets.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - currentMs) / 1000));
        return { allowed: false, retryAfterSeconds, remaining: 0 };
      }
      return { allowed: true, retryAfterSeconds: 0, remaining: max - entry.count };
    },

    assertAllowed(request, scope = 'default') {
      const result = this.check(`${scope}:${getClientIp(request)}`);
      if (!result.allowed) {
        throw new DomainError(
          'RATE_LIMITED',
          `Too many requests. Try again in ${result.retryAfterSeconds}s.`,
          { retryAfterSeconds: result.retryAfterSeconds },
        );
      }
      return result;
    },
  };
}
