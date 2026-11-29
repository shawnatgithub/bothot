import { unstable_cache } from 'next/cache';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type {
  LeaderboardItemDTO,
  LeaderboardQuery,
  LeaderboardResponseDTO,
} from '@/types/api-contract';
import { publicCacheOptions } from './cache';
import { PublicApiError } from './errors';
import {
  addUtcDays,
  isNewBot,
  selectSummary,
  utcDateKey,
  weeklyGrowthRate,
} from './localization';
import { getInteractionState } from './personalization';

const leaderboardSelect = {
  botId: true,
  boardType: true,
  score: true,
  displayScore: true,
  rank: true,
  safetyLevel: true,
  rankDelta7d: true,
  newCitations7d: true,
  bot: {
    select: {
      id: true,
      slug: true,
      name: true,
      officialUrl: true,
      summaryEn: true,
      summaryZh: true,
      summaryZhProofread: true,
      hasRoutine: true,
      firstCitedAt: true,
      authorHandle: true,
      connectors: {
        select: {
          connector: { select: { key: true, name: true, icon: true } },
        },
        orderBy: { connector: { key: 'asc' } },
      },
      categories: {
        select: {
          category: { select: { key: true, nameEn: true, nameZh: true } },
        },
        orderBy: { category: { key: 'asc' } },
        take: 1,
      },
      reports: {
        where: { status: 'published', isCurrent: true },
        select: { subTags: true },
        take: 1,
      },
      _count: {
        select: {
          votes: { where: { revokedAt: null } },
        },
      },
    },
  },
} satisfies Prisma.RankingsSnapshotSelect;

type LeaderboardRow = Prisma.RankingsSnapshotGetPayload<{ select: typeof leaderboardSelect }>;
type TrendingMode = LeaderboardResponseDTO['trendingMode'];

export function paginateLeaderboardRows<T extends { rank: number | null }>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): { items: T[]; total: number; hasMore: boolean } {
  const start = (page - 1) * pageSize;
  return {
    items: rows.slice(start, start + pageSize),
    total: rows.length,
    hasMore: start + pageSize < rows.length,
  };
}

function searchFilter(value: string): Prisma.BotWhereInput {
  const contains = { contains: value, mode: 'insensitive' } as const;
  return {
    OR: [
      { name: contains },
      { summaryEn: contains },
      { summaryZh: contains },
      { authorHandle: contains },
      { authorGithub: contains },
      { connectors: { some: { connector: { key: contains } } } },
      { connectors: { some: { connector: { name: contains } } } },
    ],
  };
}

function snapshotWhere(
  query: LeaderboardQuery,
  snapshotDate: Date,
  revision: number,
  boardType: LeaderboardQuery['board'],
): Prisma.RankingsSnapshotWhereInput {
  const bot: Prisma.BotWhereInput = { status: 'active' };
  if (query.connectors && query.connectors.length > 0) {
    bot.AND = query.connectors.map((key) => ({
      connectors: { some: { connector: { key } } },
    }));
  }
  if (query.hasRoutine !== undefined) bot.hasRoutine = query.hasRoutine;
  if (query.category) {
    bot.categories = { some: { category: { key: query.category } } };
  }
  if (query.q) Object.assign(bot, searchFilter(query.q));

  return {
    snapshotDate,
    revision,
    boardType,
    categoryKey: '_all',
    bot,
    // T-13 透镜优先；未设置时回退旧的两个风险开关（三者都物化为顶层 safetyLevel）。
    ...(query.safetyLevel
      ? { safetyLevel: query.safetyLevel }
      : query.onlyLowRisk
        ? { safetyLevel: 'green' as const }
        : query.hideInsufficient
          ? { safetyLevel: { not: 'gray' as const } }
          : {}),
  };
}

/**
 * T-13：Hero 风险分布与透镜计数使用"除风险档位筛选外"的同一 where。
 * 三个风险筛选参数都物化为顶层 safetyLevel 键，剥离它即得到基础筛选。
 */
function buildLevelTotalsWhere(
  query: LeaderboardQuery,
  snapshotDate: Date,
  revision: number,
  boardType: LeaderboardQuery['board'],
): Prisma.RankingsSnapshotWhereInput {
  const base = snapshotWhere(query, snapshotDate, revision, boardType);
  // 三个风险筛选参数都物化为顶层 safetyLevel 键，删除它即得到基础筛选。
  delete (base as { safetyLevel?: unknown }).safetyLevel;
  return base;
}

