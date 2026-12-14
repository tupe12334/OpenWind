import { createMiddleware } from "hono/factory";
import { Redis } from "ioredis";
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
} from "rate-limiter-flexible";
import type { MiddlewareHandler } from "hono";
import { env } from "@platform/config";
import { logger } from "@platform/logger";

const redis = new Redis(env.REDIS_URL, { lazyConnect: true });

redis.on("error", (err: unknown) => {
  logger.error({ error: String(err) }, "Rate limiter Redis error");
});

export interface RateLimitOptions {
  limit?: number;
  windowSeconds?: number;
  // Override limit for paths starting with these prefixes
  authLimit?: number;
}

function createLimiter(
  keyPrefix: string,
  points: number,
  duration: number,
): RateLimiterRedis {
  return new RateLimiterRedis({
    storeClient: redis,
    keyPrefix,
    points,
    duration,
    // If Redis is unavailable, fall back to per-process limits instead of
    // failing every request.
    insuranceLimiter: new RateLimiterMemory({ keyPrefix, points, duration }),
  });
}

export const rateLimit = (
  options: RateLimitOptions = {},
): MiddlewareHandler => {
  const windowSeconds = options.windowSeconds ?? 60;
  const apiLimiter = createLimiter(
    "rl:api",
    options.limit ?? 100,
    windowSeconds,
  );
  const authLimiter = createLimiter(
    "rl:auth",
    options.authLimit ?? 10,
    windowSeconds,
  );

  return createMiddleware(async (c, next) => {
    const isAuthRoute =
      c.req.path.startsWith("/auth") || c.req.path.startsWith("/api-keys");
    const limiter = isAuthRoute ? authLimiter : apiLimiter;

    // Key by tenant if authenticated, otherwise by IP
    const auth = c.get("auth") as { tenantId?: string } | undefined;
    const key =
      auth?.tenantId ??
      c.req.header("x-forwarded-for") ??
      c.req.header("x-real-ip") ??
      "unknown";

    let res: RateLimiterRes;
    let allowed = true;
    try {
      res = await limiter.consume(key);
    } catch (rejection) {
      // consume() rejects with RateLimiterRes when the limit is exceeded;
      // anything else is a real error.
      if (!(rejection instanceof RateLimiterRes)) throw rejection;
      res = rejection;
      allowed = false;
    }

    c.header("x-ratelimit-limit", String(limiter.points));
    c.header("x-ratelimit-remaining", String(res.remainingPoints));
    c.header(
      "x-ratelimit-reset",
      String(Math.ceil((Date.now() + res.msBeforeNext) / 1000)),
    );

    if (!allowed) {
      c.header("retry-after", String(Math.ceil(res.msBeforeNext / 1000)));
      return c.json(
        { error: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    await next();
    return;
  });
};
