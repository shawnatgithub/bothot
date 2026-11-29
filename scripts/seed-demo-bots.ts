import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client';
import { normalizeBotUrl } from '../src/lib/normalize';

const DEMO_SLUG_PREFIX = 'demo-';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const BOTHOT_CATEGORY_KEYS = new Set(['dev', 'creator', 'research', 'office']);

type BotSource = 'official_marketplace' | 'github' | 'x' | 'submission';

export interface DemoBotEntry {
  idHash: string;
  slug: string;
  name: string;
  officialUrl: string;
  authorHandle: string | null;
  authorDisplayName: string;
  authorUrl: string | null;
  authorGithub: string | null;
  category: string;
  catalogCategory: string;
  summaryEn: string;
  summaryZh: string;
  summaryZhProofread: boolean;
  source: BotSource;
  catalogSource: string | null;
  catalogSlug: string;
  catalogShelf: string;
  catalogUpdated: string;
  license: string;
}

export interface DemoDataset {
  generatedAt: string;
  catalogGenerated: string;
  sourceRepository: string;
  sourceFile: string;
  license: string;
  purpose: string;
  selection: {
    count: number;
    perCatalogCategory: number;
    excludedShelves: string[];
    maxPerAuthor: number;
    summaryEnMaxBeforeDemoPrefix: number;
  };
  entries: DemoBotEntry[];
}

export interface DemoBotRecord {
  botId: string;
  versionId: string;
  reportId: string;
  slug: string;
  name: string;
  officialUrl: string;
  canonicalKey: string;
  summaryEn: string;
  summaryZh: string;
  summaryZhProofread: boolean;
  authorHandle: string | null;
  authorGithub: string | null;
  source: BotSource;
  categoryKey: string;
  contentHash: string;
  rawStorageKey: null;
  safetyLevel: 'gray';
  citations: [];
  connectors: [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadDemoDataset(filePath = resolve('prisma/demo-bots.json')): DemoDataset {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!isRecord(parsed) || !Array.isArray(parsed.entries)) {
    throw new Error('Demo dataset must contain an entries array');
  }
  const dataset = parsed as unknown as DemoDataset;
  validateDemoDataset(dataset);
  return dataset;
}

export function validateDemoDataset(dataset: DemoDataset): void {
  if (!Array.isArray(dataset.entries) || dataset.entries.length !== 120) {
    throw new Error('Demo dataset must contain exactly 120 entries');
  }

  const urls = new Set<string>();
  const slugs = new Set<string>();
  for (const entry of dataset.entries) {
    if (!entry || typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      throw new Error('Demo entry name is required');
    }
    if (typeof entry.officialUrl !== 'string' || !/^https:\/\/x\.ai\/bot\/[A-Za-z0-9_-]+$/.test(entry.officialUrl)) {
      throw new Error('Demo entry officialUrl must be an x.ai Bot share URL');
    }
    if (urls.has(entry.officialUrl)) throw new Error('Demo entry officialUrl values must be unique');
    urls.add(entry.officialUrl);
    if (typeof entry.slug !== 'string' || !isDemoSlug(entry.slug)) {
      throw new Error('Demo entry slug must use the demo namespace');
    }
    if (slugs.has(entry.slug)) throw new Error('Demo entry slug values must be unique');
    slugs.add(entry.slug);
    if (typeof entry.summaryEn !== 'string' || entry.summaryEn.length > 140) {
      throw new Error('Demo entry summaryEn must not exceed 140 characters');
    }
    if (typeof entry.summaryZh !== 'string' || entry.summaryZh.trim().length === 0) {
      throw new Error('Demo entry summaryZh is required');
    }
    if (!BOTHOT_CATEGORY_KEYS.has(entry.category)) {
      throw new Error(`Unsupported BotHot category: ${entry.category}`);
    }
    if (!['official_marketplace', 'github', 'x', 'submission'].includes(entry.source)) {
      throw new Error(`Unsupported Bot source: ${entry.source}`);
    }
  }
}

export function buildDemoBotRecords(dataset: DemoDataset): DemoBotRecord[] {
  validateDemoDataset(dataset);
  return dataset.entries.map((entry) => {
    const normalized = normalizeBotUrl(entry.officialUrl);
    return {
      botId: `demo-bot-${entry.idHash}`,
      versionId: `demo-version-${entry.idHash}`,
      reportId: `demo-report-${entry.idHash}`,
      slug: entry.slug,
      name: entry.name,
      officialUrl: normalized.officialUrl,
      canonicalKey: normalized.canonicalKey,
      summaryEn: entry.summaryEn,
      summaryZh: entry.summaryZh,
      summaryZhProofread: false,
      authorHandle: entry.authorHandle,
      authorGithub: entry.authorGithub,
      source: entry.source,
      categoryKey: entry.category,
      contentHash: createHash('sha256').update(normalized.canonicalKey).digest('hex'),
      rawStorageKey: null,
      safetyLevel: 'gray',
      citations: [],
      connectors: [],
    };
  });
}

export function isDemoSlug(slug: string): boolean {
  return slug.startsWith(DEMO_SLUG_PREFIX) && slug.length > DEMO_SLUG_PREFIX.length;
}

export function validateLocalDatabaseUrl(connectionString: string): string {
  const normalized = connectionString.trim();
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use PostgreSQL');
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error('Demo seeding refuses non-loopback database hosts');
  }
  const databaseName = decodeURIComponent(parsed.pathname.slice(1));
  if (!databaseName.startsWith('bothot')) {
    throw new Error('Demo seeding refuses non-BotHot database names');
  }
  return normalized;
}