const EMPTY_LEVEL_TOTALS = { green: 0, yellow: 0, gray: 0, red: 0 } as const;

function compareNonRed(a: LeaderboardRow, b: LeaderboardRow): number {
  return (
    (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) ||
    b.displayScore - a.displayScore ||
    a.botId.localeCompare(b.botId)
  );
}

function compareRed(a: LeaderboardRow, b: LeaderboardRow): number {
  return b.displayScore - a.displayScore || a.botId.localeCompare(b.botId);
}

function stringSubTags(value: Prisma.JsonValue): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function localizedCategory(
  relation: { category: { key: string; nameEn: string; nameZh: string } }[] | undefined,
  locale: LeaderboardQuery['locale'],
): LeaderboardItemDTO['category'] {
  const entry = relation?.[0]?.category;
  if (!entry) return null;
  const name = locale === 'zh' && entry.nameZh.trim().length > 0 ? entry.nameZh : entry.nameEn;
  return { key: entry.key, name };
}

function toItem(
  row: LeaderboardRow,
  query: LeaderboardQuery,
  snapshotDate: Date,
  citations: Map<string, number>,
  previousScore: number | null | undefined,
  includeWeeklyGrowth: boolean,
): LeaderboardItemDTO {
  const summary = selectSummary(row.bot, query.locale);
  const subTags = row.bot.reports[0]?.subTags;
  const isTrending = row.boardType === 'trending' || row.boardType === 'trending_simple';
  return {
    botId: row.botId,
    slug: row.bot.slug,
    name: row.bot.name,
    officialUrl: row.bot.officialUrl,
    ...summary,
    rank: row.safetyLevel === 'red' ? null : row.rank,
    rankDelta7d: row.rankDelta7d,
    isNew: isNewBot(row.bot.firstCitedAt, snapshotDate),
    displayScore: row.displayScore,
    safetyLevel: row.safetyLevel,
    authorHandle: row.bot.authorHandle,
    category: localizedCategory(row.bot.categories, query.locale),
    subTags: subTags === undefined ? [] : stringSubTags(subTags),
    connectors: row.bot.connectors.map(({ connector }) => connector),
    githubCitations: citations.get(`${row.botId}:github`) ?? 0,
    xCitations: citations.get(`${row.botId}:x`) ?? 0,
    ...(isTrending && row.newCitations7d !== null
      ? { newCitations7d: row.newCitations7d }
      : {}),
    ...(includeWeeklyGrowth ? { weeklyGrowthRate: weeklyGrowthRate(row.score, previousScore ?? null) } : {}),
    rawUpvotes: row.bot._count.votes,
    userUpvoted: false,
    userBookmarked: false,
    userInstalled: false,
  };
}

