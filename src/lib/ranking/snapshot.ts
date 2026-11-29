import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import { revalidateRankings } from './cache';
import { loadRankingParams, parseRankingParams } from './params';
import { buildRankingBoards, compareBotIds } from './score';
import { addUtcDays, calendarDaysBetween, utcDate } from './time';
import type {
  RankingBoardType,
  RankingInput,
  RankingPreviousRow,
  RankingSafetyLevel,
  RankingTriggerType,
} from './types';

export interface SnapshotSummary {
  snapshotDate: string;
  revision: number;
  boards: Record<RankingBoardType, number>;
  rows: number;
}

export interface RecalculateSnapshotInput {
  botId: string;
  triggerType: RankingTriggerType;
  triggeredBy: string;
  now?: Date;
}

export interface RecalculateSnapshotTransactionInput {
  botId: string;
  triggerType: RankingTriggerType;
  triggeredBy: string;
  now: Date;
}

export interface RecalculateSnapshotResult {
  recalculated: boolean;
  snapshotDate: string;
  revision: number | null;
}

type SnapshotRow = Prisma.RankingsSnapshotGetPayload<Record<string, never>>;

const RANKING_SNAPSHOT_LOCK = 0x424f5448n;
const TRENDING_FORMAL_CONFIG_KEY = 'ranking.trending_formal_enabled';
const CACHE_PENDING_CONFIG_KEY = 'ranking.cache_invalidation_pending';
const safetySeverity: Record<RankingSafetyLevel, number> = {
  green: 0,
  yellow: 1,
  gray: 2,
  red: 3,
};

async function lockSnapshot(client: Prisma.TransactionClient): Promise<void> {
  await client.$executeRaw`SELECT pg_advisory_xact_lock(${RANKING_SNAPSHOT_LOCK})`;
}

async function markCachePending(client: Prisma.TransactionClient, token: string): Promise<void> {
  await client.systemConfig.upsert({
    where: { key: CACHE_PENDING_CONFIG_KEY },
    create: {
      key: CACHE_PENDING_CONFIG_KEY,
      value: token,
      updatedBy: 'system:snapshot',
    },
    update: { value: token, updatedBy: 'system:snapshot' },
  });
}

async function flushPendingRankingsCache(): Promise<void> {
  const pending = await prisma.systemConfig.findUnique({
    where: { key: CACHE_PENDING_CONFIG_KEY },
    select: { value: true },
  });
  if (typeof pending?.value !== 'string' || pending.value.length === 0) return;
  revalidateRankings();
  await prisma.systemConfig.updateMany({
    where: { key: CACHE_PENDING_CONFIG_KEY, value: { equals: pending.value } },
    data: { value: false, updatedBy: 'system:cache-revalidation' },
  });
}

