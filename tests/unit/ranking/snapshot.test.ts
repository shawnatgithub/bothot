import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../src/generated/prisma/client';

const boundary = vi.hoisted(() => ({
  revalidateRankings: vi.fn(),
  events: [] as string[],
}));
const config = vi.hoisted(() => ({ values: new Map<string, unknown>() }));
vi.mock('@/lib/ranking/cache', () => ({
  revalidateRankings: boundary.revalidateRankings,
}));

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
  snapshotRevision: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn(), findFirst: vi.fn(), createMany: vi.fn() },
  rankingParam: { findFirst: vi.fn(), findUnique: vi.fn() },
  systemConfig: { findUnique: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
  bot: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  citationSignal: { findMany: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import {
  generateDailySnapshot,
  recalculateSnapshotForBot,
  recalculateSnapshotInTransaction,
  withRankingSnapshotLock,
} from '../../../src/lib/ranking/snapshot';

const params = {
  weights: { w_github: 0.45, w_x: 0.35, w_blog_reddit: 0.2 },
  channel_cap: 1,
  safety_multipliers: { green: 1, yellow: 1, gray: 0.8 },
  display_denominator_phase1: 0.8,
  small_sample_min_bots: 20,
  new_board_window_days: 30,
  rank_delta_days: 7,
  rank_delta_hidden_days: 7,
  trending: {
    decay_g: 1.8,
    min_unique_citers_7d: 3,
    open_after_days: 14,
    open_min_bots_7d: 10,
    simple_min_unique_citers: 1,
  },
  same_score_tiebreak: 'recent_citation_then_collected_at',
};
const now = new Date('2026-11-24T00:00:00Z');
const client = database as unknown as Prisma.TransactionClient;

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    snapshotDate: now,
    revision: 0,
    boardType: 'all_time',
    categoryKey: '_all',
    botId: 'bot-a',
    score: 0.45,
    displayScore: 56,
    rank: 1,
    safetyLevel: 'green',
    rankDelta7d: null,
    newCitations7d: 3,
    paramsVersion: 'v1',
    ...overrides,
  };
}

function queueIntradayReads(
  revision = 0,
  launchDate = new Date('2026-11-01T00:00:00Z'),
  priorRevision: number | null = null,
) {
  database.snapshotRevision.findFirst
    .mockResolvedValueOnce({ revision })
    .mockResolvedValueOnce({ snapshotDate: launchDate })
    .mockResolvedValueOnce(priorRevision === null ? null : { revision: priorRevision });
}

beforeEach(() => {
  vi.resetAllMocks();
  config.values.clear();
  boundary.events.length = 0;
  boundary.revalidateRankings.mockImplementation(() => boundary.events.push('cache'));
  database.$transaction.mockImplementation(async (operation) => {
    try {
      const result = await operation(database);
      boundary.events.push('commit');
      return result;
    } catch (error) {
      boundary.events.push('rollback');
      throw error;
    }
  });
  database.$executeRaw.mockResolvedValue(1);
  database.$queryRaw.mockResolvedValue([{ locked: true }]);
  database.snapshotRevision.findUnique.mockResolvedValue(null);
  database.snapshotRevision.findFirst.mockResolvedValue(null);
  database.snapshotRevision.create.mockResolvedValue({});
  database.rankingsSnapshot.findFirst.mockResolvedValue(null);
  database.rankingsSnapshot.findMany.mockResolvedValue([]);
  database.rankingsSnapshot.createMany.mockResolvedValue({ count: 2 });
  database.rankingParam.findFirst.mockResolvedValue({ version: 'v1', params });
  database.rankingParam.findUnique.mockResolvedValue({ params });
  database.systemConfig.findUnique.mockImplementation(async ({ where }) =>
    config.values.has(where.key) ? { value: config.values.get(where.key) } : null,
  );
  database.systemConfig.upsert.mockImplementation(async ({ where, create, update }) => {
    const value = config.values.has(where.key) ? update.value : create.value;
    config.values.set(where.key, value);
    return { key: where.key, value };
  });
  database.systemConfig.updateMany.mockImplementation(async ({ where, data }) => {
    if (config.values.get(where.key) !== where.value.equals) return { count: 0 };
    config.values.set(where.key, data.value);
    return { count: 1 };
  });
  database.bot.findMany.mockResolvedValue([
    {
      id: 'bot-a',
      collectedAt: new Date('2026-11-01T00:00:00Z'),
      firstCitedAt: null,
      reports: [{ safetyLevel: 'green' }],
    },
  ]);
  database.bot.findUnique.mockResolvedValue({
    status: 'active',
    reports: [{ safetyLevel: 'green' }],
  });
  database.bot.update.mockResolvedValue({});
  database.citationSignal.findMany.mockResolvedValue([
    {
      botId: 'bot-a',
      sourceType: 'github',
      citerHandle: 'alice',
      citedAt: new Date('2026-11-23T00:00:00Z'),
    },
  ]);
});

