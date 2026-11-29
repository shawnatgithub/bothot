/**
 * Phase D — publish step. Runs pre-publish compliance checks, then in one
 * transaction flips imported draft reports to published/current and pending
 * bots to active (§九.15). Afterwards regenerates the current UTC-date
 * snapshot as revision latest+1 WITHOUT deleting any existing revision row
 * (§九.13/§九.16), reusing the existing pure ranking builders, and marks the
 * rankings cache pending for revalidation.
 *
 * Usage: pnpm exec tsx scripts/collection/publish-bots.ts <manifest.json>
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

import { PrismaClient, type Prisma } from '../../src/generated/prisma/client';
import { buildRankingBoards } from '../../src/lib/ranking/score';
import { loadRankingParams } from '../../src/lib/ranking/params';
import { addUtcDays, utcDate } from '../../src/lib/ranking/time';
import type {
  RankingBoardType,
  RankingInput,
  RankingPreviousRow,
} from '../../src/lib/ranking/types';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

/** Same advisory lock id as src/lib/ranking/snapshot.ts (0x424f5448 = "BOTH"). */
const RANKING_SNAPSHOT_LOCK = 0x424f5448n;
const TRENDING_FORMAL_CONFIG_KEY = 'ranking.trending_formal_enabled';
const CACHE_PENDING_CONFIG_KEY = 'ranking.cache_invalidation_pending';
const RANKINGS_CACHE_TAG = 'rankings';

interface ImportManifest {
  runId: string;
  records: Array<{ botId: string; versionId: string; reportId: string; canonicalKey: string; slug: string }>;
}

function atomicRead(path: string): unknown {
  return JSON.parse(readFileSync(resolve(path), 'utf8'));
}

