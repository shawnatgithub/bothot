import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  checkPublicRateLimit: vi.fn(),
  capturePublicApiError: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/public-api/rate-limit', () => ({
  checkPublicRateLimit: boundary.checkPublicRateLimit,
}));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));
vi.mock('next/cache', () => ({
  unstable_cache: (operation: (...args: unknown[]) => Promise<unknown>) => operation,
}));

const database = vi.hoisted(() => ({
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn(), groupBy: vi.fn() },
  citationSignal: { groupBy: vi.fn() },
  inSiteVote: { findMany: vi.fn() },
  bookmark: { findMany: vi.fn() },
  userBotInstallation: { findMany: vi.fn() },
  systemConfig: { findMany: vi.fn(), findUnique: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { GET } from '@/app/api/v1/leaderboard/route';

const now = new Date('2026-11-25T12:00:00Z');

function request(query = '', headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`https://bothot.test/api/v1/leaderboard${query}`, {
    headers: { 'x-real-ip': '203.0.113.7', ...headers },
  });
}

function snapshotRow() {
  return {
    snapshotDate: new Date('2026-11-25T00:00:00Z'),
    revision: 2,
    boardType: 'all_time',
    categoryKey: '_all',
    botId: 'bot-1',
    score: 0.8,
    displayScore: 80,
    rank: 1,
    safetyLevel: 'green',
    rankDelta7d: 3,
    newCitations7d: 4,
    paramsVersion: 'v1',
    bot: {
      id: 'bot-1',
      slug: 'example-bot',
      name: 'Example Bot',
      officialUrl: 'https://x.ai/bot/example',
      summaryEn: 'English summary',
      summaryZh: null,
      summaryZhProofread: false,
      hasRoutine: true,
      firstCitedAt: new Date('2026-11-20T00:00:00Z'),
      connectors: [
        { connector: { key: 'gmail', name: 'Gmail', icon: '/icons/gmail.svg' } },
      ],
      reports: [{ subTags: ['R-01'] }],
      _count: { votes: 7 },
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('TRACKING_HASH_SECRET', 'unit-test-secret-that-is-at-least-32-chars');
  boundary.auth.mockResolvedValue(null);
  boundary.checkPublicRateLimit.mockResolvedValue('allowed');
  database.systemConfig.findMany.mockResolvedValue([]);
  database.systemConfig.findUnique.mockResolvedValue({ value: '2026-11-24' });
  database.snapshotRevision.findFirst.mockResolvedValue({
    revision: 2,
    createdAt: new Date('2026-11-25T11:30:00Z'),
  });
  database.rankingsSnapshot.findMany.mockResolvedValue([]);
  database.rankingsSnapshot.groupBy.mockResolvedValue([]);
  database.citationSignal.groupBy.mockResolvedValue([]);
  database.inSiteVote.findMany.mockResolvedValue([]);
  database.bookmark.findMany.mockResolvedValue([]);
  database.userBotInstallation.findMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GET /api/v1/leaderboard', () => {
  it('rejects cross-site requests before querying the database', async () => {
    const response = await GET(request('?q=gmail', { 'sec-fetch-site': 'cross-site' }));

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'forbidden', message: 'Forbidden' },
    });
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
    expect(database.systemConfig.findMany).not.toHaveBeenCalled();
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it('returns no-store and a stable error envelope for invalid pagination', async () => {
    const response = await GET(request('?page=0'));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it('normalizes repeated comma-separated connectors and forwards validated public filters', async () => {
    const response = await GET(request(
      '?connectors=gmail,slack&connectors=,gmail&q=%20Mail%20&onlyLowRisk=1&hasRoutine=true'
      + '&category=productivity&board=new&locale=zh&page=2&pageSize=10',
    ));

    expect(response.status).toBe(200);
    expect(boundary.checkPublicRateLimit).toHaveBeenCalledWith(
      'public:search:d631709ed653e9ce941346302267a4c428d80943c689e0df8c2db5fb3697312d',
      60,
      60,
    );
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        boardType: 'new',
        safetyLevel: 'green',
        bot: expect.objectContaining({
          status: 'active',
          hasRoutine: true,
          categories: { some: { category: { key: 'productivity' } } },
          AND: [
            { connectors: { some: { connector: { key: 'gmail' } } } },
            { connectors: { some: { connector: { key: 'slack' } } } },
          ],
          OR: expect.arrayContaining([
            { name: { contains: 'Mail', mode: 'insensitive' } },
          ]),
        }),
      }),
    }));
    expect((await response.json()).items).toEqual([]);
  });

  it('forwards the safetyLevel lens to the service', async () => {
    const response = await GET(request('?safetyLevel=red'));

    expect(response.status).toBe(200);
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ safetyLevel: 'red' }),
    }));
  });

  it('rejects more than 20 unique connectors before search limiting or database reads', async () => {
    const connectors = Array.from({ length: 21 }, (_, index) => `connector-${index}`).join(',');
    const response = await GET(request(`?connectors=${connectors}`));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('returns 429 when the search rate limit is exceeded', async () => {
    boundary.checkPublicRateLimit.mockResolvedValue('limited');

    const response = await GET(request('?q=gmail'));

    expect(response.status).toBe(429);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'rate_limited', message: 'Rate limit exceeded' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('fails closed with 503 when the search limiter is unavailable', async () => {
    boundary.checkPublicRateLimit.mockResolvedValue('unavailable');

    const response = await GET(request('?q=gmail'));

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'service_unavailable', message: 'Service unavailable' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('returns 503 when public API configuration cannot be loaded', async () => {
    database.systemConfig.findMany.mockRejectedValue(new Error('private database detail'));

    const response = await GET(request('?q=gmail'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'service_unavailable', message: 'Service unavailable' },
    });
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it('returns 400 for a search request without a valid client IP', async () => {
    const response = await GET(request('?q=gmail', { 'x-real-ip': 'not-an-ip' }));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('does not require Redis, a hash secret, or an IP for a non-search read', async () => {
    vi.stubEnv('TRACKING_HASH_SECRET', '');
    database.systemConfig.findMany.mockRejectedValue(new Error('must not load config'));
    const response = await GET(new NextRequest('https://bothot.test/api/v1/leaderboard'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(database.systemConfig.findMany).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
  });

  it('maps a missing current snapshot to snapshot_unavailable without falling back', async () => {
    database.snapshotRevision.findFirst.mockResolvedValue(null);

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'snapshot_unavailable', message: 'Snapshot unavailable' },
    });
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('returns a no-store public DTO without sensitive configuration fields', async () => {
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([snapshotRow()]);
    database.citationSignal.groupBy.mockResolvedValue([
      { botId: 'bot-1', sourceType: 'github', _count: { _all: 2 } },
      { botId: 'bot-1', sourceType: 'x', _count: { _all: 1 } },
    ]);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toMatchObject({
      snapshotDate: '2026-11-25',
      revision: 2,
      updatedAtUtc: '2026-11-25T11:30:00.000Z',
      boardType: 'all_time',
      trendingMode: 'closed',
      xDataCutoffDate: '2026-11-24',
      levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
      total: 1,
      hasMore: false,
      items: [{
        botId: 'bot-1',
        rank: 1,
        rankDelta7d: 3,
        isNew: true,
        summary: 'English summary',
        githubCitations: 2,
        xCitations: 1,
        rawUpvotes: 7,
        userUpvoted: false,
        userBookmarked: false,
        userInstalled: false,
      }],
    });
    expect(JSON.stringify(body)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|SKILL\.md/);
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
    expect(boundary.auth).toHaveBeenCalledWith();
  });

  it('merges authenticated vote, bookmark, and installation state into the response', async () => {
    boundary.auth.mockResolvedValue({ user: { id: 'user-1', role: 'user' } });
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([snapshotRow()]);
    database.inSiteVote.findMany.mockResolvedValue([{ botId: 'bot-1' }]);
    database.bookmark.findMany.mockResolvedValue([{ botId: 'bot-1' }]);
    database.userBotInstallation.findMany.mockResolvedValue([{ botId: 'bot-1' }]);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.items[0]).toMatchObject({
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
    });
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'user-1', revokedAt: null }),
    }));
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1'] } },
      select: { botId: true },
    });
  });

  it('delegates unknown failures to request-free telemetry and returns a sanitized 500', async () => {
    database.rankingsSnapshot.findMany.mockRejectedValue(
      new Error('DATABASE_URL=private-host q=secret-search'),
    );

    const response = await GET(request('?q=gmail'));

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-leaderboard');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toContain('private-host');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toContain('secret-search');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toContain('203.0.113.7');
  });

  it('forwards redPage and returns independent red pagination metadata', async () => {
    const first = snapshotRow();
    const second = { ...snapshotRow(), botId: 'red-2', rank: null, safetyLevel: 'red' };
    const third = { ...snapshotRow(), botId: 'red-3', rank: null, safetyLevel: 'red' };
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([first, second, third]);

    const response = await GET(request('?pageSize=1&redPage=2'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.collapsedRedItems.map((item: { botId: string }) => item.botId)).toEqual(['red-3']);
    expect(body).toMatchObject({
      total: 1,
      hasMore: false,
      collapsedRedTotal: 2,
      collapsedRedHasMore: false,
      collapsedRedPage: 2,
    });
  });

  it.each(['0', '1.5', 'many'])('rejects invalid redPage=%s before auth or database reads', async (redPage) => {
    const response = await GET(request(`?redPage=${redPage}`));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });
});