describe('generateDailySnapshot', () => {
  it('returns an existing daily revision without writing', async () => {
    database.snapshotRevision.findUnique.mockResolvedValue({ revision: 0 });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time' },
      { boardType: 'new' },
    ]);

    await expect(generateDailySnapshot({ now })).resolves.toEqual({
      snapshotDate: '2026-11-24',
      revision: 0,
      boards: { all_time: 1, new: 1, trending: 0, trending_simple: 0 },
      rows: 2,
    });
    expect(database.rankingParam.findFirst).not.toHaveBeenCalled();
    expect(database.bot.findMany).not.toHaveBeenCalled();
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it('writes revision and rows in one transaction and refreshes after commit', async () => {
    const result = await generateDailySnapshot({ now });

    expect(result).toEqual({
      snapshotDate: '2026-11-24',
      revision: 0,
      boards: { all_time: 1, new: 1, trending: 0, trending_simple: 0 },
      rows: 2,
    });
    expect(database.bot.update).toHaveBeenCalledWith({
      where: { id: 'bot-a' },
      data: { firstCitedAt: new Date('2026-11-23T00:00:00Z') },
    });
    expect(database.snapshotRevision.create).toHaveBeenCalledWith({
      data: {
        snapshotDate: now,
        revision: 0,
        triggerType: 'daily',
        triggerBotId: null,
        triggeredBy: null,
      },
    });
    expect(database.rankingsSnapshot.createMany).toHaveBeenCalledWith({
      data: [
        {
          snapshotDate: now,
          revision: 0,
          boardType: 'all_time',
          categoryKey: '_all',
          botId: 'bot-a',
          score: 0.45,
          displayScore: 56,
          rank: 1,
          safetyLevel: 'green',
          rankDelta7d: null,
          newCitations7d: 1,
          paramsVersion: 'v1',
        },
        {
          snapshotDate: now,
          revision: 0,
          boardType: 'new',
          categoryKey: '_all',
          botId: 'bot-a',
          score: 0.45,
          displayScore: 56,
          rank: 1,
          safetyLevel: 'green',
          rankDelta7d: null,
          newCitations7d: 1,
          paramsVersion: 'v1',
        },
      ],
    });
    expect(boundary.events).toEqual(['commit', 'cache']);
  });

  it('acquires the snapshot advisory lock before reading daily state', async () => {
    await generateDailySnapshot({ now });

    expect(database.$executeRaw).toHaveBeenCalledTimes(1);
    expect(database.$executeRaw.mock.calls[0][1]).toBe(0x424f5448n);
    expect(database.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.snapshotRevision.findUnique.mock.invocationCallOrder[0],
    );
  });

  it('refreshes rankings after committing a newly created empty snapshot', async () => {
    database.bot.findMany.mockResolvedValue([]);
    database.citationSignal.findMany.mockResolvedValue([]);

    await expect(generateDailySnapshot({ now })).resolves.toMatchObject({ rows: 0, revision: 0 });
    expect(database.snapshotRevision.create).toHaveBeenCalledTimes(1);
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
    expect(boundary.events).toEqual(['commit', 'cache']);
  });

  it('fails closed when an active bot has no current published report', async () => {
    database.bot.findMany.mockResolvedValue([
      {
        id: 'bot-a',
        collectedAt: now,
        firstCitedAt: null,
        reports: [],
      },
    ]);

    await expect(generateDailySnapshot({ now })).rejects.toThrow(/current report/i);
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it('fails closed when no parameter version is effective', async () => {
    database.rankingParam.findFirst.mockResolvedValue(null);

    await expect(generateDailySnapshot({ now })).rejects.toThrow(/ranking params/i);
    expect(database.bot.findMany).not.toHaveBeenCalled();
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it('queries only eligible public citations up to the snapshot', async () => {
    await generateDailySnapshot({ now });

    expect(database.citationSignal.findMany).toHaveBeenCalledWith({
      where: {
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
        citedAt: { lte: now },
        bot: { status: 'active' },
      },
      select: { botId: true, sourceType: true, citerHandle: true, citedAt: true },
    });
  });

  it('uses the first daily launch, historical formal fallback, and final prior revision', async () => {
    database.snapshotRevision.findFirst
      .mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') })
      .mockResolvedValueOnce({ revision: 3 });
    database.rankingsSnapshot.findFirst.mockResolvedValue({ botId: 'bot-old' });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time', botId: 'bot-a', rank: 4 },
    ]);
    database.citationSignal.findMany.mockResolvedValue(
      ['alice', 'bob', 'carol'].map((citerHandle) => ({
        botId: 'bot-a',
        sourceType: 'github',
        citerHandle,
        citedAt: new Date('2026-11-23T00:00:00Z'),
      })),
    );

    const result = await generateDailySnapshot({ now });

    expect(result.boards.all_time).toBe(1);
    expect(result.boards.trending).toBe(1);
    expect(result.boards.trending_simple).toBe(0);
    expect(database.rankingsSnapshot.createMany.mock.calls[0][0].data[0].rankDelta7d).toBe(3);
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-17T00:00:00Z'), revision: 3 },
      select: { boardType: true, botId: true, rank: true },
    });
    expect(database.rankingsSnapshot.findFirst).toHaveBeenCalledWith({
      where: { boardType: 'trending', snapshotDate: { lt: now } },
      select: { botId: true },
    });
    expect(database.systemConfig.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'ranking.trending_formal_enabled' } }),
    );
  });

  it('persists formal Trending activation even when no candidate reaches the threshold', async () => {
    const bots = Array.from({ length: 10 }, (_, index) => ({
      id: `bot-${index}`,
      collectedAt: new Date('2026-11-01T00:00:00Z'),
      firstCitedAt: null,
      reports: [{ safetyLevel: 'green' }],
    }));
    database.bot.findMany.mockResolvedValue(bots);
    database.citationSignal.findMany.mockResolvedValue(
      bots.map((bot) => ({
        botId: bot.id,
        sourceType: 'github',
        citerHandle: `author-${bot.id}`,
        citedAt: new Date('2026-11-23T00:00:00Z'),
      })),
    );
    database.snapshotRevision.findFirst
      .mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') })
      .mockResolvedValueOnce(null);

    const result = await generateDailySnapshot({ now });

    expect(result.boards.trending).toBe(0);
    expect(result.boards.trending_simple).toBe(0);
    expect(database.systemConfig.upsert).toHaveBeenCalledWith({
      where: { key: 'ranking.trending_formal_enabled' },
      create: { key: 'ranking.trending_formal_enabled', value: true, updatedBy: 'system:daily-snapshot' },
      update: { value: true, updatedBy: 'system:daily-snapshot' },
    });
  });

  it('uses persisted formal Trending mode instead of historical candidate rows', async () => {
    config.values.set('ranking.trending_formal_enabled', true);
    database.snapshotRevision.findFirst
      .mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') })
      .mockResolvedValueOnce(null);

    const result = await generateDailySnapshot({ now });

    expect(result.boards.trending).toBe(0);
    expect(result.boards.trending_simple).toBe(0);
    expect(database.rankingsSnapshot.findFirst).not.toHaveBeenCalled();
    expect(database.systemConfig.upsert).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'ranking.trending_formal_enabled' } }),
    );
  });

  it('retries pending cache invalidation after a post-commit cache failure', async () => {
    const failure = new Error('cache unavailable');
    boundary.revalidateRankings.mockImplementationOnce(() => {
      boundary.events.push('cache');
      throw failure;
    });

    await expect(generateDailySnapshot({ now })).rejects.toBe(failure);
    expect(config.values.get('ranking.cache_invalidation_pending')).toEqual(
      expect.any(String),
    );

    database.snapshotRevision.findUnique.mockResolvedValue({ revision: 0 });
    database.rankingsSnapshot.findMany.mockResolvedValue([]);
    await expect(generateDailySnapshot({ now })).resolves.toMatchObject({ revision: 0 });

    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(2);
    expect(config.values.get('ranking.cache_invalidation_pending')).toBe(false);
  });

  it('keeps a newer pending cache token installed during revalidation', async () => {
    const newerToken = 'daily:2026-11-24:0:newer';
    boundary.revalidateRankings.mockImplementationOnce(() => {
      config.values.set('ranking.cache_invalidation_pending', newerToken);
    });

    await generateDailySnapshot({ now });

    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(1);
    expect(database.systemConfig.updateMany).toHaveBeenCalledWith({
      where: {
        key: 'ranking.cache_invalidation_pending',
        value: { equals: 'daily:2026-11-24:0' },
      },
      data: { value: false, updatedBy: 'system:cache-revalidation' },
    });
    expect(config.values.get('ranking.cache_invalidation_pending')).toBe(newerToken);
  });

  it('propagates write failures without refreshing the cache', async () => {
    const failure = new Error('database unavailable');
    database.rankingsSnapshot.createMany.mockRejectedValue(failure);

    await expect(generateDailySnapshot({ now })).rejects.toBe(failure);
    expect(boundary.events).toEqual(['rollback']);
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });
});

