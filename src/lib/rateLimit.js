import { DomainError } from "../domain/errors.js";

const DEFAULT_LIMITS = Object.freeze({
  signup: Object.freeze({ maxRequests: 5, windowMs: 15 * 60 * 1000 }),
  login: Object.freeze({ maxRequests: 10, windowMs: 15 * 60 * 1000 }),
  checkin: Object.freeze({ maxRequests: 30, windowMs: 15 * 60 * 1000 }),
});

function nowMilliseconds(now) {
  const value = now();
  return value instanceof Date ? value.getTime() : Number(value);
}

export function createRateLimiter(options = {}) {
  const clock = options.now ?? Date.now;
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const maxEntries = options.maxEntries ?? 10_000;
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new TypeError("maxEntries must be a positive whole number");
  }
  const buckets = new Map();

  function consume(scope, ipAddress = "unknown") {
    const policy = limits[scope];
    if (
      !policy ||
      !Number.isInteger(policy.maxRequests) ||
      policy.maxRequests < 1 ||
      !Number.isFinite(policy.windowMs) ||
      policy.windowMs < 1
    ) {
      throw new TypeError(`Invalid rate-limit policy for ${scope}`);
    }

    const now = nowMilliseconds(clock);
    if (!Number.isFinite(now)) {
      throw new TypeError("Rate-limit clock must return a finite timestamp");
    }
    const key = `${scope}:${ipAddress}`;
    let bucket = buckets.get(key);
    if (!bucket && buckets.size >= maxEntries) {
      for (const [entryKey, entry] of buckets) {
        if (now - entry.startedAt >= limits[entry.scope].windowMs) {
          buckets.delete(entryKey);
        }
      }
      if (buckets.size >= maxEntries) {
        return { allowed: false, remaining: 0, retryAfterMs: policy.windowMs };
      }
    }
    if (!bucket || now - bucket.startedAt >= policy.windowMs) {
      bucket = { startedAt: now, count: 0, scope };
      buckets.set(key, bucket);
    }

    if (bucket.count >= policy.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, policy.windowMs - (now - bucket.startedAt)),
      };
    }

    bucket.count += 1;
    return {
      allowed: true,
      remaining: policy.maxRequests - bucket.count,
      retryAfterMs: 0,
    };
  }

  return { consume, size: () => buckets.size };
}

export function enforceRateLimit(limiter, scope, request) {
  const result = limiter.consume(scope, request.socket?.remoteAddress ?? "unknown");
  if (!result.allowed) {
    throw new DomainError(
      "Too many requests. Try again later.",
      "RATE_LIMITED",
      { retryAfterMs: result.retryAfterMs },
    );
  }
}

export default createRateLimiter;

