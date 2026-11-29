import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  getRedis: vi.fn(),
  exec: vi.fn(),
  incr: vi.fn(),
  expire: vi.fn(),
  set: vi.fn(),
  eval: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({ getRedis: boundary.getRedis }));

import { checkRateLimit, claimDedup, releaseDedup } from '../../../src/lib/tracking/redis';

function redis() {
  const transaction = {
    incr: boundary.incr,
    expire: boundary.expire,
    exec: boundary.exec,
  };
  boundary.incr.mockReturnValue(transaction);
  boundary.expire.mockReturnValue(transaction);
  return { multi: vi.fn(() => transaction), set: boundary.set, eval: boundary.eval };
}

beforeEach(() => {
  vi.resetAllMocks();
  boundary.getRedis.mockReturnValue(redis());
});

describe('tracking redis', () => {
  it('increments and sets expiry atomically only on first use', async () => {
    boundary.exec.mockResolvedValue([1, 1]);

    await expect(checkRateLimit('digest', 30)).resolves.toBe('allowed');
    expect(boundary.incr).toHaveBeenCalledWith('tracking:rl:digest');
    expect(boundary.expire).toHaveBeenCalledWith('tracking:rl:digest', 60, 'NX');
    expect(boundary.exec).toHaveBeenCalledTimes(1);
  });

  it('marks the request limited above the configured threshold', async () => {
    boundary.exec.mockResolvedValue([31, 0]);

    await expect(checkRateLimit('digest', 30)).resolves.toBe('limited');
  });

  it('claims dedup keys with an owned token and 24 hour NX expiry', async () => {
    boundary.set.mockResolvedValue('OK');

    const result = await claimDedup('bot-1', 'digest');

    expect(result).toEqual({
      status: 'claimed',
      token: expect.stringMatching(/^[0-9a-f]{48}$/),
    });
    expect(boundary.set).toHaveBeenCalledWith(
      'ob:bot-1:digest',
      expect.stringMatching(/^[0-9a-f]{48}$/),
      {
        nx: true,
        px: 86_400_000,
      },
    );
  });

  it('atomically releases a dedup key only while its owned token matches', async () => {
    boundary.eval.mockResolvedValue(1);

    await expect(releaseDedup('bot-1', 'digest', 'owned-token')).resolves.toBeUndefined();

    expect(boundary.eval).toHaveBeenCalledWith(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
      ['ob:bot-1:digest'],
      ['owned-token'],
    );
  });

  it('creates distinct ownership tokens for separate claims', async () => {
    boundary.set.mockResolvedValue('OK');

    const first = await claimDedup('bot-1', 'digest');
    const second = await claimDedup('bot-1', 'digest');

    if (first.status !== 'claimed' || second.status !== 'claimed') {
      throw new Error('Expected both dedup claims to succeed');
    }
    expect(first.token).not.toBe(second.token);
  });

  it('does not delete a replacement claim when releasing a stale token', async () => {
    const stored = new Map([['ob:bot-1:digest', 'replacement-token']]);
    boundary.eval.mockImplementation(async (_script: string, keys: string[], args: string[]) => {
      const key = keys[0];
      if (stored.get(key) !== args[0]) return 0;
      stored.delete(key);
      return 1;
    });

    await releaseDedup('bot-1', 'digest', 'stale-token');

    expect(stored.get('ob:bot-1:digest')).toBe('replacement-token');
    expect(boundary.eval).toHaveBeenCalledTimes(1);
  });

  it('keeps compensation best-effort when Redis is missing or fails', async () => {
    boundary.eval.mockRejectedValue(new Error('network'));

    await expect(releaseDedup('bot-1', 'digest', 'owned-token')).resolves.toBeUndefined();
    expect(boundary.eval).toHaveBeenCalledTimes(1);

    boundary.getRedis.mockReturnValue(null);
    await expect(releaseDedup('bot-1', 'digest', 'owned-token')).resolves.toBeUndefined();
    expect(boundary.eval).toHaveBeenCalledTimes(1);
  });

  it('keeps compensation best-effort when Redis client construction fails', async () => {
    boundary.getRedis.mockImplementation(() => {
      throw new Error('invalid Redis configuration');
    });

    await expect(releaseDedup('bot-1', 'digest', 'owned-token')).resolves.toBeUndefined();
    expect(boundary.eval).not.toHaveBeenCalled();
  });

  it('distinguishes duplicates from unavailable Redis', async () => {
    boundary.set.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('network'));

    await expect(claimDedup('bot-1', 'digest')).resolves.toEqual({ status: 'duplicate' });
    await expect(claimDedup('bot-1', 'digest')).resolves.toEqual({ status: 'unavailable' });
    boundary.getRedis.mockReturnValue(null);
    await expect(checkRateLimit('digest', 30)).resolves.toBe('unavailable');
    await expect(claimDedup('bot-1', 'digest')).resolves.toEqual({ status: 'unavailable' });
  });

  it('treats rate-limit transaction errors as unavailable', async () => {
    boundary.exec.mockRejectedValue(new Error('network'));

    await expect(checkRateLimit('digest', 30)).resolves.toBe('unavailable');
  });

  it('fails closed on an unexpected dedup response', async () => {
    boundary.set.mockResolvedValue('UNEXPECTED');

    await expect(claimDedup('bot-1', 'digest')).resolves.toEqual({ status: 'unavailable' });
  });
});