describe('recalculateSnapshotInTransaction', () => {
  it('rejects a blank operator before reading snapshot state', async () => {
    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: '   ',
        now,
      }),
    ).rejects.toThrow(/triggeredBy/i);
    expect(database.$executeRaw).not.toHaveBeenCalled();
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('acquires the same snapshot advisory lock before reading intraday state', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'archived',
      triggeredBy: 'admin-1',
      now,
    });

    expect(database.$executeRaw).toHaveBeenCalledTimes(1);
    expect(database.$executeRaw.mock.calls[0][1]).toBe(0x424f5448n);
    expect(database.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.snapshotRevision.findFirst.mock.invocationCallOrder[0],
    );
  });

  it('does nothing before the first daily snapshot', async () => {
    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: false, snapshotDate: '2026-11-24', revision: null });
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
  });

  it('does nothing when a valid archived bot is absent from the latest snapshot', async () => {
    queueIntradayReads(2);
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-z',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: false, snapshotDate: '2026-11-24', revision: 2 });
    expect(database.bot.findUnique).toHaveBeenCalledTimes(1);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects an archived trigger for an active bot absent from the latest snapshot', async () => {
    queueIntradayReads(2);
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-z',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toThrow(/archived trigger requires archived bot/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects escalation without a current report when the bot is absent from the snapshot', async () => {
    queueIntradayReads(2);
    database.bot.findUnique.mockResolvedValue({ status: 'active', reports: [] });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-z',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/one current report/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('removes an archived bot without querying citations', async () => {
    queueIntradayReads(2);
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow(),
      baseRow({ botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2 }),
    ]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: true, snapshotDate: '2026-11-24', revision: 3 });
    expect(database.citationSignal.findMany).not.toHaveBeenCalled();
    expect(database.snapshotRevision.create).toHaveBeenCalledWith({
      data: {
        snapshotDate: now,
        revision: 3,
        triggerType: 'archived',
        triggerBotId: 'bot-a',
        triggeredBy: 'admin-1',
      },
    });
    const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
    expect(written.map((row: { botId: string; rank: number | null }) => [row.botId, row.rank]))
      .toEqual([['bot-b', 1]]);
  });

  it('removes a taken-down bot from every board and restarts ranks per board', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'taken_down',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow(),
      baseRow({ botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2 }),
      baseRow({ boardType: 'new' }),
      baseRow({ boardType: 'new', botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2 }),
    ]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'taken_down',
      triggeredBy: 'admin-1',
      now,
    });

    const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
    expect(written.map((row: { boardType: string; botId: string; rank: number | null }) => [
      row.boardType,
      row.botId,
      row.rank,
    ])).toEqual([
      ['all_time', 'bot-b', 1],
      ['new', 'bot-b', 1],
    ]);
  });

  it('uses locale-independent code-unit ordering for intraday bot id ties', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ score: 0, displayScore: 0, rank: 3 }),
      baseRow({ botId: 'a', score: 0, displayScore: 0, rank: null, safetyLevel: 'red' }),
      baseRow({ botId: 'B', score: 0, displayScore: 0, rank: null, safetyLevel: 'red' }),
    ]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'archived',
      triggeredBy: 'admin-1',
      now,
    });

    const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
    expect(written.map((row: { botId: string }) => row.botId)).toEqual(['B', 'a']);
  });

  it.each([
    ['archived', 'active'],
    ['taken_down', 'archived'],
  ])('rejects a %s trigger for a bot in %s status', async (triggerType, status) => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({ status, reports: [{ safetyLevel: 'green' }] });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: triggerType as 'archived' | 'taken_down',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toThrow(/trigger requires/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects escalation without a gray or red current report', async () => {
    queueIntradayReads();
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/gray or red/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects a red-to-gray risk reduction disguised as an escalation', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'gray' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ safetyLevel: 'red', score: 0.45, displayScore: 56, rank: null }),
    ]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/cannot lower/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects mixed baseline rows when any row would decrease in severity', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'gray' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ boardType: 'all_time', safetyLevel: 'green' }),
      baseRow({ boardType: 'new', safetyLevel: 'red', rank: null }),
    ]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/cannot lower/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('rejects escalation for a bot that is no longer active', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'red' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/active bot/i);
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('treats an already-gray escalation as no effective change', async () => {
    queueIntradayReads(2);
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'gray' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ safetyLevel: 'gray', score: 0.36, displayScore: 45 }),
    ]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: false, snapshotDate: '2026-11-24', revision: 2 });
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('fails closed when the triggered bot no longer exists', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue(null);
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toThrow(/bot not found/i);
  });

  it('fails closed when escalation does not have exactly one current report', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({ status: 'active', reports: [] });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'escalated',
        triggeredBy: 'reviewer-1',
        now,
      }),
    ).rejects.toThrow(/one current report/i);
  });

  it('fails closed when the snapshot parameter version is missing', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);
    database.rankingParam.findUnique.mockResolvedValue(null);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toThrow(/params not found/i);
  });

  it('records an empty revision when the last bot is removed', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: true, snapshotDate: '2026-11-24', revision: 1 });
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
  });

  it('keeps red score but clears rank', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'red' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'escalated',
      triggeredBy: 'reviewer-1',
      now,
    });

    expect(database.rankingsSnapshot.createMany.mock.calls[0][0].data[0]).toMatchObject({
      score: 0.45,
      displayScore: 56,
      rank: null,
      safetyLevel: 'red',
    });
  });

  it('applies gray penalty, uses base rank for ties, and reads the same params version', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'gray' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ score: 0.5, displayScore: 63, rank: 2, paramsVersion: 'v0' }),
      baseRow({ botId: 'bot-b', score: 0.4, displayScore: 50, rank: 1 }),
    ]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'escalated',
      triggeredBy: 'reviewer-1',
      now,
    });

    expect(database.rankingParam.findUnique).toHaveBeenCalledWith({
      where: { version: 'v0' },
      select: { params: true },
    });
    expect(database.rankingParam.findFirst).not.toHaveBeenCalled();
    const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
    expect(written.find((row: { botId: string }) => row.botId === 'bot-a')).toMatchObject({
      score: 0.4,
      displayScore: 50,
      rank: 2,
      safetyLevel: 'gray',
      paramsVersion: 'v0',
    });
    expect(written.find((row: { botId: string }) => row.botId === 'bot-b')).toMatchObject({
      rank: 1,
    });
  });

  it('applies the gray penalty exactly once across mixed baseline rows', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'active',
      reports: [{ safetyLevel: 'gray' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      baseRow({ boardType: 'all_time', safetyLevel: 'green', score: 0.5, displayScore: 63 }),
      baseRow({ boardType: 'new', safetyLevel: 'gray', score: 0.4, displayScore: 50 }),
    ]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'escalated',
      triggeredBy: 'reviewer-1',
      now,
    });

    const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
    expect(written.map((row: { boardType: string; score: number }) => [row.boardType, row.score]))
      .toEqual([
        ['all_time', 0.4],
        ['new', 0.4],
      ]);
  });

  it('recalculates rank deltas against the final revision seven days earlier', async () => {
    queueIntradayReads(0, new Date('2026-11-01T00:00:00Z'), 2);
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([
        baseRow(),
        baseRow({ botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2 }),
      ])
      .mockResolvedValueOnce([{ boardType: 'all_time', botId: 'bot-b', rank: 4 }]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'archived',
      triggeredBy: 'admin-1',
      now,
    });

    expect(database.rankingsSnapshot.findMany).toHaveBeenNthCalledWith(2, {
      where: { snapshotDate: new Date('2026-11-17T00:00:00Z'), revision: 2 },
      select: { boardType: true, botId: true, rank: true },
    });
    expect(database.rankingsSnapshot.createMany.mock.calls[0][0].data[0].rankDelta7d).toBe(3);
  });

  it('shows deltas on the eighth calendar day after launch', async () => {
    queueIntradayReads(0, new Date('2026-11-17T00:00:00Z'), 2);
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany
      .mockResolvedValueOnce([
        baseRow(),
        baseRow({ botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2 }),
      ])
      .mockResolvedValueOnce([{ boardType: 'all_time', botId: 'bot-b', rank: 4 }]);

    await recalculateSnapshotInTransaction(client, {
      botId: 'bot-a',
      triggerType: 'archived',
      triggeredBy: 'admin-1',
      now,
    });

    expect(database.rankingsSnapshot.createMany.mock.calls[0][0].data[0].rankDelta7d).toBe(3);
  });

  it('fails closed on a revision conflict', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);
    const failure = new Error('unique revision conflict');
    database.snapshotRevision.create.mockRejectedValue(failure);

    await expect(
      recalculateSnapshotInTransaction(client, {
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toBe(failure);
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
  });
});

