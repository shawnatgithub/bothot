import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type {
  BookmarkListResponseDTO,
  BookmarkResponseDTO,
  Locale,
} from '@/types/api-contract';
import { PublicApiError } from './errors';
import { acquireAdvisoryLock } from './locks';
import { selectSummary, utcDateKey } from './localization';
import { lockActiveUser } from './user-lock';

interface SetBookmarkInput {
  slug: string;
  userId: string;
  active: boolean;
  now?: Date;
}

interface ListBookmarksInput {
  userId: string;
  locale: Locale;
  page: number;
  pageSize: number;
  now?: Date;
}

const bookmarkListSelect = {
  createdAt: true,
  bot: {
    select: {
      id: true,
      slug: true,
      name: true,
      officialUrl: true,
      summaryEn: true,
      summaryZh: true,
      summaryZhProofread: true,
      reports: {
        where: { status: 'published', isCurrent: true },
        select: { safetyLevel: true },
        take: 1,
      },
    },
  },
} satisfies Prisma.BookmarkSelect;

type BookmarkListRow = Prisma.BookmarkGetPayload<{ select: typeof bookmarkListSelect }>;

function utcMetricDate(now: Date): Date {
  return new Date(`${utcDateKey(now)}T00:00:00.000Z`);
}

export async function setBookmark(input: SetBookmarkInput): Promise<BookmarkResponseDTO> {
  const now = input.now ?? new Date();
  const metricDate = utcMetricDate(now);

  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    const bot = await tx.bot.findUnique({
      where: { slug: input.slug },
      select: { id: true, status: true },
    });
    if (!bot || bot.status !== 'active') {
      throw new PublicApiError('not_found', 404);
    }

    await acquireAdvisoryLock(tx, `bookmark:${bot.id}:${input.userId}`);
    const bookmark = await tx.bookmark.findUnique({
      where: { userId_botId: { userId: input.userId, botId: bot.id } },
      select: { createdAt: true },
    });

    if (input.active) {
      if (!bookmark) {
        await tx.bookmark.upsert({
          where: { userId_botId: { userId: input.userId, botId: bot.id } },
          create: { userId: input.userId, botId: bot.id, createdAt: now },
          update: {},
        });
        await tx.inSiteMetricsDaily.upsert({
          where: { botId_date: { botId: bot.id, date: metricDate } },
          create: { botId: bot.id, date: metricDate, bookmarks: 1 },
          update: { bookmarks: { increment: 1 } },
        });
      }
    } else if (bookmark) {
      await tx.bookmark.delete({
        where: { userId_botId: { userId: input.userId, botId: bot.id } },
      });
      await tx.inSiteMetricsDaily.updateMany({
        where: {
          botId: bot.id,
          date: utcMetricDate(bookmark.createdAt),
          bookmarks: { gt: 0 },
        },
        data: { bookmarks: { decrement: 1 } },
      });
    }

    return { botId: bot.id, active: input.active };
  });
}

export async function listBookmarks(input: ListBookmarksInput): Promise<BookmarkListResponseDTO> {
  const where: Prisma.BookmarkWhereInput = {
    userId: input.userId,
    bot: {
      status: { in: ['active', 'archived'] },
      reports: { some: { status: 'published', isCurrent: true } },
    },
  };
  const start = (input.page - 1) * input.pageSize;
  const [rows, total] = await Promise.all([
    prisma.bookmark.findMany({
      where,
      select: bookmarkListSelect,
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip: start,
      take: input.pageSize,
    }),
    prisma.bookmark.count({ where }),
  ]);

  const ranks = new Map<string, number | null>();
  if (rows.length > 0) {
    const snapshotDate = utcMetricDate(input.now ?? new Date());
    const revision = await prisma.snapshotRevision.findFirst({
      where: { snapshotDate },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    if (revision) {
      const rankingRows = await prisma.rankingsSnapshot.findMany({
        where: {
          snapshotDate,
          revision: revision.revision,
          boardType: 'all_time',
          categoryKey: '_all',
          botId: { in: rows.map((row) => row.bot.id) },
        },
        select: { botId: true, rank: true },
      });
      for (const row of rankingRows) ranks.set(row.botId, row.rank);
    }
  }

  const items = rows.map((row: BookmarkListRow) => {
    const report = row.bot.reports[0];
    if (!report) throw new Error('Current published report missing from bookmark query');
    const summary = selectSummary(row.bot, input.locale);
    return {
      botId: row.bot.id,
      slug: row.bot.slug,
      name: row.bot.name,
      officialUrl: row.bot.officialUrl,
      summary: summary.summary,
      isSummaryMachineTranslated: summary.isSummaryMachineTranslated,
      safetyLevel: report.safetyLevel,
      rank: ranks.get(row.bot.id) ?? null,
      bookmarkedAt: row.createdAt.toISOString(),
    };
  });

  return {
    items,
    total,
    hasMore: start + rows.length < total,
  };
}
