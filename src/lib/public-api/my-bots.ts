import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type {
  DeveloperFollowResponseDTO,
  InstallationResponseDTO,
  Locale,
  MyBotsBotItemDTO,
  MyBotsDeveloperItemDTO,
  MyBotsResponseDTO,
  MyBotsView,
} from '@/types/api-contract';
import { listBookmarks } from './bookmark';
import { normalizeDeveloperHandle, type DeveloperProvider } from './developer-handle';
import { PublicApiError } from './errors';
import { acquireAdvisoryLock } from './locks';
import { selectSummary, utcDateKey } from './localization';
import { lockActiveUser } from './user-lock';

interface SetInstallationInput {
  slug: string;
  userId: string;
  active: boolean;
  now?: Date;
}

interface SetDeveloperFollowInput {
  userId: string;
  provider: DeveloperProvider;
  handle: string;
  active: boolean;
  now?: Date;
}

interface ListMyBotsInput {
  userId: string;
  view: MyBotsView;
  locale: Locale;
  page: number;
  pageSize: number;
  now?: Date;
}

const publicBotWhere = {
  status: { in: ['active', 'archived'] },
  reports: { some: { status: 'published', isCurrent: true } },
} satisfies Prisma.BotWhereInput;

function botItemSelect(userId: string) {
  return {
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
    installations: {
      where: { userId },
      select: { userId: true },
      take: 1,
    },
  } satisfies Prisma.BotSelect;
}

type BotItemRow = Prisma.BotGetPayload<{ select: ReturnType<typeof botItemSelect> }>;

type BotSource = MyBotsBotItemDTO['source'];

function pagination(page: number, pageSize: number): { skip: number; take: number } {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

async function exactAuthorBotIds(provider: DeveloperProvider, handle: string): Promise<string[]> {
  const rows = provider === 'x'
    ? await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM bots WHERE lower(author_handle) = lower(${handle})`
    : await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM bots WHERE lower(author_github) = lower(${handle})`;
  return rows.map((row) => row.id);
}

async function currentRanks(
  bots: readonly Pick<BotItemRow, 'id'>[],
  now: Date,
): Promise<Map<string, number | null>> {
  const ranks = new Map<string, number | null>();
  if (bots.length === 0) return ranks;

  const snapshotDate = new Date(`${utcDateKey(now)}T00:00:00.000Z`);
  const revision = await prisma.snapshotRevision.findFirst({
    where: { snapshotDate },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!revision) return ranks;

  const rows = await prisma.rankingsSnapshot.findMany({
    where: {
      snapshotDate,
      revision: revision.revision,
      boardType: 'all_time',
      categoryKey: '_all',
      botId: { in: bots.map((bot) => bot.id) },
    },
    select: { botId: true, rank: true },
  });
  for (const row of rows) ranks.set(row.botId, row.rank);
  return ranks;
}

function toBotItem(
  bot: BotItemRow,
  source: BotSource,
  locale: Locale,
  ranks: ReadonlyMap<string, number | null>,
): MyBotsBotItemDTO {
  const report = bot.reports[0];
  if (!report) throw new Error('Current published report missing from MyBots query');
  return {
    source,
    botId: bot.id,
    slug: bot.slug,
    name: bot.name,
    officialUrl: bot.officialUrl,
    ...selectSummary(bot, locale),
    safetyLevel: report.safetyLevel,
    rank: report.safetyLevel === 'red' ? null : ranks.get(bot.id) ?? null,
    userInstalled: bot.installations.length > 0,
  };
}

export async function setInstallation(input: SetInstallationInput): Promise<InstallationResponseDTO> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    const bot = await tx.bot.findUnique({
      where: { slug: input.slug },
      select: { id: true, status: true },
    });
    const canWrite = input.active
      ? bot?.status === 'active'
      : bot?.status === 'active' || bot?.status === 'archived';
    if (!bot || !canWrite) throw new PublicApiError('not_found', 404);

    await acquireAdvisoryLock(tx, `installation:${bot.id}:${input.userId}`);
    const where = { userId_botId: { userId: input.userId, botId: bot.id } };
    if (input.active) {
      await tx.userBotInstallation.upsert({
        where,
        create: { userId: input.userId, botId: bot.id, createdAt: now },
        update: {},
      });
    } else {
      await tx.userBotInstallation.deleteMany({
        where: { userId: input.userId, botId: bot.id },
      });
    }
    return { botId: bot.id, active: input.active };
  });
}

export async function setDeveloperFollow(input: SetDeveloperFollowInput): Promise<DeveloperFollowResponseDTO> {
  const handle = normalizeDeveloperHandle(input.provider, input.handle);
  if (!handle) throw new PublicApiError('invalid_request', 400);

  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    await acquireAdvisoryLock(
      tx,
      `developer-follow:${input.userId}:${input.provider}:${handle}`,
    );
    const where = {
      userId_provider_handleNormalized: {
        userId: input.userId,
        provider: input.provider,
        handleNormalized: handle,
      },
    };
    if (input.active) {
      await tx.developerFollow.upsert({
        where,
        create: {
          userId: input.userId,
          provider: input.provider,
          handleNormalized: handle,
          createdAt: now,
        },
        update: {},
      });
    } else {
      await tx.developerFollow.deleteMany({
        where: {
          userId: input.userId,
          provider: input.provider,
          handleNormalized: handle,
        },
      });
    }
    return { provider: input.provider, handle, active: input.active };
  });
}

