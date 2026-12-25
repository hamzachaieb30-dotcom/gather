'use strict';

/* GATHER - best-effort in-memory rate limiting per serverless instance.
   This slows down password guessing and email-form abuse; for strict global limits put a
   shared limiter in front (Vercel Firewall / Upstash Ratelimit / etc.). */

const { HttpError } = require('./http');

const BUCKETS_KEY = '__gatherRateBuckets_v1';

function buckets() {
  if (!globalThis[BUCKETS_KEY]) globalThis[BUCKETS_KEY] = new Map();
  return globalThis[BUCKETS_KEY];
}

function checkRateLimit(key, options) {
  const limit = Math.max(1, options.limit | 0);
  const windowMs = options.windowMs;
  const now = Date.now();
  const map = buckets();
  let bucket = map.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    map.set(key, bucket);
  }
  if (map.size > 5000) {
    map.forEach(function (b, k) { if (b.resetAt <= now) map.delete(k); });
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.', {
      headers: { 'Retry-After': String(retryAfter) },
      extra: { retryAfter: retryAfter }
    });
  }
}

function resetRateLimits() {
  buckets().clear();
}

module.exports = { checkRateLimit: checkRateLimit, resetRateLimits: resetRateLimits };
