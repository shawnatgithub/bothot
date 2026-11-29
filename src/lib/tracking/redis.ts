import { randomBytes } from 'node:crypto';
import { getRedis } from '@/lib/redis';

export type RateLimitDecision = 'allowed' | 'limited' | 'unavailable';
export type DedupResult =
  | { status: 'claimed'; token: string }
  | { status: 'duplicate' }
  | { status: 'unavailable' };

const RELEASE_DEDUP_SCRIPT =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

export async function checkRateLimit(
  ipDigest: string,
  limit: number,
): Promise<RateLimitDecision> {
  const redis = getRedis();
  if (!redis) return 'unavailable';

  try {
    const key = `tracking:rl:${ipDigest}`;
    const [count] = (await redis
      .multi()
      .incr(key)
      .expire(key, 60, 'NX')
      .exec()) as unknown as [number, 0 | 1];
    return count > limit ? 'limited' : 'allowed';
  } catch {
    return 'unavailable';
  }
}

export async function claimDedup(
  botId: string,
  dedupDigest: string,
): Promise<DedupResult> {
  const redis = getRedis();
  if (!redis) return { status: 'unavailable' };

  try {
    const token = randomBytes(24).toString('hex');
    const claimed = await redis.set(`ob:${botId}:${dedupDigest}`, token, {
      nx: true,
      px: 86_400_000,
    });
    if (claimed === 'OK') return { status: 'claimed', token };
    if (claimed === null) return { status: 'duplicate' };
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function releaseDedup(
  botId: string,
  dedupDigest: string,
  token: string,
): Promise<void> {
  try {
    const redis = getRedis();
    if (!redis) return;
    await redis.eval(RELEASE_DEDUP_SCRIPT, [`ob:${botId}:${dedupDigest}`], [token]);
  } catch {
    // Compensation is best-effort; the original database error must be preserved.
  }
}
