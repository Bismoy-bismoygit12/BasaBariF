import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

let lastSweepAt = 0;

function sweepExpiredBuckets(now: number): void {
  if (now - lastSweepAt < 60_000) return;
  lastSweepAt = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * Fixed-window limiter. The client key uses req.ip, which Express derives from X-Forwarded-For
 * only for trusted proxies (app.set('trust proxy', 1)), so callers cannot spoof their way out.
 * keyBy lets a limiter count per resource (for example per invite token) across all IPs.
 */
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyBy?: (req: Request) => string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    sweepExpiredBuckets(now);
    const subject = options.keyBy ? options.keyBy(req) : req.ip || 'unknown';
    const key = `${options.keyPrefix}:${subject}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.max) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: `Too many attempts. Please wait ${retryAfterSec} seconds before trying again.`,
      });
      return;
    }

    next();
  };
}

/** Test helper: clears every limiter's counters so test suites do not throttle each other. */
export function resetRateLimitsForTests(): void {
  buckets.clear();
}