async function readPublicLeaderboard(
  query: LeaderboardQuery,
  snapshotDateKey: string,
): Promise<LeaderboardResponseDTO> {
  const snapshotDate = new Date(`${snapshotDateKey}T00:00:00.000Z`);
  const revision = await prisma.snapshotRevision.findFirst({
    where: { snapshotDate },
    orderBy: { revision: 'desc' },
    select: { revision: true, createdAt: true },
  });
  if (!revision) throw new PublicApiError('snapshot_unavailable', 503);

  const trendingRows = await prisma.rankingsSnapshot.findMany({
    where: {
      snapshotDate,
      revision: revision.revision,
      boardType: { in: ['trending', 'trending_simple'] },
    },
    select: { boardType: true },
  });
  const boards = new Set(trendingRows.map((row) => row.boardType));
  const trendingMode: TrendingMode = boards.has('trending')
    ? 'formal'
    : boards.has('trending_simple')
      ? 'simple'
      : 'closed';
  const effectiveBoard = query.board === 'trending'
    ? trendingMode === 'formal'
      ? 'trending'
      : trendingMode === 'simple'
        ? 'trending_simple'
        : null
    : query.board;

  const rows = effectiveBoard
    ? await prisma.rankingsSnapshot.findMany({
        where: snapshotWhere(query, snapshotDate, revision.revision, effectiveBoard),
        select: leaderboardSelect,
      })
    : [];
  const botIds = rows.map((row) => row.botId);
  const levelTotalsWhere = effectiveBoard
    ? buildLevelTotalsWhere(query, snapshotDate, revision.revision, effectiveBoard)
    : null;
  const [citationGroups, levelGroups, cutoff] = await Promise.all([
    botIds.length > 0
      ? prisma.citationSignal.groupBy({
          by: ['botId', 'sourceType'],
          where: {
            botId: { in: botIds },
            sourceType: { in: ['github', 'x'] },
            isSelfCitation: false,
            isTeamCitation: false,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    levelTotalsWhere
      ? prisma.rankingsSnapshot.groupBy({
          by: ['safetyLevel'],
          where: levelTotalsWhere,
          _count: { _all: true },
        })
      : Promise.resolve([]),
    prisma.systemConfig.findUnique({
      where: { key: 'x_data_cutoff_date' },
      select: { value: true },
    }),
  ]);
  const citations = new Map(citationGroups.map((group) => [
    `${group.botId}:${group.sourceType}`,
    group._count._all,
  ]));
  const levelTotals = {
    ...EMPTY_LEVEL_TOTALS,
    ...Object.fromEntries(levelGroups.map((group) => [group.safetyLevel, group._count._all])),
  } as LeaderboardResponseDTO['levelTotals'];

  const includeWeeklyGrowth = trendingMode === 'formal' && effectiveBoard === 'trending';
  const previousScores = new Map<string, number>();
  if (includeWeeklyGrowth && rows.length > 0) {
    const previousDate = addUtcDays(snapshotDate, -7);
    const previousRevision = await prisma.snapshotRevision.findFirst({
      where: { snapshotDate: previousDate },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    if (previousRevision) {
      const previousRows = await prisma.rankingsSnapshot.findMany({
        where: {
          snapshotDate: previousDate,
          revision: previousRevision.revision,
          boardType: 'trending',
          categoryKey: '_all',
          botId: { in: botIds },
        },
        select: { botId: true, score: true },
      });
      for (const row of previousRows) previousScores.set(row.botId, row.score);
    }
  }

  const nonRed = rows.filter((row) => row.safetyLevel !== 'red').sort(compareNonRed);
  const red = rows.filter((row) => row.safetyLevel === 'red').sort(compareRed);
  const page = paginateLeaderboardRows(nonRed, query.page, query.pageSize);
  const collapsed = paginateLeaderboardRows(red, query.redPage, query.pageSize);
  const collapsedItems = query.onlyLowRisk ? [] : collapsed.items;

  return {
    snapshotDate: snapshotDateKey,
    revision: revision.revision,
    updatedAtUtc: revision.createdAt.toISOString(),
    boardType: query.board,
    trendingMode,
    xDataCutoffDate: typeof cutoff?.value === 'string' ? cutoff.value : null,
    levelTotals,
    items: page.items.map((row) => toItem(
      row,
      query,
      snapshotDate,
      citations,
      previousScores.get(row.botId),
      includeWeeklyGrowth,
    )),
    collapsedRedItems: collapsedItems.map((row) => toItem(
      row,
      query,
      snapshotDate,
      citations,
      previousScores.get(row.botId),
      includeWeeklyGrowth,
    )),
    total: page.total,
    hasMore: page.hasMore,
    collapsedRedTotal: query.onlyLowRisk ? 0 : collapsed.total,
    collapsedRedHasMore: query.onlyLowRisk ? false : collapsed.hasMore,
    collapsedRedPage: query.redPage,
  };
}

const getCachedLeaderboard = unstable_cache(
  readPublicLeaderboard,
  ['public-leaderboard'],
  publicCacheOptions(),
);

export async function getLeaderboard(input: {
  query: LeaderboardQuery;
  userId: string | null;
  now?: Date;
}): Promise<LeaderboardResponseDTO> {
  const publicResult = await getCachedLeaderboard(
    input.query,
    utcDateKey(input.now ?? new Date()),
  );
  const botIds = [...publicResult.items, ...publicResult.collapsedRedItems].map(
    (item) => item.botId,
  );
  const interactionState = await getInteractionState(input.userId, botIds);
  const personalize = (item: LeaderboardItemDTO): LeaderboardItemDTO => ({
    ...item,
    userUpvoted: interactionState.get(item.botId)?.userUpvoted ?? false,
    userBookmarked: interactionState.get(item.botId)?.userBookmarked ?? false,
    userInstalled: interactionState.get(item.botId)?.userInstalled ?? false,
  });
  return {
    ...publicResult,
    items: publicResult.items.map(personalize),
    collapsedRedItems: publicResult.collapsedRedItems.map(personalize),
  };
}