async function main(): Promise<void> {
  const [manifestPathArg] = process.argv.slice(2);
  if (!manifestPathArg) throw new Error('Usage: pnpm exec tsx scripts/collection/publish-bots.ts <manifest.json>');
  const manifest = atomicRead(manifestPathArg) as ImportManifest;
  if (!Array.isArray(manifest.records) || manifest.records.length === 0) {
    throw new Error('manifest has no records');
  }

  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const validated = validateLocalDatabaseUrl(connectionString);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validated }) });

  try {
    const botIds = manifest.records.map((record) => record.botId);
    const reportIds = manifest.records.map((record) => record.reportId);

    // ---------- pre-publish compliance checks (abort on any failure) ----------
    const importedBots = await client.bot.findMany({
      where: { id: { in: botIds } },
      select: {
        id: true,
        status: true,
        slug: true,
        versions: { select: { id: true, rawStorageKey: true } },
        reports: { select: { id: true, status: true, isCurrent: true, safetyLevel: true, ruleHits: true, zhProofread: true, auditMode: true } },
      },
    });
    if (importedBots.length !== botIds.length) {
      throw new Error(`manifest/database mismatch: ${botIds.length - importedBots.length} bots missing`);
    }
    const problems: string[] = [];
    for (const bot of importedBots) {
      if (bot.status !== 'pending') problems.push(`${bot.id}: status ${bot.status} != pending`);
      if (bot.versions.length !== 1 || bot.versions[0].rawStorageKey !== null) {
        problems.push(`${bot.id}: versions ${bot.versions.length} or rawStorageKey not null`);
      }
      if (bot.reports.length !== 1) problems.push(`${bot.id}: ${bot.reports.length} reports, expected 1 draft`);
      const report = bot.reports[0];
      if (!report) continue;
      if (report.status !== 'draft' || report.isCurrent) problems.push(`${bot.id}: report not draft`);
      if (report.auditMode !== 'auto') problems.push(`${bot.id}: auditMode ${report.auditMode}`);
      if (report.zhProofread !== false) problems.push(`${bot.id}: zhProofread not false`);
      if (report.safetyLevel === 'green') problems.push(`${bot.id}: green leaked from preflight`);
      if ((report.safetyLevel === 'red' || report.safetyLevel === 'yellow') && (!Array.isArray(report.ruleHits) || report.ruleHits.length === 0)) {
        problems.push(`${bot.id}: ${report.safetyLevel} without ruleHits`);
      }
    }
    if (problems.length > 0) {
      throw new Error(`pre-publish checks failed:\n${problems.slice(0, 20).join('\n')}`);
    }
    console.log(`pre-publish checks passed for ${importedBots.length} bots`);

    // ---------- publish ----------
    const publishedAt = new Date();
    await client.$transaction(async (tx) => {
      await tx.verificationReport.updateMany({
        where: { id: { in: reportIds } },
        data: { status: 'published', isCurrent: true, publishedAt },
      });
      await tx.bot.updateMany({
        where: { id: { in: botIds } },
        data: { status: 'active' },
      });
      const actor = await tx.user.findFirst({ select: { id: true }, orderBy: { createdAt: 'asc' } });
      if (actor) {
        await tx.adminAuditLog.create({
          data: {
            actorId: actor.id,
            action: 'collection.publish',
            entityType: 'import_manifest',
            entityId: manifest.runId,
            after: { publishedBots: botIds.length, publishedAt: publishedAt.toISOString() },
          },
        });
      }
    }, { timeout: 180_000, maxWait: 20_000 });
    console.log('published: reports -> published/isCurrent, bots -> active');

    // ---------- snapshot regeneration (revision latest+1, nothing deleted) ----------
    const date = utcDate(new Date());
    const summary = await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RANKING_SNAPSHOT_LOCK})`;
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

      const previousRevision = await tx.snapshotRevision.findFirst({
        where: { snapshotDate: addUtcDays(date, -loaded.params.rankDeltaDays) },
        orderBy: { revision: 'desc' },
        select: { revision: true },
      });
      const previousRows: RankingPreviousRow[] = previousRevision
        ? (
            await tx.rankingsSnapshot.findMany({
              where: { snapshotDate: addUtcDays(date, -loaded.params.rankDeltaDays), revision: previousRevision.revision },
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
        data: {
          snapshotDate: date,
          revision,
          triggerType: 'daily',
          triggerBotId: null,
          triggeredBy: 'script:publish-bots',
        },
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
      await tx.systemConfig.upsert({
        where: { key: CACHE_PENDING_CONFIG_KEY },
        create: { key: CACHE_PENDING_CONFIG_KEY, value: `intraday:${date.toISOString().slice(0, 10)}:${revision}:bulk-import`, updatedBy: 'system:snapshot' },
        update: { value: `intraday:${date.toISOString().slice(0, 10)}:${revision}:bulk-import`, updatedBy: 'system:snapshot' },
      });
      return {
        revision,
        boards: Object.fromEntries(
          Object.entries(result.boards).map(([key, value]) => [key, value.length]),
        ) as Record<RankingBoardType, number>,
        rows: rows.length,
        snapshotDate: date.toISOString().slice(0, 10),
      };
    }, { timeout: 300_000, maxWait: 20_000 });
    console.log(JSON.stringify({ snapshot: summary }, null, 2));

    // ---------- cache revalidation (§九.17, mirrors src/lib/ranking/cache.ts) ----------
    try {
      const nextCache = (await import('next/cache')) as { revalidateTag: (tag: string, opts?: { expire?: number }) => void };
      nextCache.revalidateTag(RANKINGS_CACHE_TAG, { expire: 0 });
      await client.systemConfig.updateMany({
        where: { key: CACHE_PENDING_CONFIG_KEY },
        data: { value: false, updatedBy: 'system:cache-revalidation' },
      });
      console.log('rankings cache revalidated in-process; pending flag cleared');
    } catch (error) {
      console.warn(
        `revalidateTag unavailable outside the Next.js server runtime (${error instanceof Error ? error.message : String(error)}); cache-invalidation-pending flag left set and will be flushed by the next in-server snapshot operation; pages also expire via their revalidate window`,
      );
    }
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
