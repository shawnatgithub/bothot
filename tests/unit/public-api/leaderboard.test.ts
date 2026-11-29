import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardQuerySchema } from '@/types/api-contract';

const cacheBoundary = vi.hoisted(() => ({
  entries: new Map<string, Promise<unknown>>(),
  keys: [] as unknown[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cacheBoundary.options = options;
    return (...args: unknown[]) => {
      const key = JSON.stringify([keyParts, args]);
      cacheBoundary.keys.push([...keyParts, ...args]);
      const cached = cacheBoundary.entries.get(key);
      if (cached) return cached;
      const pending = operation(...args);
      cacheBoundary.entries.set(key, pending);
      return pending;
    };
  },
}));

const database = vi.hoisted(() => ({
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn(), groupBy: vi.fn() },
  inSiteVote: { findMany: vi.fn() },
  bookmark: { findMany: vi.fn() },
  userBotInstallation: { findMany: vi.fn() },
  citationSignal: { groupBy: vi.fn() },
  systemConfig: { findUnique: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { getLeaderboard, paginateLeaderboardRows } from '@/lib/public-api/leaderboard';
import { getInteractionState } from '@/lib/public-api/personalization';

const now = new Date('2026-11-25T12:00:00Z');
const snapshotDate = new Date('2026-11-25T00:00:00Z');

function snapshotRow(overrides: Record<string, unknown> = {}) {
  return {
    snapshotDate,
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
      summaryZh: '中文摘要',
      summaryZhProofread: true,
      authorHandle: 'example',
      authorGithub: 'example-org',
      hasRoutine: true,
      status: 'active',
      firstCitedAt: new Date('2026-11-20T00:00:00Z'),
      connectors: [
        { connector: { key: 'gmail', name: 'Gmail', icon: '/icons/gmail.svg' } },
      ],
      categories: [{ category: { key: 'productivity', nameEn: 'Productivity', nameZh: '效率' } }],
      reports: [{ subTags: ['R-01'] }],
      _count: {
        votes: 7,
      },
    },
    ...overrides,
  };
}

function queueBoard(rows: unknown[], modeRows: unknown[] = [], previousRows: unknown[] = []) {
  database.rankingsSnapshot.findMany
    .mockResolvedValueOnce(modeRows)
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(previousRows);
}

beforeEach(() => {
  vi.resetAllMocks();
  cacheBoundary.entries.clear();
  cacheBoundary.keys.length = 0;
  database.snapshotRevision.findFirst.mockResolvedValue({
    revision: 2,
    createdAt: new Date('2026-11-25T11:30:00Z'),
  });
  database.rankingsSnapshot.findMany.mockResolvedValue([]);
  database.rankingsSnapshot.groupBy.mockResolvedValue([]);
  database.inSiteVote.findMany.mockResolvedValue([]);
  database.bookmark.findMany.mockResolvedValue([]);
  database.userBotInstallation.findMany.mockResolvedValue([]);
  database.citationSignal.groupBy.mockResolvedValue([]);
  database.systemConfig.findUnique.mockResolvedValue({ value: '2026-11-24' });
});

describe('leaderboard pagination', () => {
  it('paginates already-filtered rows without renumbering ranks', () => {
    const rows = [
      { botId: 'bot-1', rank: 1, safetyLevel: 'green' },
      { botId: 'bot-3', rank: 3, safetyLevel: 'green' },
    ] as const;

    const result = paginateLeaderboardRows(rows, 1, 50);

    expect(result.items.map((item) => item.rank)).toEqual([1, 3]);
    expect(result.total).toBe(2);
    expect(result.hasMore).toBe(false);
  });

  it('computes hasMore from non-red rows on the requested page', () => {
    const rows = [
      { botId: 'bot-1', rank: 1, safetyLevel: 'green' },
      { botId: 'bot-2', rank: 2, safetyLevel: 'yellow' },
    ];

    expect(paginateLeaderboardRows(rows, 1, 1)).toMatchObject({
      items: [{ botId: 'bot-1' }],
      total: 2,
      hasMore: true,
    });
    expect(paginateLeaderboardRows(rows, 2, 1)).toMatchObject({
      items: [{ botId: 'bot-2' }],
      total: 2,
      hasMore: false,
    });
    expect(paginateLeaderboardRows(rows, 3, 1)).toMatchObject({
      items: [],
      total: 2,
      hasMore: false,
    });
  });
});

describe('leaderboard snapshot and filtering', () => {
  it('returns snapshot_unavailable when today has no snapshot revision', async () => {
    database.snapshotRevision.findFirst.mockResolvedValue(null);

    await expect(getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: null,
      now,
    })).rejects.toMatchObject({ code: 'snapshot_unavailable', status: 503 });
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('reads only the latest revision for the current UTC date and active bots', async () => {
    queueBoard([snapshotRow()]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: null,
      now: new Date('2026-11-25T23:30:00-02:00'),
    });

    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-26T00:00:00Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true, createdAt: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        snapshotDate: new Date('2026-11-26T00:00:00Z'),
        revision: 2,
        boardType: 'all_time',
        categoryKey: '_all',
        bot: { status: 'active' },
      }),
    }));
    expect(result.snapshotDate).toBe('2026-11-26');
    expect(result.updatedAtUtc).toBe('2026-11-25T11:30:00.000Z');
  });

  it('combines connector AND, risk, Routine, category, and case-insensitive search filters', async () => {
    queueBoard([]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({
        connectors: ['gmail', 'slack'],
        onlyLowRisk: true,
        hideInsufficient: true,
        hasRoutine: true,
        category: 'productivity',
        q: 'Mail',
      }),
      userId: null,
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: {
        snapshotDate,
        revision: 2,
        boardType: 'all_time',
        categoryKey: '_all',
        safetyLevel: 'green',
        bot: {
          status: 'active',
          hasRoutine: true,
          categories: { some: { category: { key: 'productivity' } } },
          AND: [
            { connectors: { some: { connector: { key: 'gmail' } } } },
            { connectors: { some: { connector: { key: 'slack' } } } },
          ],
          OR: [
            { name: { contains: 'Mail', mode: 'insensitive' } },
            { summaryEn: { contains: 'Mail', mode: 'insensitive' } },
            { summaryZh: { contains: 'Mail', mode: 'insensitive' } },
            { authorHandle: { contains: 'Mail', mode: 'insensitive' } },
            { authorGithub: { contains: 'Mail', mode: 'insensitive' } },
            { connectors: { some: { connector: { key: { contains: 'Mail', mode: 'insensitive' } } } } },
            { connectors: { some: { connector: { name: { contains: 'Mail', mode: 'insensitive' } } } } },
          ],
        },
      },
    }));
  });

  it('applies an explicit false Routine filter', async () => {
    queueBoard([]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ hasRoutine: false }),
      userId: null,
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        bot: { status: 'active', hasRoutine: false },
      }),
    }));
  });

  it('applies hideInsufficient independently of onlyLowRisk', async () => {
    queueBoard([]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ hideInsufficient: true }),
      userId: null,
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ safetyLevel: { not: 'gray' } }),
    }));
  });
});

