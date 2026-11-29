/**
 * Local-dev stand-in for the Vercel Cron daily snapshot job
 * (src/app/api/cron/daily-snapshot/route.ts → generateDailySnapshot).
 * Uses the existing pure ranking builders; creates revision latest+1 for the
 * current UTC date (revision 0 on a brand-new day). Nothing is deleted.
 *
 * Usage: pnpm exec tsx scripts/collection/generate-daily-snapshot.ts
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

import { PrismaClient, type Prisma } from '../../src/generated/prisma/client';
import { buildRankingBoards } from '../../src/lib/ranking/score';
import { loadRankingParams } from '../../src/lib/ranking/params';
import { addUtcDays, utcDate } from '../../src/lib/ranking/time';
import type { RankingBoardType, RankingInput, RankingPreviousRow } from '../../src/lib/ranking/types';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

const RANKING_SNAPSHOT_LOCK = 0x424f5448n; // same id as src/lib/ranking/snapshot.ts
const TRENDING_FORMAL_CONFIG_KEY = 'ranking.trending_formal_enabled';
const CACHE_PENDING_CONFIG_KEY = 'ranking.cache_invalidation_pending';
const RANKINGS_CACHE_TAG = 'rankings';

async function main(): Promise<void> {
  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const validated = validateLocalDatabaseUrl(connectionString);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validated }) });

  try {
    const date = utcDate(new Date());
    const summary = await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RANKING_SNAPSHOT_LOCK})`;
      const existing = await tx.snapshotRevision.findUnique({
        where: { snapshotDate_revision: { snapshotDate: date, revision: 0 } },
        select: { revision: true },
      });
      if (existing) {
        return { snapshotDate: date.toISOString().slice(0, 10), revision: existing.revision, note: 'already exists' };
      }
      const latest = await tx.snapshotRevision.findFirst({
        where: { snapshotDate: date },
        orderBy: { revision: 'desc' },
        select: { revision: true },
      });
      const revision = (latest?.revision ?? -1) + 1;

      const loaded = await loadRankingParams(tx, date);
      const bots = await tx.bot.findMany({
        where: { status: 'active' },
        select: {
          id: true,
          collectedAt: true,
          firstCitedAt: true,
          reports: { where: { status: 'published', isCurrent: true }, select: { safetyLevel: true } },
        },
      });
      const broken = bots.filter((bot) => bot.reports.length !== 1);
      if (broken.length > 0) throw new Error(`${broken.length} active bots lack exactly one current report`);

      const citations = await tx.citationSignal.findMany({
        where: {
          sourceType: { in: ['github', 'x'] },
          isSelfCitation: false,
          isTeamCitation: false,
          citedAt: { lte: date },
          bot: { status: 'active' },
        },
        select: { botId: true, sourceType: true, citerHandle: true, citedAt: true },
      });
      const launch = await tx.snapshotRevision.findFirst({
        where: { triggerType: 'daily' },
        orderBy: { snapshotDate: 'asc' },
        select: { snapshotDate: true },
      });
      const formalConfig = await tx.systemConfig.findUnique({
        where: { key: TRENDING_FORMAL_CONFIG_KEY },
        select: { value: true },
      });
      const persistedFormal = formalConfig?.value === true;
      const formal = persistedFormal
        ? null
        : await tx.rankingsSnapshot.findFirst({
            where: { boardType: 'trending', snapshotDate: { lt: date } },
            select: { botId: true },
          });

      const previousDate = addUtcDays(date, -loaded.params.rankDeltaDays);
      const previousRevision = await tx.snapshotRevision.findFirst({
        where: { snapshotDate: previousDate },
        orderBy: { revision: 'desc' },
        select: { revision: true },
      });
      const previousRows: RankingPreviousRow[] = previousRevision
        ? (
            await tx.rankingsSnapshot.findMany({
              where: { snapshotDate: previousDate, revision: previousRevision.revision },
              select: { boardType: true, botId: true, rank: true },
            })
          ).map((row) => ({ boardType: row.boardType as RankingBoardType, botId: row.botId, rank: row.rank }))
        : [];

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
        previousRows,
      };
      const result = buildRankingBoards(input);
      if (result.trendingMode === 'formal' && !persistedFormal) {
        await tx.systemConfig.upsert({
          where: { key: TRENDING_FORMAL_CONFIG_KEY },
          create: { key: TRENDING_FORMAL_CONFIG_KEY, value: true, updatedBy: 'system:daily-snapshot' },
          update: { value: true, updatedBy: 'system:daily-snapshot' },
        });
      }
      for (const bot of bots) {
        const effective = result.firstCitedAt[bot.id];
        if (effective && effective.getTime() !== bot.firstCitedAt?.getTime()) {
          await tx.bot.update({ where: { id: bot.id }, data: { firstCitedAt: effective } });
        }
      }
      await tx.snapshotRevision.create({
        data: { snapshotDate: date, revision, triggerType: 'daily', triggerBotId: null, triggeredBy: 'script:generate-daily-snapshot' },
      });
      const rows: Prisma.RankingsSnapshotCreateManyInput[] = Object.values(result.boards).flatMap((board) =>
        board.map((row) => ({
          snapshotDate: date,
          revision,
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
      if (rows.length > 0) await tx.rankingsSnapshot.createMany({ data: rows });
      const token = `daily:${date.toISOString().slice(0, 10)}:${revision}`;
      await tx.systemConfig.upsert({
        where: { key: CACHE_PENDING_CONFIG_KEY },
        create: { key: CACHE_PENDING_CONFIG_KEY, value: token, updatedBy: 'system:snapshot' },
        update: { value: token, updatedBy: 'system:snapshot' },
      });
      return {
        snapshotDate: date.toISOString().slice(0, 10),
        revision,
        rows: rows.length,
        boards: Object.fromEntries(
          Object.entries(result.boards).map(([key, value]) => [key, value.length]),
        ) as Record<RankingBoardType, number>,
      };
    }, { timeout: 300_000, maxWait: 20_000 });
    console.log(JSON.stringify(summary, null, 2));

    try {
      const nextCache = (await import('next/cache')) as { revalidateTag: (tag: string, opts?: { expire?: number }) => void };
      nextCache.revalidateTag(RANKINGS_CACHE_TAG, { expire: 0 });
      await client.systemConfig.updateMany({
        where: { key: CACHE_PENDING_CONFIG_KEY },
        data: { value: false, updatedBy: 'system:cache-revalidation' },
      });
      console.log('rankings cache revalidated in-process');
    } catch (error) {
      console.warn(`revalidateTag unavailable outside Next runtime (${error instanceof Error ? error.message : String(error)}); pending flag stays set; page cache expires within 300s`);
    }
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