describe('recalculateSnapshotForBot', () => {
  it('rejects a blank operator before opening a transaction', async () => {
    await expect(
      recalculateSnapshotForBot({
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: '   ',
        now,
      }),
    ).rejects.toThrow(/triggeredBy/i);
    expect(database.$transaction).not.toHaveBeenCalled();
    expect(database.$executeRaw).not.toHaveBeenCalled();
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('refreshes the cache only after the transaction commits', async () => {
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotForBot({
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: true, snapshotDate: '2026-11-24', revision: 1 });
    expect(boundary.events).toEqual(['commit', 'cache']);
  });

  it('retries pending cache invalidation when the committed bot is already absent', async () => {
    const failure = new Error('cache unavailable');
    boundary.revalidateRankings.mockImplementationOnce(() => {
      boundary.events.push('cache');
      throw failure;
    });
    queueIntradayReads();
    database.bot.findUnique.mockResolvedValue({
      status: 'archived',
      reports: [{ safetyLevel: 'green' }],
    });
    database.rankingsSnapshot.findMany.mockResolvedValue([baseRow()]);

    await expect(
      recalculateSnapshotForBot({
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).rejects.toBe(failure);
    expect(config.values.get('ranking.cache_invalidation_pending')).toEqual(
      expect.any(String),
    );

    database.snapshotRevision.findFirst.mockResolvedValueOnce({ revision: 1 });
    database.rankingsSnapshot.findMany.mockResolvedValue([]);
    await expect(
      recalculateSnapshotForBot({
        botId: 'bot-a',
        triggerType: 'archived',
        triggeredBy: 'admin-1',
        now,
      }),
    ).resolves.toEqual({ recalculated: false, snapshotDate: '2026-11-24', revision: 1 });

    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(2);
    expect(config.values.get('ranking.cache_invalidation_pending')).toBe(false);
  });

  it('does not refresh the cache when no revision is created', async () => {
    await recalculateSnapshotForBot({
      botId: 'bot-a',
      triggerType: 'archived',
      triggeredBy: 'system:test',
      now,
    });

    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });
});

describe('withRankingSnapshotLock', () => {
  it('acquires the lock before outer state mutations and commits afterward', async () => {
    const operation = vi.fn(async () => {
      boundary.events.push('mutation');
      return 'ok';
    });

    await expect(withRankingSnapshotLock(operation)).resolves.toBe('ok');

    expect(database.$executeRaw).toHaveBeenCalledTimes(1);
    expect(database.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      operation.mock.invocationCallOrder[0],
    );
    expect(boundary.events).toEqual(['mutation', 'commit']);
  });

  it('avoids deserializing the void result returned by the advisory lock', async () => {
    database.$queryRaw.mockRejectedValue(
      new Error("Failed to deserialize column of type 'void'"),
    );

    await expect(withRankingSnapshotLock(async () => 'ok')).resolves.toBe('ok');

    expect(database.$queryRaw).not.toHaveBeenCalled();
    expect(database.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, lockKey] = database.$executeRaw.mock.calls[0];
    expect(strings).toEqual(['SELECT pg_advisory_xact_lock(', ')']);
    expect(lockKey).toBe(0x424f5448n);
  });
});