export async function withRankingSnapshotLock<T>(
  operation: (client: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const result = await prisma.$transaction(async (client) => {
    await lockSnapshot(client);
    return operation(client);
  });
  await flushPendingRankingsCache();
  return result;
}

function emptyCounts(): Record<RankingBoardType, number> {
  return { all_time: 0, new: 0, trending: 0, trending_simple: 0 };
}

async function summarize(
  client: Prisma.TransactionClient,
  date: Date,
  revision: number,
): Promise<SnapshotSummary> {
  const rows = await client.rankingsSnapshot.findMany({
    where: { snapshotDate: date, revision },
    select: { boardType: true },
  });
  const boards = emptyCounts();
  for (const row of rows) boards[row.boardType as RankingBoardType] += 1;
  return {
    snapshotDate: date.toISOString().slice(0, 10),
    revision,
    boards,
    rows: rows.length,
  };
}

async function previousRows(
  client: Prisma.TransactionClient,
  date: Date,
): Promise<RankingPreviousRow[]> {
  const revision = await client.snapshotRevision.findFirst({
    where: { snapshotDate: date },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!revision) return [];
  const rows = await client.rankingsSnapshot.findMany({
    where: { snapshotDate: date, revision: revision.revision },
    select: { boardType: true, botId: true, rank: true },
  });
  return rows.map((row) => ({
    boardType: row.boardType as RankingBoardType,
    botId: row.botId,
    rank: row.rank,
  }));
}

export async function generateDailySnapshot(
  options: { now?: Date } = {},
): Promise<SnapshotSummary> {
  const date = utcDate(options.now ?? new Date());
  const summary = await prisma.$transaction(async (client) => {
    await lockSnapshot(client);
    const existing = await client.snapshotRevision.findUnique({
      where: { snapshotDate_revision: { snapshotDate: date, revision: 0 } },
      select: { revision: true },
    });
    if (existing) return summarize(client, date, 0);

    const loaded = await loadRankingParams(client, date);
    const bots = await client.bot.findMany({
      where: { status: 'active' },
      select: {
        id: true,
        collectedAt: true,
        firstCitedAt: true,
        reports: {
          where: { status: 'published', isCurrent: true },
          select: { safetyLevel: true },
        },
      },
    });
    if (bots.some((bot) => bot.reports.length !== 1)) {
      throw new Error('Active bot requires one current report');
    }
    const citations = await client.citationSignal.findMany({
      where: {
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
        citedAt: { lte: date },
        bot: { status: 'active' },
      },
      select: { botId: true, sourceType: true, citerHandle: true, citedAt: true },
    });
    const launch = await client.snapshotRevision.findFirst({
      where: { triggerType: 'daily' },
      orderBy: { snapshotDate: 'asc' },
      select: { snapshotDate: true },
    });
    const formalConfig = await client.systemConfig.findUnique({
      where: { key: TRENDING_FORMAL_CONFIG_KEY },
      select: { value: true },
    });
    const persistedFormal = formalConfig?.value === true;
    const formal = persistedFormal
      ? null
      : await client.rankingsSnapshot.findFirst({
          where: { boardType: 'trending', snapshotDate: { lt: date } },
          select: { botId: true },
        });
    const input: RankingInput = {
      snapshotAt: date,
      bots: bots.map((bot) => ({
        id: bot.id,
        collectedAt: bot.collectedAt,
        firstCitedAt: bot.firstCitedAt,
        safetyLevel: bot.reports[0].safetyLevel,
      })),
      citations: citations.map((row) => ({
        botId: row.botId,
        sourceType: row.sourceType as 'github' | 'x',
        citerHandle: row.citerHandle,
        citedAt: row.citedAt,
      })),
      params: loaded.params,
      paramsVersion: loaded.version,
      launchDate: launch?.snapshotDate ?? date,
      formalTrendingEnabled: persistedFormal || Boolean(formal),
      previousRows: await previousRows(client, addUtcDays(date, -loaded.params.rankDeltaDays)),
    };
    const result = buildRankingBoards(input);
    if (result.trendingMode === 'formal' && !persistedFormal) {
      await client.systemConfig.upsert({
        where: { key: TRENDING_FORMAL_CONFIG_KEY },
        create: {
          key: TRENDING_FORMAL_CONFIG_KEY,
          value: true,
          updatedBy: 'system:daily-snapshot',
        },
        update: { value: true, updatedBy: 'system:daily-snapshot' },
      });
    }
    for (const bot of bots) {
      const effective = result.firstCitedAt[bot.id];
      if (effective && effective.getTime() !== bot.firstCitedAt?.getTime()) {
        await client.bot.update({ where: { id: bot.id }, data: { firstCitedAt: effective } });
      }
    }
    await client.snapshotRevision.create({
      data: {
        snapshotDate: date,
        revision: 0,
        triggerType: 'daily',
        triggerBotId: null,
        triggeredBy: null,
      },
    });
    const rows = Object.values(result.boards).flatMap((board) =>
      board.map((row) => ({
        snapshotDate: date,
        revision: 0,
        boardType: row.boardType,
        categoryKey: '_all',
        botId: row.botId,
        score: row.score,
        displayScore: row.displayScore,
        rank: row.rank,
        safetyLevel: row.safetyLevel,
        rankDelta7d: row.rankDelta7d,
        newCitations7d: row.newCitations7d,
        paramsVersion: loaded.version,
      })),
    );
    if (rows.length > 0) await client.rankingsSnapshot.createMany({ data: rows });
    await markCachePending(client, `daily:${date.toISOString().slice(0, 10)}:0`);
    return {
      snapshotDate: date.toISOString().slice(0, 10),
      revision: 0,
      boards: Object.fromEntries(
        Object.entries(result.boards).map(([key, value]) => [key, value.length]),
      ) as Record<RankingBoardType, number>,
      rows: rows.length,
    };
  });
  await flushPendingRankingsCache();
  return summary;
}

function rerankBaseRows(rows: SnapshotRow[]): SnapshotRow[] {
  const groups = new Map<string, SnapshotRow[]>();
  for (const row of rows) {
    const key = `${row.boardType}:${row.categoryKey}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const result: SnapshotRow[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort(
      (a, b) =>
        b.score - a.score ||
        (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) ||
        compareBotIds(a.botId, b.botId),
    );
    let rank = 0;
    result.push(
      ...sorted.map((row) => ({
        ...row,
        rank: row.safetyLevel === 'red' ? null : ++rank,
      })),
    );
  }
  return result;
}

export async function recalculateSnapshotInTransaction(
  client: Prisma.TransactionClient,
  input: RecalculateSnapshotTransactionInput,
): Promise<RecalculateSnapshotResult> {
  const triggeredBy = input.triggeredBy.trim();
  if (!triggeredBy) throw new Error('Snapshot recalculation requires triggeredBy');
  await lockSnapshot(client);
  const date = utcDate(input.now);
  const latest = await client.snapshotRevision.findFirst({
    where: { snapshotDate: date },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!latest) {
    return { recalculated: false, snapshotDate: date.toISOString().slice(0, 10), revision: null };
  }

  const base = await client.rankingsSnapshot.findMany({
    where: { snapshotDate: date, revision: latest.revision },
  });
  const affected = base.filter((row) => row.botId === input.botId);
  const bot = await client.bot.findUnique({
    where: { id: input.botId },
    select: {
      status: true,
      reports: {
        where: { status: 'published', isCurrent: true },
        select: { safetyLevel: true },
      },
    },
  });
  if (!bot) throw new Error('Bot not found');
  if (input.triggerType === 'archived' && bot.status !== 'archived') {
    throw new Error('Archived trigger requires archived bot');
  }
  if (input.triggerType === 'taken_down' && bot.status !== 'taken_down') {
    throw new Error('Taken down trigger requires taken down bot');
  }
  if (input.triggerType === 'escalated') {
    if (bot.status !== 'active') {
      throw new Error('Escalated trigger requires active bot');
    }
    if (bot.reports.length !== 1) {
      throw new Error('Escalated trigger requires one current report');
    }
    const level = bot.reports[0].safetyLevel;
    if (level !== 'gray' && level !== 'red') {
      throw new Error('Escalated trigger requires gray or red report');
    }
  }
  if (affected.length === 0) {
    return {
      recalculated: false,
      snapshotDate: date.toISOString().slice(0, 10),
      revision: latest.revision,
    };
  }
  if (input.triggerType === 'escalated') {
    const level = bot.reports[0].safetyLevel;
    if (affected.some((row) => safetySeverity[row.safetyLevel] > safetySeverity[level])) {
      throw new Error('Escalated trigger cannot lower safety level');
    }
    if (affected.every((row) => row.safetyLevel === level)) {
      return {
        recalculated: false,
        snapshotDate: date.toISOString().slice(0, 10),
        revision: latest.revision,
      };
    }
  }

  const version = affected[0].paramsVersion;
  const paramsRow = await client.rankingParam.findUnique({
    where: { version },
    select: { params: true },
  });
  if (!paramsRow) throw new Error('Snapshot ranking params not found');
  const loaded = parseRankingParams(paramsRow.params);
  let rows = base.filter((row) => row.botId !== input.botId);
  if (input.triggerType === 'escalated') {
    const level = bot.reports[0].safetyLevel;
    rows = [
      ...rows,
      ...affected.map((row) => {
        const score =
          level === 'gray' && row.safetyLevel !== 'gray'
            ? row.score * loaded.safetyMultipliers.gray
            : row.score;
        return {
          ...row,
          safetyLevel: level,
          score,
          displayScore: Math.min(100, Math.round((100 * score) / loaded.displayDenominator)),
        };
      }),
    ];
  }
  const launch = await client.snapshotRevision.findFirst({
    where: { triggerType: 'daily' },
    orderBy: { snapshotDate: 'asc' },
    select: { snapshotDate: true },
  });
  const prior = await previousRows(client, addUtcDays(date, -loaded.rankDeltaDays));
  const priorMap = new Map(prior.map((row) => [`${row.boardType}:${row.botId}`, row.rank]));
  const ranked = rerankBaseRows(rows).map((row) => {
    const previousRank = priorMap.get(`${row.boardType}:${row.botId}`) ?? null;
    const showDelta = Boolean(
      launch &&
        calendarDaysBetween(date, launch.snapshotDate) >= loaded.rankDeltaHiddenDays,
    );
    return {
      ...row,
      rankDelta7d:
        showDelta && previousRank !== null && row.rank !== null
          ? previousRank - row.rank
          : null,
    };
  });
  const revision = latest.revision + 1;
  await client.snapshotRevision.create({
    data: {
      snapshotDate: date,
      revision,
      triggerType: input.triggerType,
      triggerBotId: input.botId,
      triggeredBy,
    },
  });
  if (ranked.length > 0) {
    await client.rankingsSnapshot.createMany({
      data: ranked.map((row) => ({
        snapshotDate: date,
        revision,
        boardType: row.boardType,
        categoryKey: row.categoryKey,
        botId: row.botId,
        score: row.score,
        displayScore: row.displayScore,
        rank: row.rank,
        safetyLevel: row.safetyLevel,
        rankDelta7d: row.rankDelta7d,
        newCitations7d: row.newCitations7d,
        paramsVersion: row.paramsVersion,
      })),
    });
  }
  await markCachePending(
    client,
    `intraday:${date.toISOString().slice(0, 10)}:${revision}:${input.botId}:${input.triggerType}`,
  );
  return { recalculated: true, snapshotDate: date.toISOString().slice(0, 10), revision };
}

export async function recalculateSnapshotForBot(
  input: RecalculateSnapshotInput,
): Promise<RecalculateSnapshotResult> {
  const triggeredBy = input.triggeredBy.trim();
  if (!triggeredBy) throw new Error('Snapshot recalculation requires triggeredBy');
  return withRankingSnapshotLock((client) =>
    recalculateSnapshotInTransaction(client, {
      ...input,
      triggeredBy,
      now: input.now ?? new Date(),
    }),
  );
}
