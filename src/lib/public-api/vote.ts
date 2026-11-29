import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type { VoteRequestDTO, VoteResponseDTO } from '@/types/api-contract';
import { PublicApiError } from './errors';
import { acquireAdvisoryLock } from './locks';
import { utcDateKey } from './localization';
import { lockActiveUser } from './user-lock';

interface SetVoteInput {
  slug: string;
  userId: string;
  active: boolean;
  navSource?: VoteRequestDTO['navSource'];
  now?: Date;
}

async function maximumAccountWeight(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<number> {
  const identities = await tx.userIdentity.findMany({
    where: { userId },
    select: { accountWeight: true },
  });
  return identities.reduce(
    (maximum, identity) => Math.max(maximum, identity.accountWeight),
    0,
  );
}

export async function setVote(input: SetVoteInput): Promise<VoteResponseDTO> {
  const now = input.now ?? new Date();
  const metricDate = new Date(`${utcDateKey(now)}T00:00:00.000Z`);

  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    const bot = await tx.bot.findUnique({
      where: { slug: input.slug },
      select: { id: true, status: true },
    });
    if (!bot || bot.status !== 'active') {
      throw new PublicApiError('not_found', 404);
    }

    await acquireAdvisoryLock(tx, `vote:${bot.id}:${input.userId}`);
    const vote = await tx.inSiteVote.findUnique({
      where: { botId_userId: { botId: bot.id, userId: input.userId } },
      select: { accountWeight: true, createdAt: true, revokedAt: true },
    });

    if (input.active) {
      if (!vote) {
        const accountWeight = await maximumAccountWeight(tx, input.userId);
        await tx.inSiteVote.create({
          data: {
            botId: bot.id,
            userId: input.userId,
            accountWeight,
            navSource: input.navSource ?? null,
            createdAt: now,
            revokedAt: null,
          },
        });
        await tx.inSiteMetricsDaily.upsert({
          where: { botId_date: { botId: bot.id, date: metricDate } },
          create: {
            botId: bot.id,
            date: metricDate,
            rawUpvotes: 1,
            weightedUpvotes: accountWeight,
          },
          update: {
            rawUpvotes: { increment: 1 },
            weightedUpvotes: { increment: accountWeight },
          },
        });
      } else if (vote.revokedAt !== null) {
        const accountWeight = await maximumAccountWeight(tx, input.userId);
        await tx.inSiteVote.update({
          where: { botId_userId: { botId: bot.id, userId: input.userId } },
          data: {
            accountWeight,
            navSource: input.navSource ?? null,
            createdAt: now,
            revokedAt: null,
          },
        });
        await tx.inSiteMetricsDaily.upsert({
          where: { botId_date: { botId: bot.id, date: metricDate } },
          create: {
            botId: bot.id,
            date: metricDate,
            rawUpvotes: 1,
            weightedUpvotes: accountWeight,
          },
          update: {
            rawUpvotes: { increment: 1 },
            weightedUpvotes: { increment: accountWeight },
          },
        });
      } else {
        await tx.inSiteVote.update({
          where: { botId_userId: { botId: bot.id, userId: input.userId } },
          data: { navSource: input.navSource ?? null },
        });
      }
    } else if (vote?.revokedAt === null) {
      const revoked = await tx.inSiteVote.updateMany({
        where: {
          botId: bot.id,
          userId: input.userId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      if (revoked.count === 1) {
        const removalMetricDate = new Date(`${utcDateKey(vote.createdAt)}T00:00:00.000Z`);
        const rawMetric = await tx.inSiteMetricsDaily.updateMany({
          where: {
            botId: bot.id,
            date: removalMetricDate,
            rawUpvotes: { gt: 0 },
          },
          data: { rawUpvotes: { decrement: 1 } },
        });
        if (rawMetric.count === 1) {
          await tx.inSiteMetricsDaily.updateMany({
            where: {
              botId: bot.id,
              date: removalMetricDate,
              weightedUpvotes: { gte: vote.accountWeight },
            },
            data: { weightedUpvotes: { decrement: vote.accountWeight } },
          });
        }
      }
    }

    const rawUpvotes = await tx.inSiteVote.count({
      where: { botId: bot.id, revokedAt: null },
    });
    return { botId: bot.id, active: input.active, rawUpvotes };
  });
}
