import { FastifyRequest, FastifyReply } from 'fastify';

export interface RateLimitOptions {
  max: number;
  windowMs: number;
  keyFn?: (request: FastifyRequest) => string;
  enableInTest?: boolean;
  message?: string;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

/**
 * Lightweight zero-dependency in-memory fixed-window rate limiter preHandler hook.
 * Skips enforcement in NODE_ENV === 'test' unless enableInTest is explicitly true.
 */
export function createRateLimitHook(options: RateLimitOptions) {
  const {
    max,
    windowMs,
    keyFn = (req) => req.ip || 'unknown',
    enableInTest = false,
    message = 'Too many requests. Please try again later.',
  } = options;

  const store = new Map<string, RateLimitEntry>();
  let lastCleanup = Date.now();

  return async function rateLimitHook(request: FastifyRequest, reply: FastifyReply) {
    if (process.env.NODE_ENV === 'test' && !enableInTest) {
      return;
    }

    const now = Date.now();

    // Periodically purge expired buckets to prevent unbounded memory growth
    if (store.size > 500 && now - lastCleanup > windowMs) {
      lastCleanup = now;
      for (const [k, entry] of store.entries()) {
        if (entry.resetAt <= now) {
          store.delete(k);
        }
      }
    }

    const key = keyFn(request);
    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }

    existing.count += 1;
    if (existing.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      reply.header('Retry-After', String(retryAfterSec));
      return reply.status(429).send({
        error: message,
        retryAfterSeconds: retryAfterSec,
      });
    }
  };
}
