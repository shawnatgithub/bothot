import { getRedis } from '@/lib/redis';

export type PublicRateLimitDecision = 'allowed' | 'limited' | 'unavailable';

export async function checkPublicRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<PublicRateLimitDecision> {
  try {
    const redis = getRedis();
    if (!redis) return 'unavailable';

    const [count, expireResult] = (await redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds, 'NX')
      .exec()) as unknown as [unknown, unknown];

    if (
      typeof count !== 'number' ||
      !Number.isInteger(count) ||
      count < 1 ||
      (expireResult !== 0 && expireResult !== 1)
    ) {
      return 'unavailable';
    }
    return count > limit ? 'limited' : 'allowed';
  } catch {
    return 'unavailable';
  }
}