describe('trending boards', () => {
  it('returns an empty closed trending board without reading a board snapshot', async () => {
    queueBoard([]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result).toMatchObject({
      boardType: 'trending',
      trendingMode: 'closed',
      items: [],
      collapsedRedItems: [],
      total: 0,
      hasMore: false,
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledTimes(1);
  });

  it('maps trending to trending_simple and does not calculate weekly growth', async () => {
    queueBoard([snapshotRow({ boardType: 'trending_simple', score: 0.4 })], [
      { boardType: 'trending_simple' },
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result.trendingMode).toBe('simple');
    expect(result.items[0].weeklyGrowthRate).toBeUndefined();
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ boardType: 'trending_simple' }),
    }));
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledTimes(1);
  });

  it('returns null growth and cutoff when prior snapshot and cutoff metadata are absent', async () => {
    database.snapshotRevision.findFirst
      .mockResolvedValueOnce({ revision: 2, createdAt: new Date('2026-11-25T11:30:00Z') })
      .mockResolvedValueOnce(null);
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([{ boardType: 'trending' }])
      .mockResolvedValueOnce([snapshotRow({ boardType: 'trending' })]);
    database.systemConfig.findUnique.mockResolvedValue(null);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result.items[0].weeklyGrowthRate).toBeNull();
    expect(result.xDataCutoffDate).toBeNull();
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledTimes(2);
  });

  it('omits unavailable new-citation counts from a simple trending row', async () => {
    queueBoard([
      snapshotRow({ boardType: 'trending_simple', newCitations7d: null }),
    ], [{ boardType: 'trending_simple' }]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result.items[0].newCitations7d).toBeUndefined();
  });

  it('prefers formal trending and compares scores with the latest revision seven days earlier', async () => {
    database.snapshotRevision.findFirst
      .mockResolvedValueOnce({ revision: 2, createdAt: new Date('2026-11-25T11:30:00Z') })
      .mockResolvedValueOnce({ revision: 4, createdAt: new Date('2026-11-18T11:30:00Z') });
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([{ boardType: 'trending_simple' }, { boardType: 'trending' }])
      .mockResolvedValueOnce([
        snapshotRow({ boardType: 'trending', score: 1.2 }),
        snapshotRow({ botId: 'bot-2', boardType: 'trending', rank: 2, score: 1 }),
      ])
      .mockResolvedValueOnce([
        { botId: 'bot-1', score: 0.8 },
        { botId: 'bot-2', score: 0 },
      ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result.trendingMode).toBe('formal');
    expect(result.items[0].weeklyGrowthRate).toBeCloseTo(0.5);
    expect(result.items[1].weeklyGrowthRate).toBeNull();
    expect(result.items.map((item) => item.newCitations7d)).toEqual([4, 4]);
    expect(database.snapshotRevision.findFirst).toHaveBeenNthCalledWith(2, {
      where: { snapshotDate: new Date('2026-11-18T00:00:00Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(3, {
      where: {
        snapshotDate: new Date('2026-11-18T00:00:00Z'),
        revision: 4,
        boardType: 'trending',
        categoryKey: '_all',
        botId: { in: ['bot-1', 'bot-2'] },
      },
      select: { botId: true, score: true },
    });
  });
});

describe('leaderboard aggregation and red rows', () => {
  it('returns collapsed red rows without ranks and excludes them from totals and pages', async () => {
    queueBoard([
      snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red', displayScore: 90, score: 0.9 }),
      snapshotRow({ botId: 'bot-3', rank: 3, displayScore: 60 }),
      snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red', displayScore: 70 }),
      snapshotRow({ botId: 'bot-1', rank: 1, displayScore: 80 }),
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ pageSize: 2 }),
      userId: null,
      now,
    });

    expect(result.items.map((item) => [item.botId, item.rank])).toEqual([
      ['bot-1', 1],
      ['bot-3', 3],
    ]);
    expect(result.collapsedRedItems.map((item) => [item.botId, item.rank, item.displayScore])).toEqual([
      ['red-2', null, 90],
      ['red-1', null, 70],
    ]);
    expect(result.total).toBe(2);
    expect(result.hasMore).toBe(false);
  });

  it('limits collapsed red rows to one page and keeps page two independent of them', async () => {
    queueBoard([
      snapshotRow({ botId: 'bot-2', rank: 2 }),
      snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red', displayScore: 99 }),
      snapshotRow({ botId: 'bot-1', rank: 1 }),
      snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red', displayScore: 98 }),
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ page: 2, pageSize: 1 }),
      userId: null,
      now,
    });

    expect(result.items.map((item) => item.botId)).toEqual(['bot-2']);
    expect(result.collapsedRedItems.map((item) => item.botId)).toEqual(['red-1']);
    expect(result.total).toBe(2);
    expect(result.hasMore).toBe(false);
  });

  it('omits collapsed red rows for onlyLowRisk', async () => {
    queueBoard([snapshotRow({ rank: null, safetyLevel: 'red' })]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ onlyLowRisk: true }),
      userId: null,
      now,
    });

    expect(result.items).toEqual([]);
    expect(result.collapsedRedItems).toEqual([]);
    expect(result.total).toBe(0);
  });

  it('aggregates public metadata, current sub-tags, eligible citations, and active votes', async () => {
    queueBoard([snapshotRow()]);
    database.citationSignal.groupBy.mockResolvedValue([
      { botId: 'bot-1', sourceType: 'github', _count: { _all: 3 } },
      { botId: 'bot-1', sourceType: 'x', _count: { _all: 2 } },
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ locale: 'zh' }),
      userId: null,
      now,
    });

    expect(result.items[0]).toEqual({
      botId: 'bot-1',
      slug: 'example-bot',
      name: 'Example Bot',
      officialUrl: 'https://x.ai/bot/example',
      summary: '中文摘要',
      isSummaryMachineTranslated: false,
      rank: 1,
      rankDelta7d: 3,
      isNew: true,
      displayScore: 80,
      safetyLevel: 'green',
      authorHandle: 'example',
      category: { key: 'productivity', name: '效率' },
      subTags: ['R-01'],
      connectors: [{ key: 'gmail', name: 'Gmail', icon: '/icons/gmail.svg' }],
      githubCitations: 3,
      xCitations: 2,
      rawUpvotes: 7,
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
    });
    expect(result.xDataCutoffDate).toBe('2026-11-24');
    expect(database.citationSignal.groupBy).toHaveBeenCalledWith({
      by: ['botId', 'sourceType'],
      where: {
        botId: { in: ['bot-1'] },
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
      },
      _count: { _all: true },
    });
    expect(database.systemConfig.findUnique).toHaveBeenCalledWith({
      where: { key: 'x_data_cutoff_date' },
      select: { value: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      select: expect.objectContaining({
        bot: expect.objectContaining({
          select: expect.objectContaining({
            _count: {
              select: {
                votes: { where: { revokedAt: null } },
              },
            },
            reports: {
              where: { status: 'published', isCurrent: true },
              select: { subTags: true },
              take: 1,
            },
          }),
        }),
      }),
    }));
    expect(JSON.stringify(result)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|SKILL\.md/);
  });

  it('exposes the author handle and a localized category on rows', async () => {
    queueBoard([snapshotRow()]);
    database.rankingsSnapshot.groupBy.mockResolvedValue([
      { safetyLevel: 'gray', _count: { _all: 6 } },
      { safetyLevel: 'red', _count: { _all: 1 } },
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ locale: 'zh' }),
      userId: null,
      now,
    });

    expect(result.items[0]).toMatchObject({
      authorHandle: 'example',
      category: { key: 'productivity', name: '效率' },
    });
    expect(result.levelTotals).toEqual({ green: 0, yellow: 0, gray: 6, red: 1 });
    expect(database.rankingsSnapshot.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      by: ['safetyLevel'],
      _count: { _all: true },
    }));
    expect(JSON.stringify(database.rankingsSnapshot.groupBy.mock.calls[0][0].where)).not.toContain('safetyLevel":');
  });

  it('keeps level totals free of risk-lens filters while keeping the row lens', async () => {
    queueBoard([snapshotRow({ rank: null, safetyLevel: 'red' })]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ safetyLevel: 'red', category: 'productivity' }),
      userId: null,
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ safetyLevel: 'red' }),
    }));
    const groupWhere = database.rankingsSnapshot.groupBy.mock.calls[0][0].where;
    expect(groupWhere).toMatchObject({
      snapshotDate,
      revision: 2,
      boardType: 'all_time',
    });
    expect(groupWhere.bot).toMatchObject({ categories: { some: { category: { key: 'productivity' } } } });
    expect(groupWhere).not.toHaveProperty('safetyLevel');
  });

  it('returns zero level totals for a closed trending board', async () => {
    queueBoard([]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ board: 'trending' }),
      userId: null,
      now,
    });

    expect(result.levelTotals).toEqual({ green: 0, yellow: 0, gray: 0, red: 0 });
    expect(database.rankingsSnapshot.groupBy).not.toHaveBeenCalled();
  });

  it('maps the legacy onlyLowRisk switch and keeps its red metadata semantics', async () => {
    queueBoard([snapshotRow({ rank: null, safetyLevel: 'red' })]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ onlyLowRisk: true }),
      userId: null,
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ safetyLevel: 'green' }),
    }));
  });

  it('marks an unproofread Chinese summary as machine translated', async () => {
    const row = snapshotRow();
    row.bot.summaryZhProofread = false;
    queueBoard([row]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ locale: 'zh' }),
      userId: null,
      now,
    });

    expect(result.items[0]).toMatchObject({
      summary: '中文摘要',
      isSummaryMachineTranslated: true,
    });
  });

  it('uses empty sub-tags when the current report is absent or malformed', async () => {
    const missingReport = snapshotRow({ botId: 'bot-1', rank: 1 });
    missingReport.bot.reports = [];
    const malformedReport = snapshotRow({ botId: 'bot-2', rank: 2 });
    Object.assign(malformedReport.bot.reports[0], { subTags: { unexpected: true } });
    queueBoard([missingReport, malformedReport]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: null,
      now,
    });

    expect(result.items.map((item) => item.subTags)).toEqual([[], []]);
  });

  it('orders red rows with equal display scores deterministically', async () => {
    queueBoard([
      snapshotRow({ botId: 'red-b', rank: null, safetyLevel: 'red', displayScore: 90 }),
      snapshotRow({ botId: 'red-a', rank: null, safetyLevel: 'red', displayScore: 90 }),
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: null,
      now,
    });

    expect(result.collapsedRedItems.map((item) => item.botId)).toEqual(['red-a', 'red-b']);
  });

  it('returns the requested red page with an exact total independent of non-red paging', async () => {
    queueBoard([
      snapshotRow({ botId: 'bot-1', rank: 1, displayScore: 100 }),
      snapshotRow({ botId: 'bot-2', rank: 2, displayScore: 90 }),
      snapshotRow({ botId: 'bot-3', rank: 3, displayScore: 85 }),
      snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red', displayScore: 80 }),
      snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red', displayScore: 70 }),
      snapshotRow({ botId: 'red-3', rank: null, safetyLevel: 'red', displayScore: 60 }),
      snapshotRow({ botId: 'red-4', rank: null, safetyLevel: 'red', displayScore: 50 }),
      snapshotRow({ botId: 'red-5', rank: null, safetyLevel: 'red', displayScore: 40 }),
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ page: 2, pageSize: 2, redPage: 2 }),
      userId: null,
      now,
    });

    expect(result.items.map((item) => item.botId)).toEqual(['bot-3']);
    expect(result.collapsedRedItems.map((item) => [item.botId, item.rank])).toEqual([
      ['red-3', null],
      ['red-4', null],
    ]);
    expect(result).toMatchObject({
      total: 3,
      hasMore: false,
      collapsedRedTotal: 5,
      collapsedRedHasMore: true,
      collapsedRedPage: 2,
    });
  });

  it('returns an empty out-of-range red page without losing the exact red total', async () => {
    queueBoard([
      snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red' }),
      snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red' }),
    ]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ pageSize: 1, redPage: 3 }),
      userId: null,
      now,
    });

    expect(result.collapsedRedItems).toEqual([]);
    expect(result).toMatchObject({
      collapsedRedTotal: 2,
      collapsedRedHasMore: false,
      collapsedRedPage: 3,
    });
  });

  it('keeps onlyLowRisk red metadata empty while preserving the requested red page', async () => {
    queueBoard([snapshotRow({ rank: null, safetyLevel: 'red' })]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ onlyLowRisk: true, redPage: 3 }),
      userId: null,
      now,
    });

    expect(result.collapsedRedItems).toEqual([]);
    expect(result).toMatchObject({
      collapsedRedTotal: 0,
      collapsedRedHasMore: false,
      collapsedRedPage: 3,
    });
  });

  it('personalizes the requested red page without adding user state to the cache key', async () => {
    queueBoard([
      snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red' }),
      snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red' }),
    ]);
    database.bookmark.findMany.mockResolvedValue([{ botId: 'red-2' }]);

    const result = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({ pageSize: 1, redPage: 2 }),
      userId: 'user-1',
      now,
    });

    expect(result.collapsedRedItems[0]).toMatchObject({
      botId: 'red-2',
      userUpvoted: false,
      userBookmarked: true,
      userInstalled: false,
    });
    expect(cacheBoundary.keys[0]).not.toContain('user-1');
  });
});

