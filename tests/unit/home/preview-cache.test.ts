import { beforeEach, describe, expect, it, vi } from 'vitest';

const redis = { get: vi.fn(), set: vi.fn() };
let redisConfigured = true;

vi.mock('@/lib/redis', () => ({
  getRedis: () => (redisConfigured ? redis : null),
}));

import {
  PREVIEW_CACHE_TTL_MS,
  previewCacheKey,
  readPreviewCache,
  writePreviewCache,
} from '@/lib/public-api/preview-cache';

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    boardType: 'all_time',
    locale: 'en',
    snapshotDate: '2026-12-01',
    revision: 2,
    updatedAtUtc: '2026-12-01T00:05:00.000Z',
    trendingMode: null,
    items: [{ botId: 'b1', slug: 'alpha', name: 'Alpha', rank: 1 }],
    collapsedRedItems: [],
    collapsedRedPage: 1,
    collapsedRedHasMore: false,
    collapsedRedTotal: 0,
    total: 1,
    hasMore: false,
    levelTotals: { green: 1, yellow: 0, gray: 0, red: 0 },
    ...overrides,
  };
}

beforeEach(() => {
  redisConfigured = true;
  redis.get.mockReset();
  redis.set.mockReset().mockResolvedValue('OK');
});

describe('previewCacheKey', () => {
  it('normalizes board, locale and pageSize into a stable key', () => {
    expect(previewCacheKey({ board: 'all_time', locale: 'en', pageSize: 3 })).toBe(
      'home:leaderboard-preview:v1:all_time:en:3',
    );
    expect(previewCacheKey({ board: 'new', locale: 'zh', pageSize: 3 })).toBe(
      'home:leaderboard-preview:v1:new:zh:3',
    );
  });
});

describe('readPreviewCache', () => {
  it('returns the cached snapshot for a well-formed value', async () => {
    redis.get.mockResolvedValue(snapshot());
    await expect(readPreviewCache(previewCacheKey({ board: 'all_time', locale: 'en', pageSize: 3 })))
      .resolves.toMatchObject({ snapshotDate: '2026-12-01', revision: 2 });
    expect(redis.get).toHaveBeenCalledWith('home:leaderboard-preview:v1:all_time:en:3');
  });

  it('returns null when Redis is not configured', async () => {
    redisConfigured = false;
    await expect(readPreviewCache('k')).resolves.toBeNull();
    expect(redis.get).not.toHaveBeenCalled();
  });

  it('returns null instead of throwing when Redis is unreachable', async () => {
    redis.get.mockRejectedValue(new Error('connection reset'));
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('returns null for a missing key', async () => {
    redis.get.mockResolvedValue(null);
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('rejects a value that is missing its items array', async () => {
    redis.get.mockResolvedValue({ snapshotDate: '2026-12-01', revision: 1 });
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('rejects a value that is missing its collapsed red array', async () => {
    const { collapsedRedItems: _omitted, ...withoutRed } = snapshot();
    redis.get.mockResolvedValue(withoutRed);
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('strips the raw storage key from a cached payload', async () => {
    redis.get.mockResolvedValue(snapshot({
      items: [{ botId: 'b1', slug: 'alpha', raw_storage_key: 'raw/b1/v1' }],
    }));
    const value = await readPreviewCache('k');
    expect(JSON.stringify(value)).not.toContain('raw_storage_key');
  });
});

describe('writePreviewCache', () => {
  it('stores the snapshot with the seven day TTL', async () => {
    const data = snapshot();
    await writePreviewCache('k', data as never);
    expect(redis.set).toHaveBeenCalledWith('k', data, { px: PREVIEW_CACHE_TTL_MS });
    expect(PREVIEW_CACHE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('does not touch Redis when it is not configured', async () => {
    redisConfigured = false;
    await writePreviewCache('k', snapshot() as never);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('swallows Redis write failures', async () => {
    redis.set.mockRejectedValue(new Error('read-only replica'));
    await expect(writePreviewCache('k', snapshot() as never)).resolves.toBeUndefined();
  });

  it('never writes a raw storage key into the cache', async () => {
    await writePreviewCache('k', snapshot({
      items: [{ botId: 'b1', slug: 'alpha', raw_storage_key: 'raw/b1/v1' }],
      collapsedRedItems: [{ botId: 'b2', slug: 'beta', raw_storage_key: 'raw/b2/v1' }],
    }) as never);
    const written = JSON.stringify(redis.set.mock.calls[0][1]);
    expect(written).not.toContain('raw_storage_key');
    expect(written).toContain('beta');
  });
});
