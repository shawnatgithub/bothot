/**
 * Phase C — read-only dry-run import analysis. Connects ONLY to a loopback
 * bothot* database (validated via validateLocalDatabaseUrl) and performs
 * zero writes. The connection string is never printed.
 *
 * Usage: pnpm exec tsx scripts/collection/dry-run-import.ts <collection.json> <audit.json> <outDir>
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

import { PrismaClient } from '../../src/generated/prisma/client';
import type { CatalogCandidate } from '../../src/lib/adapters/catalog';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

const DEMO_SLUG_PREFIX = 'demo-';

interface AuditRecord {
  canonicalKey: string;
  risk: string;
  safetyLevel: string;
  ruleHits: Array<{ rule_id: string }>;
}

interface DryRunReport {
  generatedAt: string;
  database: { hostClass: 'loopback'; databaseNamePrefix: 'bothot'; connectionStringPrinted: false };
  candidates: { total: number; dedupedByCanonicalKey: number; dedupedByOfficialUrl: number };
  existingDatabase: {
    totalBots: number;
    demoBots: number;
    nonDemoBots: number;
    verificationReports: number;
    citationSignals: number;
    snapshotRevisions: number;
    rankingRows: number;
    snapshotRevisionsToday: number;
    maxRevisionToday: number;
    connectorKeys: string[];
    categoryKeys: string[];
    rankingParamVersions: string[];
    users: number;
  };
  collisions: {
    byCanonicalKey: number;
    byOfficialUrl: number;
    detail: Array<{ catalogSlug: string; canonicalKey: string; existingSlug: string }>;
  };
  plan: {
    toInsert: number;
    skippedExisting: number;
    expectedFailures: number;
    safetyDistToInsert: Record<string, number>;
    ruleIdHitsToInsert: Record<string, number>;
    withConnectorKeys: number;
    withRoutine: number;
    withEntryCitation: number;
    citationSourceUrlsToInsert: number;
    citationSourceUrlConflicts: number;
    slugConflictsWithDemo: number;
  };
  recommendation: {
    mode: 'append';
    reasons: string[];
    replaceWouldDelete: null;
    rollbackPlan: string;
  };
  snapshotPlan: {
    note: string;
    todayRevisions: number;
    approach: string;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function atomicWrite(path: string, data: string): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, data, 'utf8');
  renameSync(temp, path);
}

async function main(): Promise<void> {
  const [collectionPathArg, auditPathArg, outDirArg] = process.argv.slice(2);
  if (!collectionPathArg || !auditPathArg || !outDirArg) {
    throw new Error('Usage: pnpm exec tsx scripts/collection/dry-run-import.ts <collection.json> <audit.json> <outDir>');
  }
  mkdirSync(resolve(outDirArg), { recursive: true });

  const collection: unknown = JSON.parse(readFileSync(resolve(collectionPathArg), 'utf8'));
  if (!isRecord(collection) || !Array.isArray(collection.candidates)) {
    throw new Error('collection file must contain a candidates array');
  }
  const candidates = collection.candidates as unknown as CatalogCandidate[];
  const audit: unknown = JSON.parse(readFileSync(resolve(auditPathArg), 'utf8'));
  if (!isRecord(audit) || !Array.isArray(audit.results)) {
    throw new Error('audit file must contain a results array');
  }
  const auditByCanonicalKey = new Map<string, AuditRecord>();
  for (const record of audit.results as unknown as AuditRecord[]) {
    auditByCanonicalKey.set(record.canonicalKey, record);
  }

  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  // Reuse the existing loopback + bothot* validator; the value is never printed.
  const validated = validateLocalDatabaseUrl(connectionString);
  const databaseName = decodeURIComponent(new URL(validated).pathname.slice(1));

  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validated }) });

  const todayUtc = new Date().toISOString().slice(0, 10);
  try {
    const [
      totalBots,
      demoBots,
      nonDemoBots,
      reports,
      citations,
      revisions,
      rankingRows,
      connectorRows,
      categoryRows,
      paramRows,
      users,
      todayRevisionRows,
    ] = await Promise.all([
      client.bot.count(),
      client.bot.count({ where: { slug: { startsWith: DEMO_SLUG_PREFIX } } }),
      client.bot.count({ where: { slug: { not: { startsWith: DEMO_SLUG_PREFIX } } } }),
      client.verificationReport.count(),
      client.citationSignal.count(),
      client.snapshotRevision.count(),
      client.rankingsSnapshot.count(),
      client.connector.findMany({ select: { key: true }, orderBy: { key: 'asc' } }),
      client.category.findMany({ select: { key: true }, orderBy: { key: 'asc' } }),
      client.rankingParam.findMany({ select: { version: true }, orderBy: { version: 'asc' } }),
      client.user.count(),
      client.snapshotRevision.findMany({
        where: { snapshotDate: new Date(todayUtc) },
        select: { revision: true },
        orderBy: { revision: 'desc' },
      }),
    ]);

    const existingBots = await client.bot.findMany({
      select: { slug: true, canonicalKey: true, officialUrl: true },
    });
    const existingByKey = new Map(existingBots.map((bot) => [bot.canonicalKey, bot]));
    const existingByUrl = new Map(existingBots.map((bot) => [bot.officialUrl, bot]));
    const existingCitationUrls = new Set(
      (await client.citationSignal.findMany({ select: { sourceUrl: true } })).map((row) => row.sourceUrl),
    );

    const byCanonicalKey = candidates.filter((candidate) => existingByKey.has(candidate.canonicalKey));
    const byOfficialUrl = candidates.filter((candidate) => existingByUrl.has(candidate.officialUrl));
    const collisionKeys = new Set([...byCanonicalKey, ...byOfficialUrl].map((candidate) => candidate.canonicalKey));
    const collisionDetail = [...collisionKeys]
      .map((key) => {
        const candidate = candidates.find((item) => item.canonicalKey === key)!;
        const existing = existingByKey.get(key) ?? existingByUrl.get(candidate.officialUrl);
        return { catalogSlug: candidate.catalogSlug, canonicalKey: key, existingSlug: existing?.slug ?? '?' };
      })
      .sort((a, b) => a.catalogSlug.localeCompare(b.catalogSlug));

    const collisionSlugs = new Set(collisionDetail.map((item) => item.catalogSlug));
    const toInsert = candidates.filter((candidate) => !collisionSlugs.has(candidate.catalogSlug));

    const safetyDistToInsert: Record<string, number> = { red: 0, yellow: 0, gray: 0 };
    const ruleIdHitsToInsert: Record<string, number> = {};
    let withConnectorKeys = 0;
    let withRoutine = 0;
    let withEntryCitation = 0;
    const citationUrls = new Set<string>();
    let citationSourceUrlConflicts = 0;
    let slugConflictsWithDemo = 0;
    const candidateSlugs = new Set<string>();
    for (const candidate of toInsert) {
      const record = auditByCanonicalKey.get(candidate.canonicalKey);
      if (!record) throw new Error(`missing audit record for ${candidate.canonicalKey}`);
      safetyDistToInsert[record.safetyLevel] += 1;
      for (const hit of record.ruleHits) {
        ruleIdHitsToInsert[hit.rule_id] = (ruleIdHitsToInsert[hit.rule_id] ?? 0) + 1;
      }
      if (candidate.connectorKeys.length > 0) withConnectorKeys += 1;
      if (candidate.hasRoutine) withRoutine += 1;
      if (candidate.citation) {
        withEntryCitation += 1;
        if (existingCitationUrls.has(candidate.citation.sourceUrl) || citationUrls.has(candidate.citation.sourceUrl)) {
          citationSourceUrlConflicts += 1;
        } else {
          citationUrls.add(candidate.citation.sourceUrl);
        }
      }
      if (candidate.slug.startsWith(DEMO_SLUG_PREFIX)) slugConflictsWithDemo += 1;
      if (candidateSlugs.has(candidate.slug)) throw new Error(`duplicate candidate slug ${candidate.slug}`);
      candidateSlugs.add(candidate.slug);
    }

    const expectedFailures =
      citationSourceUrlConflicts +
      toInsert.filter((candidate) => candidate.slug.length === 0).length;

    const report: DryRunReport = {
      generatedAt: new Date().toISOString(),
      database: { hostClass: 'loopback', databaseNamePrefix: 'bothot', connectionStringPrinted: false },
      candidates: {
        total: candidates.length,
        dedupedByCanonicalKey: new Set(candidates.map((candidate) => candidate.canonicalKey)).size,
        dedupedByOfficialUrl: new Set(candidates.map((candidate) => candidate.officialUrl)).size,
      },
      existingDatabase: {
        totalBots,
        demoBots,
        nonDemoBots,
        verificationReports: reports,
        citationSignals: citations,
        snapshotRevisions: revisions,
        rankingRows,
        snapshotRevisionsToday: todayRevisionRows.length,
        maxRevisionToday: todayRevisionRows[0]?.revision ?? -1,
        connectorKeys: connectorRows.map((row) => row.key),
        categoryKeys: categoryRows.map((row) => row.key),
        rankingParamVersions: paramRows.map((row) => row.version),
        users,
      },
      collisions: {
        byCanonicalKey: byCanonicalKey.length,
        byOfficialUrl: byOfficialUrl.length,
        detail: collisionDetail,
      },
      plan: {
        toInsert: toInsert.length,
        skippedExisting: collisionSlugs.size,
        expectedFailures,
        safetyDistToInsert,
        ruleIdHitsToInsert,
        withConnectorKeys,
        withRoutine,
        withEntryCitation,
        citationSourceUrlsToInsert: citationUrls.size,
        citationSourceUrlConflicts,
        slugConflictsWithDemo,
      },
      recommendation: {
        mode: 'append',
        reasons: [
          `existing database holds ${demoBots} demo bots and ${nonDemoBots} non-demo bots; demo data stays untouched`,
          `${collisionSlugs.size} candidates already exist in the database (canonicalKey match) and will be skipped, not overwritten`,
          'no replace: deleting existing snapshots or demo bots requires separate human approval',
        ],
        replaceWouldDelete: null,
        rollbackPlan:
          'Import writes a manifest (.data/imports/bot-import-manifest-2026-11-28.json) with every inserted botId/versionId/reportId + contentHash + batch. Rollback = delete rows by manifest IDs inside one transaction (demo bots and existing snapshots untouched).',
      },
      snapshotPlan: {
        note: `Current UTC date ${todayUtc} has ${todayRevisionRows.length} snapshot revision(s).`,
        todayRevisions: todayRevisionRows.length,
        approach:
          todayRevisionRows.length === 0
            ? 'Call the existing generateDailySnapshot() after publish — no revision exists for today, so revision 0 will be created including the newly imported active bots.'
            : 'generateDailySnapshot() alone would no-op. The existing intraday recalculate path (recalculateSnapshotForBot) only supports single-bot triggers, so a bulk-import regeneration plan must be presented before touching today\'s snapshot.',
      },
    };

    const outPath = resolve(outDirArg, 'bot-import-dry-run-2026-11-28.json');
    atomicWrite(outPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
      outPath,
      databaseName,
      candidates: report.candidates,
      existing: { totalBots, demoBots, nonDemoBots, reports, citations, revisions, rankingRows },
      collisions: { canonical: byCanonicalKey.length, official: byOfficialUrl.length },
      plan: report.plan,
      snapshotPlan: report.snapshotPlan.note,
      users,
    }, null, 2));
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