describe('leaderboard personalization and cache isolation', () => {
  it('returns an empty interaction map for anonymous callers without querying user tables', async () => {
    await expect(getInteractionState(null, ['bot-1'])).resolves.toEqual(new Map());
    expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
    expect(database.bookmark.findMany).not.toHaveBeenCalled();
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
  });

  it('loads only active votes and bookmarks for the supplied user and bots', async () => {
    database.inSiteVote.findMany.mockResolvedValue([{ botId: 'bot-1' }, { botId: 'bot-2' }]);
    database.bookmark.findMany.mockResolvedValue([{ botId: 'bot-2' }]);

    await expect(getInteractionState('user-1', ['bot-1', 'bot-2'])).resolves.toEqual(new Map([
      ['bot-1', { userUpvoted: true, userBookmarked: false, userInstalled: false }],
      ['bot-2', { userUpvoted: true, userBookmarked: true, userInstalled: false }],
    ]));
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1', 'bot-2'] }, revokedAt: null },
      select: { botId: true },
    });
    expect(database.bookmark.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1', 'bot-2'] } },
      select: { botId: true },
    });
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1', 'bot-2'] } },
      select: { botId: true },
    });
  });

  it('does not query interaction tables when the authenticated user has no returned bots', async () => {
    queueBoard([]);

    await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: 'user-1',
      now,
    });

    expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
    expect(database.bookmark.findMany).not.toHaveBeenCalled();
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
  });

  it('merges each user state outside the shared cache without mutating cached defaults', async () => {
    queueBoard([
      snapshotRow(),
      snapshotRow({ botId: 'bot-2', rank: null, safetyLevel: 'red' }),
    ]);
    database.inSiteVote.findMany.mockImplementation(async ({ where }) =>
      where.userId === 'user-1' ? [{ botId: 'bot-1' }] : [{ botId: 'bot-2' }],
    );
    database.bookmark.findMany.mockImplementation(async ({ where }) =>
      where.userId === 'user-1' ? [{ botId: 'bot-2' }] : [],
    );
    database.userBotInstallation.findMany.mockImplementation(async ({ where }) =>
      where.userId === 'user-2' ? [{ botId: 'bot-2' }] : [],
    );

    const first = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: 'user-1',
      now,
    });
    const second = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: 'user-2',
      now,
    });
    const anonymous = await getLeaderboard({
      query: LeaderboardQuerySchema.parse({}),
      userId: null,
      now,
    });

    expect(first.items[0]).toMatchObject({
      userUpvoted: true, userBookmarked: false, userInstalled: false,
    });
    expect(first.collapsedRedItems[0]).toMatchObject({
      userUpvoted: false, userBookmarked: true, userInstalled: false,
    });
    expect(second.items[0]).toMatchObject({
      userUpvoted: false, userBookmarked: false, userInstalled: false,
    });
    expect(second.collapsedRedItems[0]).toMatchObject({
      userUpvoted: true, userBookmarked: false, userInstalled: true,
    });
    expect([...anonymous.items, ...anonymous.collapsedRedItems].every(
      (item) => !item.userUpvoted && !item.userBookmarked && !item.userInstalled,
    )).toBe(true);
    expect(cacheBoundary.entries.size).toBe(1);
    expect(cacheBoundary.keys).toHaveLength(3);
    expect(cacheBoundary.keys.every((key) => !key.includes('user-1') && !key.includes('user-2'))).toBe(true);
    expect(cacheBoundary.options).toEqual({ revalidate: 300, tags: ['rankings'] });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledTimes(2);
  });
});