async function listInstalled(input: ListMyBotsInput): Promise<MyBotsResponseDTO> {
  const select = {
    createdAt: true,
    bot: { select: botItemSelect(input.userId) },
  } satisfies Prisma.UserBotInstallationSelect;
  const where = { userId: input.userId, bot: publicBotWhere } satisfies Prisma.UserBotInstallationWhereInput;
  const [rows, total] = await Promise.all([
    prisma.userBotInstallation.findMany({
      where,
      select,
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      ...pagination(input.page, input.pageSize),
    }),
    prisma.userBotInstallation.count({ where }),
  ]);
  const ranks = await currentRanks(rows.map((row) => row.bot), input.now ?? new Date());
  const start = (input.page - 1) * input.pageSize;
  return {
    items: rows.map((row) => toBotItem(row.bot, 'installed', input.locale, ranks)),
    total,
    hasMore: start + rows.length < total,
  };
}

async function listCreated(input: ListMyBotsInput): Promise<MyBotsResponseDTO> {
  const identities = await prisma.userIdentity.findMany({
    where: { userId: input.userId, provider: { in: ['x', 'github'] } },
    select: { provider: true, handle: true },
  });
  const authorIdGroups = await Promise.all(identities.map(async (identity) => {
    const handle = normalizeDeveloperHandle(identity.provider, identity.handle);
    return handle ? exactAuthorBotIds(identity.provider, handle) : [];
  }));
  const authorBotIds = [...new Set(authorIdGroups.flat())];
  const authorFilters: Prisma.BotWhereInput[] = [];
  if (authorBotIds.length > 0) authorFilters.push({ id: { in: authorBotIds } });
  authorFilters.push({
    submissions: { some: { submitterUserId: input.userId, botId: { not: null } } },
  });
  const where = { ...publicBotWhere, OR: authorFilters } satisfies Prisma.BotWhereInput;
  const [rows, total] = await Promise.all([
    prisma.bot.findMany({
      where,
      select: botItemSelect(input.userId),
      distinct: ['id'],
      orderBy: [
        { firstCitedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
      ...pagination(input.page, input.pageSize),
    }),
    prisma.bot.count({ where }),
  ]);
  const ranks = await currentRanks(rows, input.now ?? new Date());
  const start = (input.page - 1) * input.pageSize;
  return {
    items: rows.map((bot) => toBotItem(bot, 'created', input.locale, ranks)),
    total,
    hasMore: start + rows.length < total,
  };
}

async function listBookmarked(input: ListMyBotsInput): Promise<MyBotsResponseDTO> {
  const result = await listBookmarks({
    userId: input.userId,
    locale: input.locale,
    page: input.page,
    pageSize: input.pageSize,
    now: input.now,
  });
  const installed = new Set<string>();
  if (result.items.length > 0) {
    const rows = await prisma.userBotInstallation.findMany({
      where: { userId: input.userId, botId: { in: result.items.map((item) => item.botId) } },
      select: { botId: true },
    });
    for (const row of rows) installed.add(row.botId);
  }
  return {
    items: result.items.map((item) => ({
      source: 'bookmarked',
      botId: item.botId,
      slug: item.slug,
      name: item.name,
      officialUrl: item.officialUrl,
      summary: item.summary,
      isSummaryMachineTranslated: item.isSummaryMachineTranslated,
      safetyLevel: item.safetyLevel,
      rank: item.safetyLevel === 'red' ? null : item.rank,
      userInstalled: installed.has(item.botId),
    })),
    total: result.total,
    hasMore: result.hasMore,
  };
}

async function listDevelopers(input: ListMyBotsInput): Promise<MyBotsResponseDTO> {
  const [rows, total] = await Promise.all([
    prisma.developerFollow.findMany({
      where: { userId: input.userId },
      select: { provider: true, handleNormalized: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { provider: 'asc' }, { handleNormalized: 'asc' }],
      ...pagination(input.page, input.pageSize),
    }),
    prisma.developerFollow.count({ where: { userId: input.userId } }),
  ]);
  const items: MyBotsDeveloperItemDTO[] = await Promise.all(rows.map(async (row) => {
    const handle = normalizeDeveloperHandle(row.provider, row.handleNormalized);
    if (!handle) throw new Error('Stored developer handle is invalid');
    const authorBotIds = await exactAuthorBotIds(row.provider, handle);
    const botCount = await prisma.bot.count({
      where: { ...publicBotWhere, id: { in: authorBotIds } },
    });
    return {
      provider: row.provider,
      handle,
      followedAt: row.createdAt.toISOString(),
      botCount,
    };
  }));
  const start = (input.page - 1) * input.pageSize;
  return { items, total, hasMore: start + rows.length < total };
}

export async function listMyBots(input: ListMyBotsInput): Promise<MyBotsResponseDTO> {
  switch (input.view) {
    case 'installed':
      return listInstalled(input);
    case 'created':
      return listCreated(input);
    case 'bookmarked':
      return listBookmarked(input);
    case 'developers':
      return listDevelopers(input);
  }
}
