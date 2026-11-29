import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import { normalizeBotUrl } from '@/lib/normalize';
import { recordAdminAudit } from '@/lib/rbac';
import { fetchXCitations } from './index';
import { normalizeCitationRequest } from './request';
import type { CitationRecord, CitationSource } from './types';
import { botCitationFragment, isSupportedBotUrl } from './urls';

export interface IngestOptions {
  collectedVia: 'api' | 'one_off_scrape';
  collectedById?: string;
  now?: Date;
}

export interface IngestResult {
  received: number;
  inserted: number;
  bots: number;
}

export class CitationValidationError extends Error {
  constructor() {
    super('Invalid citation record');
    this.name = 'CitationValidationError';
  }
}

export class XScrapeGateError extends Error {
  constructor() {
    super('X one-off import is not approved or already consumed');
    this.name = 'XScrapeGateError';
  }
}

interface ValidatedCitation extends CitationRecord {
  officialUrl: string;
  canonicalKey: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validSourceUrl(source: CitationSource, value: string): boolean {
  try {
    const url = new URL(value);
    const hosts = source === 'github' ? ['github.com'] : ['x.com', 'twitter.com'];
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      hosts.includes(url.hostname)
    );
  } catch {
    return false;
  }
}

function validateCitation(record: CitationRecord, now: Date): ValidatedCitation {
  if (
    (record.sourceType !== 'github' && record.sourceType !== 'x') ||
    typeof record.sourceUrl !== 'string' ||
    !validSourceUrl(record.sourceType, record.sourceUrl) ||
    typeof record.citerHandle !== 'string' ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(record.citerHandle) ||
    !(record.citedAt instanceof Date) ||
    !Number.isFinite(record.citedAt.getTime()) ||
    record.citedAt.getTime() > now.getTime() + 5 * 60 * 1000 ||
    typeof record.botUrl !== 'string' ||
    !isSupportedBotUrl(record.botUrl) ||
    !isRecord(record.rawMeta)
  ) {
    throw new CitationValidationError();
  }

  const { officialUrl, canonicalKey } = normalizeBotUrl(record.botUrl);
  return { ...record, officialUrl, canonicalKey };
}

async function teamXHandles(client: Prisma.TransactionClient): Promise<Set<string>> {
  const config = await client.systemConfig.findUnique({
    where: { key: 'team_x_handles' },
    select: { value: true },
  });
  if (!config || !Array.isArray(config.value)) return new Set();
  return new Set(
    config.value.flatMap((value) =>
      typeof value === 'string' && /^@?[A-Za-z0-9_]{1,15}$/.test(value)
        ? [value.replace(/^@/, '').toLowerCase()]
        : [],
    ),
  );
}

function storedCitationSourceUrl(record: ValidatedCitation): string {
  const url = new URL(record.sourceUrl);
  url.hash = `bot-${botCitationFragment(record.officialUrl)}`;
  return url.toString();
}

function isSelfCitation(
  record: CitationRecord,
  bot: { authorHandle: string | null; authorGithub: string | null },
): boolean {
  const author =
    record.sourceType === 'github'
      ? bot.authorGithub
      : bot.authorHandle?.replace(/^@/, '');
  return Boolean(author && author.toLowerCase() === record.citerHandle.toLowerCase());
}

async function writeCitationRecords(
  client: Prisma.TransactionClient,
  records: ValidatedCitation[],
  options: IngestOptions,
): Promise<IngestResult> {
  if (records.length === 0) return { received: 0, inserted: 0, bots: 0 };

  const teamHandles = await teamXHandles(client);
  const citationData: Prisma.CitationSignalCreateManyInput[] = [];
  const botKeys = new Set<string>();

  for (const record of records) {
    const slug = `bot-${botCitationFragment(record.officialUrl)}`;
    const bot = await client.bot.upsert({
      where: { canonicalKey: record.canonicalKey },
      update: {},
      create: {
        officialUrl: record.officialUrl,
        canonicalKey: record.canonicalKey,
        slug,
        name: `Pending ${record.sourceType} bot`,
        summaryEn: 'Awaiting review.',
        source: record.sourceType,
        status: 'pending',
      },
    });
    botKeys.add(record.canonicalKey);
    citationData.push({
      botId: bot.id,
      sourceType: record.sourceType,
      sourceUrl: storedCitationSourceUrl(record),
      citerHandle: record.citerHandle,
      isSelfCitation: isSelfCitation(record, bot),
      isTeamCitation:
        record.sourceType === 'x' && teamHandles.has(record.citerHandle.toLowerCase()),
      citedAt: record.citedAt,
      collectedVia: options.collectedVia,
      collectedById: options.collectedById ?? null,
    });
  }

  const inserted = await client.citationSignal.createMany({
    data: citationData,
    skipDuplicates: true,
  });
  return { received: records.length, inserted: inserted.count, bots: botKeys.size };
}

