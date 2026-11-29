import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type { z } from 'zod';
import type {
  DeleteAccountResponseDTO,
  Locale,
  MeDTO,
  MeQuerySchema,
} from '@/types/api-contract';
import { PublicApiError } from './errors';
import { selectSummary, utcDateKey } from './localization';
import { lockUser } from './user-lock';

export interface GetMeInput {
  userId: string;
  query: z.infer<typeof MeQuerySchema>;
}

const upvoteWhere = (userId: string) => ({
  userId,
  revokedAt: null,
  bot: {
    status: { in: ['active', 'archived'] },
    reports: { some: { status: 'published', isCurrent: true } },
  },
}) satisfies Prisma.InSiteVoteWhereInput;

const upvoteSelect = {
  createdAt: true,
  bot: {
    select: {
      id: true,
      slug: true,
      name: true,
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
} satisfies Prisma.InSiteVoteSelect;

type UpvoteRow = Prisma.InSiteVoteGetPayload<{ select: typeof upvoteSelect }>;

async function currentRanks(
  rows: readonly UpvoteRow[],
  now: Date,
): Promise<Map<string, number | null>> {
  const ranks = new Map<string, number | null>();
  if (rows.length === 0) return ranks;

  const snapshotDate = new Date(`${utcDateKey(now)}T00:00:00.000Z`);
  const revision = await prisma.snapshotRevision.findFirst({
    where: { snapshotDate },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!revision) return ranks;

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
  return ranks;
}

export async function getMe(input: GetMeInput): Promise<MeDTO> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      role: true,
      locale: true,
      createdAt: true,
      deletedAt: true,
    },
  });
  if (!user || user.deletedAt) throw new PublicApiError('forbidden', 403);

  const where = upvoteWhere(input.userId);
  const skip = (input.query.page - 1) * input.query.pageSize;
  const [identities, rows, total] = await Promise.all([
    prisma.userIdentity.findMany({
      where: { userId: input.userId },
      select: { provider: true, handle: true, linkedAt: true },
      orderBy: [{ provider: 'asc' }, { linkedAt: 'asc' }],
    }),
    prisma.inSiteVote.findMany({
      where,
      select: upvoteSelect,
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip,
      take: input.query.pageSize,
    }),
    prisma.inSiteVote.count({ where }),
  ]);

  const ranks = await currentRanks(rows, new Date());
  const locale: Locale = input.query.locale;
  const items: MeDTO['upvotes']['items'] = rows.map((row) => {
    const report = row.bot.reports[0];
    if (!report) throw new Error('Current published report missing from upvote query');
    return {
      botId: row.bot.id,
      slug: row.bot.slug,
      name: row.bot.name,
      ...selectSummary(row.bot, locale),
      safetyLevel: report.safetyLevel,
      rank: ranks.get(row.bot.id) ?? null,
      votedAt: row.createdAt.toISOString(),
    };
  });

  return {
    user: {
      id: user.id,
      role: user.role,
      locale: user.locale,
      createdAt: user.createdAt.toISOString(),
    },
    identities: identities.map((identity) => ({
      provider: identity.provider,
      handle: identity.handle,
      linkedAt: identity.linkedAt.toISOString(),
    })),
    upvotes: { items, total, hasMore: skip + rows.length < total },
  };
}

export interface DeleteAccountInput {
  userId: string;
  now?: Date;
}

export async function deleteAccount(
  input: DeleteAccountInput,
): Promise<DeleteAccountResponseDTO> {
  const now = input.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    const user = await lockUser(tx, input.userId);
    if (user.deletedAt || user.role !== 'user') {
      throw new PublicApiError('forbidden', 403);
    }

    await tx.userIdentity.deleteMany({ where: { userId: input.userId } });
    await tx.inSiteVote.deleteMany({ where: { userId: input.userId } });
    await tx.bookmark.deleteMany({ where: { userId: input.userId } });
    await tx.userBotInstallation.deleteMany({ where: { userId: input.userId } });
    await tx.developerFollow.deleteMany({ where: { userId: input.userId } });

    await tx.outboundClickEvent.updateMany({
      where: { userId: input.userId },
      data: {
        userId: null,
        ipHash: '0'.repeat(64),
        sessionId: null,
        referrer: null,
      },
    });

    await tx.citationSignal.updateMany({
      where: { collectedById: input.userId },
      data: { collectedById: null },
    });

    const submissions = await tx.submission.findMany({
      where: { submitterUserId: input.userId },
      select: { id: true },
    });
    for (const submission of submissions) {
      await tx.submission.updateMany({
        where: { id: submission.id, submitterUserId: input.userId },
        data: {
          submittedUrl: `https://deleted.invalid/submissions/${submission.id}`,
          canonicalKey: `deleted.invalid/submissions/${submission.id}`,
          reason: null,
          citationUrls: [],
        },
      });
    }

    const appeals = await tx.appeal.findMany({
      where: { userId: input.userId },
      select: { id: true },
    });
    for (const appeal of appeals) {
      await tx.appeal.updateMany({
        where: { id: appeal.id, userId: input.userId },
        data: {
          xHandle: `deleted:appeal:${appeal.id}`,
          contactEmail: null,
          reason: '',
          attachments: [],
        },
      });
    }

    await tx.user.update({
      where: { id: input.userId },
      data: { deletedAt: now },
    });

    await tx.adminAuditLog.create({
      data: {
        actorId: input.userId,
        action: 'account.delete',
        entityType: 'user',
        entityId: input.userId,
        before: Prisma.DbNull,
        after: { role: user.role },
        createdAt: now,
      },
    });

    return { deletedAt: now.toISOString(), signedOut: true as const };
  });
}