async function createClient(): Promise<PrismaClient> {
  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: validateLocalDatabaseUrl(connectionString) }) });
}

async function removeDemoData(client: PrismaClient): Promise<void> {
  const nonDemoCount = await client.bot.count({ where: { slug: { not: { startsWith: DEMO_SLUG_PREFIX } } } });
  if (nonDemoCount > 0) {
    throw new Error('Refusing to remove snapshots or seed demo data while non-demo bots exist');
  }
  await client.rankingsSnapshot.deleteMany({});
  await client.snapshotRevision.deleteMany({});
  await client.bot.deleteMany({ where: { slug: { startsWith: DEMO_SLUG_PREFIX } } });
}

async function seed(client: PrismaClient): Promise<void> {
  const records = buildDemoBotRecords(loadDemoDataset());
  const now = new Date();

  await client.$transaction(async (tx) => {
    await removeDemoData(tx);
    const categories = await tx.category.findMany({
      where: { key: { in: [...BOTHOT_CATEGORY_KEYS] } },
      select: { id: true, key: true },
    });
    if (categories.length !== BOTHOT_CATEGORY_KEYS.size) {
      throw new Error('Run pnpm db:seed before seeding demo bots');
    }
    const categoryIdByKey = new Map(categories.map((category) => [category.key, category.id]));

    const bots: Prisma.BotCreateManyInput[] = records.map((record) => ({
      id: record.botId,
      slug: record.slug,
      name: record.name,
      officialUrl: record.officialUrl,
      canonicalKey: record.canonicalKey,
      summaryEn: record.summaryEn,
      summaryZh: record.summaryZh,
      summaryZhProofread: record.summaryZhProofread,
      authorHandle: record.authorHandle,
      authorGithub: record.authorGithub,
      hasRoutine: false,
      source: record.source,
      status: 'active',
      currentVersionId: record.versionId,
      collectedAt: now,
    }));
    const versions: Prisma.BotVersionCreateManyInput[] = records.map((record) => ({
      id: record.versionId,
      botId: record.botId,
      contentHash: record.contentHash,
      fetchedAt: now,
      rawStorageKey: null,
    }));
    const reports: Prisma.VerificationReportCreateManyInput[] = records.map((record) => ({
      id: record.reportId,
      botId: record.botId,
      botVersionId: record.versionId,
      safetyLevel: record.safetyLevel,
      subTags: [],
      ruleHits: [],
      auditMode: 'auto',
      zhProofread: false,
      status: 'published',
      isCurrent: true,
      scannedAt: now,
      publishedAt: now,
    }));
    const botCategories: Prisma.BotCategoryCreateManyInput[] = records.map((record) => ({
      botId: record.botId,
      categoryId: categoryIdByKey.get(record.categoryKey)!,
    }));

    await tx.bot.createMany({ data: bots });
    await tx.botVersion.createMany({ data: versions });
    await tx.verificationReport.createMany({ data: reports });
    await tx.botCategory.createMany({ data: botCategories });
  });

  console.log(JSON.stringify({
    seeded: records.length,
    safetyLevel: 'gray',
    citations: 0,
    connectors: 0,
    rawPromptStorage: false,
    snapshot: 'pending',
  }, null, 2));
}

async function clean(client: PrismaClient): Promise<void> {
  const before = await client.bot.count({ where: { slug: { startsWith: DEMO_SLUG_PREFIX } } });
  await client.$transaction((tx) => removeDemoData(tx));
  console.log(JSON.stringify({ removedDemoBots: before, snapshotsRemoved: true }, null, 2));
}

async function status(client: PrismaClient): Promise<void> {
  const [totalBots, demoBots, reports, citations, revisions, rows] = await Promise.all([
    client.bot.count(),
    client.bot.count({ where: { slug: { startsWith: DEMO_SLUG_PREFIX } } }),
    client.verificationReport.count({ where: { bot: { slug: { startsWith: DEMO_SLUG_PREFIX } } } }),
    client.citationSignal.count({ where: { bot: { slug: { startsWith: DEMO_SLUG_PREFIX } } } }),
    client.snapshotRevision.count(),
    client.rankingsSnapshot.count(),
  ]);
  console.log(JSON.stringify({ totalBots, demoBots, demoReports: reports, demoCitations: citations, snapshotRevisions: revisions, rankingRows: rows }, null, 2));
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'seed';
  if (!['seed', 'clean', 'status'].includes(command)) {
    throw new Error('Usage: pnpm exec tsx scripts/seed-demo-bots.ts <seed|clean|status>');
  }
  const client = await createClient();
  try {
    if (command === 'seed') await seed(client);
    if (command === 'clean') await clean(client);
    if (command === 'status') await status(client);
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
