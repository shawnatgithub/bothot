import 'server-only';
import { Redis } from '@upstash/redis';

const globalForRedis = globalThis as unknown as {
  upstashRedis?: Redis;
};

/**
 * Returns the Upstash REST client, or null when credentials are not
 * configured. Callers must degrade gracefully (skip dedup / rate limiting)
 * instead of failing requests when Redis is unavailable.
 */
export function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return null;
  }
  globalForRedis.upstashRedis ??= new Redis({ url, token });
  return globalForRedis.upstashRedis;
}
