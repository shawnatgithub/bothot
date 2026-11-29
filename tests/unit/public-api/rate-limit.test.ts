import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  getRedis: vi.fn(),
  multi: vi.fn(),
  incr: vi.fn(),
  expire: vi.fn(),
  exec: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({ getRedis: boundary.getRedis }));

import { checkPublicRateLimit } from '@/lib/public-api/rate-limit';

beforeEach(() => {
  vi.resetAllMocks();
  const transaction = {
    incr: boundary.incr,
    expire: boundary.expire,
    exec: boundary.exec,
  };
  boundary.getRedis.mockReturnValue({ multi: boundary.multi });
  boundary.multi.mockReturnValue(transaction);
  boundary.incr.mockReturnValue(transaction);
  boundary.expire.mockReturnValue(transaction);
  boundary.exec.mockResolvedValue([1, 1]);
});

describe('checkPublicRateLimit', () => {
  it('increments the supplied key and sets first-use expiry in one transaction', async () => {
    await expect(checkPublicRateLimit('public:search:digest', 60, 60)).resolves.toBe('allowed');

    expect(boundary.incr).toHaveBeenCalledWith('public:search:digest');
    expect(boundary.expire).toHaveBeenCalledWith('public:search:digest', 60, 'NX');
    expect(boundary.exec).toHaveBeenCalledTimes(1);
  });

  it.each([
    [10, 'allowed'],
    [11, 'limited'],
  ] as const)('maps a counter of %i to %s', async (count, expected) => {
    boundary.exec.mockResolvedValue([count, 0]);
    await expect(checkPublicRateLimit('public:vote:user-1', 10, 60)).resolves.toBe(expected);
  });

  it('uses the configured window duration', async () => {
    await checkPublicRateLimit('public:vote:user-1', 10, 120);
    expect(boundary.expire).toHaveBeenCalledWith('public:vote:user-1', 120, 'NX');
  });

  it('returns unavailable instead of failing open when Redis is absent', async () => {
    boundary.getRedis.mockReturnValue(null);
    await expect(checkPublicRateLimit('public:search:digest', 60, 60)).resolves.toBe(
      'unavailable',
    );
    expect(boundary.multi).not.toHaveBeenCalled();
  });

  it('returns unavailable when Redis client construction fails', async () => {
    boundary.getRedis.mockImplementation(() => {
      throw new Error('invalid Redis configuration');
    });
    await expect(checkPublicRateLimit('public:search:digest', 60, 60)).resolves.toBe(
      'unavailable',
    );
  });

  it('returns unavailable when the atomic transaction fails', async () => {
    boundary.exec.mockRejectedValue(new Error('network unavailable'));
    await expect(checkPublicRateLimit('public:search:digest', 60, 60)).resolves.toBe(
      'unavailable',
    );
  });

  it.each([
    { result: [] },
    { result: [null, 0] },
    { result: ['1', 1] },
    { result: [1, null] },
  ])('fails closed on malformed Redis output $result', async ({ result }) => {
    boundary.exec.mockResolvedValue(result);
    await expect(checkPublicRateLimit('public:search:digest', 60, 60)).resolves.toBe(
      'unavailable',
    );
  });
});
