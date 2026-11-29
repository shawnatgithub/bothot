/**
 * Phase D — idempotent, batched, transactional import of pre-audited
 * candidates. Bots start as `pending` with draft reports; publishing is a
 * separate, checked step (scripts/collection/publish-bots.ts).
 *
 * Every inserted row carries a deterministic id derived from canonicalKey,
 * so re-runs skip existing rows and the manifest always reconciles with the
 * database. Never deletes anything; demo bots are untouched.
 *
 * Usage: pnpm exec tsx scripts/collection/import-bots.ts <collection.json> <audit.json> <outDir>
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

import { PrismaClient, type Prisma } from '../../src/generated/prisma/client';
import type { CatalogCandidate } from '../../src/lib/adapters/catalog';
import { buildImportRecords, type ImportRecord } from '../../src/lib/adapters/import-plan';
import type { AuditRecord } from './audit-candidates';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

const BATCH_SIZE = 500;
const MANIFEST_PATH_SEGMENT = 'bot-import-manifest-2026-11-28.json';

interface ImportManifest {
  runId: string;
  generatedAt: string;
  sourceFileSha256: string;
  slugRenames: Array<{ catalogSlug: string; slug: string; reason: string }>;
  batches: Array<{ batchIndex: number; botCount: number; insertedAt: string }>;
  skippedExisting: Array<{ canonicalKey: string; existingSlug: string }>;
  /** Reconciled from the database after import — source of truth for rollback. */
  records: Array<{
    botId: string;
    versionId: string;
    reportId: string;
    canonicalKey: string;
    officialUrl: string;
    slug: string;
    contentHash: string;
    batch: number;
  }>;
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
    throw new Error('Usage: pnpm exec tsx scripts/collection/import-bots.ts <collection.json> <audit.json> <outDir>');
  }
  mkdirSync(resolve(outDirArg), { recursive: true });

  const collection: unknown = JSON.parse(readFileSync(resolve(collectionPathArg), 'utf8'));
  if (!isRecord(collection) || !Array.isArray(collection.candidates)) {
    throw new Error('collection file must contain a candidates array');
  }
  const candidates = collection.candidates as unknown as CatalogCandidate[];
  const sourceFileSha256 = String((collection.source as Record<string, unknown>).fileSha256 ?? '');

  const auditFile: unknown = JSON.parse(readFileSync(resolve(auditPathArg), 'utf8'));
  if (!isRecord(auditFile) || !Array.isArray(auditFile.results)) {
    throw new Error('audit file must contain a results array');
  }
  const auditRecords = auditFile.results as unknown as AuditRecord[];

  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const validated = validateLocalDatabaseUrl(connectionString);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validated }) });

  const runId = `import-2026-11-28-${new Date().toISOString().slice(0, 19)}`;

  try {
    // Idempotency: skip anything already in the database (by canonicalKey).
    const existingBots = await client.bot.findMany({
      select: { slug: true, canonicalKey: true, officialUrl: true, id: true },
    });
    const existingKeys = new Set(existingBots.map((bot) => bot.canonicalKey));
    const existingUrls = new Set(existingBots.map((bot) => bot.officialUrl));
    const existingSlugs = new Set(existingBots.map((bot) => bot.slug));
    const skippedExisting = candidates
      .filter((candidate) => existingKeys.has(candidate.canonicalKey) || existingUrls.has(candidate.officialUrl))
      .map((candidate) => ({
        canonicalKey: candidate.canonicalKey,
        existingSlug: existingBots.find((bot) => bot.canonicalKey === candidate.canonicalKey)?.slug ?? '?',
      }));

    const toInsert = candidates.filter(
      (candidate) => !existingKeys.has(candidate.canonicalKey) && !existingUrls.has(candidate.officialUrl),
    );

    const { records, slugRenames } = buildImportRecords(toInsert, auditRecords, {
      runId,
      importedAt: new Date().toISOString(),
    });

    const categories = await client.category.findMany({ select: { id: true, key: true } });
    const categoryIdByKey = new Map(categories.map((category) => [category.key, category.id]));
    const connectors = await client.connector.findMany({ select: { id: true, key: true } });
    const connectorIdByKey = new Map(connectors.map((connector) => [connector.key, connector.id]));

    // Guard: slugs must be globally unique (demo slugs included).
    for (const record of records) {
      if (existingSlugs.has(record.slug)) {
        throw new Error(`slug ${record.slug} already exists in the database`);
      }
    }

    console.log(`importing ${records.length} bots in batches of ${BATCH_SIZE} (skipping ${skippedExisting.length} existing)`);
    const batches: ImportManifest['batches'] = [];

    for (let offset = 0; offset < records.length; offset += BATCH_SIZE) {
      const batchIndex = Math.floor(offset / BATCH_SIZE) + 1;
      const batch = records.slice(offset, offset + BATCH_SIZE);
      const insertedAt = new Date().toISOString();

      await client.$transaction(
        async (tx) => {
          const bots: Prisma.BotCreateManyInput[] = batch.map((record) => ({
            id: record.botId,
            slug: record.slug,
            name: record.name,
            officialUrl: record.officialUrl,
            canonicalKey: record.canonicalKey,
            summaryEn: record.summaryEn,
            summaryZh: record.summaryZh,
            summaryZhProofread: false,
            authorHandle: record.authorHandle,
            authorGithub: record.authorGithub,
            hasRoutine: record.hasRoutine,
            source: 'github',
            status: 'pending',
            currentVersionId: record.versionId,
            collectedAt: new Date(insertedAt),
          }));
          const versions: Prisma.BotVersionCreateManyInput[] = batch.map((record) => ({
            id: record.versionId,
            botId: record.botId,
            contentHash: record.contentHash,
            fetchedAt: new Date(insertedAt),
            rawStorageKey: null,
          }));
          const reports: Prisma.VerificationReportCreateManyInput[] = batch.map((record) => ({
            id: record.reportId,
            botId: record.botId,
            botVersionId: record.versionId,
            safetyLevel: record.safetyLevel,
            subTags: [],
            ruleHits: record.ruleHits,
            auditMode: 'auto',
            zhProofread: false,
            status: 'draft',
            isCurrent: false,
            scannedAt: new Date(record.scannedAt),
            publishedAt: null,
          }));
          const botCategories: Prisma.BotCategoryCreateManyInput[] = batch
            .map((record) => ({
              botId: record.botId,
              categoryId: categoryIdByKey.get(record.categoryKey) ?? null,
            }))
            .filter((row): row is { botId: string; categoryId: string } => row.categoryId !== null);
          const botConnectors: Prisma.BotConnectorCreateManyInput[] = [];
          // Only explicitly present connectors are written, mapped onto the
          // seeded Connector keys; unmapped free-text connectors stay unwritten.
          for (const record of batch) {
            for (const key of record.connectorKeys) {
              const connectorId = connectorIdByKey.get(key);
              if (connectorId) botConnectors.push({ botId: record.botId, connectorId, scope: 'read' });
            }
          }
          const citations: Prisma.CitationSignalCreateManyInput[] = batch
            .filter((record) => record.citation !== null)
            .map((record) => ({
              botId: record.botId,
              sourceType: record.citation!.sourceType,
              sourceUrl: record.citation!.sourceUrl,
              citerHandle: record.citation!.citerHandle,
              isSelfCitation: record.citation!.isSelfCitation,
              isTeamCitation: false,
              citedAt: new Date(record.citation!.citedAt),
              detectedAt: new Date(record.citation!.detectedAt),
              collectedVia: 'api',
            }));

          await tx.bot.createMany({ data: bots });
          await tx.botVersion.createMany({ data: versions });
          await tx.verificationReport.createMany({ data: reports });
          if (botCategories.length > 0) await tx.botCategory.createMany({ data: botCategories });
          if (botConnectors.length > 0) await tx.botConnector.createMany({ data: botConnectors });
          if (citations.length > 0) await tx.citationSignal.createMany({ data: citations });
        },
        { timeout: 180_000, maxWait: 20_000 },
      );

      batches.push({ batchIndex, botCount: batch.length, insertedAt });
      console.log(`batch ${batchIndex}: inserted ${batch.length} bots (citations: ${batch.filter((r) => r.citation).length})`);
    }

    // Reconcile the manifest against the database (handles resumed runs).
    const allIds = records.map((record) => record.botId);
    const importedBots = new Map<string, { id: string; slug: string }>();
    for (let offset = 0; offset < allIds.length; offset += 500) {
      const chunk = allIds.slice(offset, offset + 500);
      const rows = await client.bot.findMany({
        where: { id: { in: chunk } },
        select: { id: true, slug: true, canonicalKey: true },
      });
      for (const row of rows) importedBots.set(row.id, { id: row.id, slug: row.slug });
    }
    const recordById = new Map(records.map((record) => [record.botId, record]));
    const manifestRecords: ImportManifest['records'] = [];
    for (const [botId, row] of importedBots) {
      const record = recordById.get(botId);
      if (!record) continue;
      manifestRecords.push({
        botId,
        versionId: record.versionId,
        reportId: record.reportId,
        canonicalKey: record.canonicalKey,
        officialUrl: record.officialUrl,
        slug: row.slug,
        contentHash: record.contentHash,
        batch: Math.floor(records.findIndex((item) => item.botId === botId) / BATCH_SIZE) + 1,
      });
    }

    const manifest: ImportManifest = {
      runId,
      generatedAt: new Date().toISOString(),
      sourceFileSha256,
      slugRenames,
      batches,
      skippedExisting,
      records: manifestRecords,
    };
    const manifestPath = resolve(outDirArg, MANIFEST_PATH_SEGMENT);
    atomicWrite(manifestPath, JSON.stringify(manifest, null, 2));

    // One audit-log row documents the scripted bulk import (actor = sole ops user).
    const actor = await client.user.findFirst({ select: { id: true, role: true }, orderBy: { createdAt: 'asc' } });
    if (actor) {
      await client.adminAuditLog.create({
        data: {
          actorId: actor.id,
          action: 'collection.bulk_import',
          entityType: 'import_manifest',
          entityId: runId,
          after: {
            insertedBots: manifestRecords.length,
            batches: batches.length,
            sourceRepository: 'https://github.com/majiayu000/awesome-grok-bot',
            manifestPath,
          },
        },
      });
    }

    console.log(JSON.stringify({
      manifestPath,
      insertedBots: manifestRecords.length,
      skippedExisting: skippedExisting.length,
      slugRenames,
      auditLogActorRole: actor?.role ?? null,
    }, null, 2));
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
