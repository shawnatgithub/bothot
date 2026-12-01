import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getLeaderboard = vi.fn();
const readPreviewCache = vi.fn();
const writePreviewCache = vi.fn();
const previewCacheKey = vi.fn((input: { board: string; locale: string; pageSize: number }) =>
  `key:${input.board}:${input.locale}:${input.pageSize}`);
const capture = vi.fn();
const findFirstRevision = vi.fn();

vi.mock('@/lib/public-api/leaderboard', () => ({
  getLeaderboard: (input: unknown) => getLeaderboard(input),
}));
vi.mock('@/lib/public-api/preview-cache', () => ({
  previewCacheKey: (input: { board: string; locale: string; pageSize: number }) => previewCacheKey(input),
  readPreviewCache: (key: string) => readPreviewCache(key),
  writePreviewCache: (key: string, data: unknown) => writePreviewCache(key, data),
}));
vi.mock('@/lib/public-api/http', () => ({
  capturePublicApiError: (job: string) => capture(job),
}));
vi.mock('@/lib/db', () => ({
  prisma: { snapshotRevision: { findFirst: (...args: unknown[]) => findFirstRevision(...args) } },
}));

import {
  PREVIEW_TIMEOUT_MS,
  getLeaderboardPreview,
  withTimeout,
} from '@/lib/public-api/leaderboard-preview';

const query = { board: 'all_time', locale: 'en', page: 1, redPage: 1, pageSize: 3 };
const snapshot = (snapshotDate: string) => ({
  snapshotDate,
  revision: 1,
  updatedAtUtc: `${snapshotDate}T00:05:00.000Z`,
  items: [],
  collapsedRedItems: [],
  collapsedRedPage: 1,
  collapsedRedHasMore: false,
  collapsedRedTotal: 0,
  total: 0,
  hasMore: false,
  trendingMode: null,
  levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
});

const unavailableError = Object.assign(new Error('snapshot missing'), {
  code: 'snapshot_unavailable',
  status: 503,
});

beforeEach(() => {
  getLeaderboard.mockReset();
  readPreviewCache.mockReset().mockResolvedValue(null);
  writePreviewCache.mockReset().mockResolvedValue(undefined);
  previewCacheKey.mockClear();
  capture.mockReset();
  findFirstRevision.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getLeaderboardPreview', () => {
  it('returns today data and refreshes the cache', async () => {
    const today = snapshot('2026-12-01');
    getLeaderboard.mockResolvedValue(today);

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: today, unavailable: false, stale: false });
    expect(getLeaderboard).toHaveBeenCalledWith({ query: query, userId: null });
    expect(writePreviewCache).toHaveBeenCalledWith('key:all_time:en:3', today);
    expect(readPreviewCache).not.toHaveBeenCalled();
    expect(findFirstRevision).not.toHaveBeenCalled();
  });

  it('falls back to the cached snapshot and marks it stale', async () => {
    const cached = snapshot('2026-11-30');
    getLeaderboard.mockRejectedValue(unavailableError);
    readPreviewCache.mockResolvedValue(cached);

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: cached, unavailable: false, stale: true });
    expect(capture).toHaveBeenCalledWith('home-preview-all_time');
  });

  it('reads the latest historical revision when Redis has no entry', async () => {
    const historical = snapshot('2026-11-29');
    getLeaderboard
      .mockRejectedValueOnce(unavailableError)
      .mockResolvedValueOnce(historical);
    findFirstRevision.mockResolvedValue({ snapshotDate: new Date('2026-11-29T00:00:00.000Z') });

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: historical, unavailable: false, stale: true });
    expect(getLeaderboard).toHaveBeenLastCalledWith({
      query: query,
      userId: null,
      now: new Date('2026-11-29T00:00:00.000Z'),
    });
    expect(writePreviewCache).toHaveBeenCalledWith('key:all_time:en:3', historical);
  });

  it('reads the latest historical revision when Redis has no entry', async () => {
    const historical = snapshot('2026-11-29');
    getLeaderboard
      .mockRejectedValueOnce(unavailableError)
      .mockResolvedValueOnce(historical);
    findFirstRevision.mockResolvedValue({ snapshotDate: new Date('2026-11-29T00:00:00.000Z') });

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: historical, unavailable: false, stale: true });
    expect(getLeaderboard).toHaveBeenLastCalledWith({
      query: query,
      userId: null,
      now: new Date('2026-11-29T00:00:00.000Z'),
    });
    expect(writePreviewCache).toHaveBeenCalledWith('key:all_time:en:3', historical);
  });

  it('reports unavailable when every tier fails', async () => {
    getLeaderboard.mockRejectedValue(new Error('connection terminated'));
    readPreviewCache.mockResolvedValue(null);
    findFirstRevision.mockResolvedValue(null);

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: null, unavailable: true, stale: false });
  });

  it('reports unavailable when the history lookup itself fails', async () => {
    getLeaderboard.mockRejectedValue(unavailableError);
    findFirstRevision.mockRejectedValue(new Error('database unreachable'));

    const result = await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    expect(result).toEqual({ data: null, unavailable: true, stale: false });
  });

  it('falls back when today data exceeds the preview deadline', async () => {
    vi.useFakeTimers();
    const cached = snapshot('2026-11-30');
    getLeaderboard.mockReturnValue(new Promise(() => undefined));
    readPreviewCache.mockResolvedValue(cached);

    const pending = getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));
    await vi.advanceTimersByTimeAsync(PREVIEW_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ data: cached, unavailable: false, stale: true });
  });

  it('keeps the personalization-free read so no visitor state leaks into the cache', async () => {
    const today = snapshot('2026-12-01');
    getLeaderboard.mockResolvedValue(today);

    await getLeaderboardPreview(query as never, new Date('2026-12-01T06:00:00.000Z'));

    for (const call of getLeaderboard.mock.calls) {
      expect(call[0]).toMatchObject({ userId: null });
    }
  });
});

describe('withTimeout', () => {
  it('resolves before the deadline', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 10)).resolves.toBe('ok');
  });

  it('rejects after the deadline', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise(() => undefined), 10);
    const assertion = expect(pending).rejects.toThrow('preview timeout');
    await vi.advanceTimersByTimeAsync(10);
    await assertion;
  });

  it('passes a rejection through without waiting for the deadline', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(Promise.reject(new Error('boom')), 10_000);
    await expect(pending).rejects.toThrow('boom');
  });
});