export async function ingestCitations(
  records: CitationRecord[],
  options: IngestOptions,
): Promise<IngestResult> {
  const validated = records.map((record) => validateCitation(record, options.now ?? new Date()));
  return prisma.$transaction((client) => writeCitationRecords(client, validated, options));
}

export interface OneOffXImportOptions {
  actorId: string;
  query: string;
  sinceTime: Date;
  cutoff: Date;
  now?: Date;
  fetchCitations?: (
    query: string,
    sinceTime: Date,
    options: { untilTime: Date },
  ) => Promise<CitationRecord[]>;
}

async function consumeOneOffSwitch(actorId: string, now: Date): Promise<void> {
  await prisma.$transaction(async (client) => {
    const configs = await client.systemConfig.findMany({
      where: { key: { in: ['x_scrape_enabled', 'x_scrape_legal_approved'] } },
      select: { key: true, value: true },
    });
    const enabled = configs.find((config) => config.key === 'x_scrape_enabled')?.value === true;
    const approved =
      configs.find((config) => config.key === 'x_scrape_legal_approved')?.value === true;
    if (!enabled || !approved) throw new XScrapeGateError();

    const claimed = await client.systemConfig.updateMany({
      where: { key: 'x_scrape_enabled', value: { equals: true } },
      data: { value: false, updatedBy: actorId },
    });
    if (claimed.count !== 1) throw new XScrapeGateError();

    await recordAdminAudit(client, {
      actorId,
      action: 'config.update',
      entityType: 'system_config',
      entityId: 'x_scrape_enabled',
      before: { enabled: true },
      after: { enabled: false, updatedAt: now.toISOString() },
    });
  });
}

export async function runOneOffXImport(
  options: OneOffXImportOptions,
): Promise<IngestResult & { cutoffDate: string }> {
  const now = options.now ?? new Date();
  if (
    !Number.isFinite(options.cutoff.getTime()) ||
    options.cutoff > now ||
    options.cutoff < options.sinceTime
  ) {
    throw new Error('X import cutoff must be valid, not future, and not precede sinceTime');
  }
  normalizeCitationRequest(
    {
      query: options.query,
      sinceTime: options.sinceTime,
      untilTime: options.cutoff,
      maxResults: 100,
    },
    100,
    100,
  );

  await consumeOneOffSwitch(options.actorId, now);
  const fetchCitations =
    options.fetchCitations ??
    ((query, sinceTime, request) => fetchXCitations(query, sinceTime, request));
  const records = await fetchCitations(options.query, options.sinceTime, {
    untilTime: options.cutoff,
  });
  const cutoffDate = options.cutoff.toISOString().slice(0, 10);
  const validated = records.map((record) => validateCitation(record, now));

  return prisma.$transaction(async (client) => {
    const result = await writeCitationRecords(client, validated, {
      collectedVia: 'one_off_scrape',
      now,
    });
    await client.systemConfig.upsert({
      where: { key: 'x_data_cutoff_date' },
      update: { value: cutoffDate, updatedBy: options.actorId },
      create: { key: 'x_data_cutoff_date', value: cutoffDate, updatedBy: options.actorId },
    });
    await recordAdminAudit(client, {
      actorId: options.actorId,
      action: 'citation.create',
      entityType: 'citation',
      entityId: 'x-one-off',
      before: null,
      after: {
        count: result.inserted,
        result: 'success',
        source: 'x',
        updatedAt: now.toISOString(),
      },
    });
    return { ...result, cutoffDate };
  });
}
