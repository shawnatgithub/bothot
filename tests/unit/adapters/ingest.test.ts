import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CitationRecord } from '../../../src/lib/adapters/types';
import {
  ingestCitations,
  runOneOffXImport,
  XScrapeGateError,
} from '../../../src/lib/adapters/ingest';

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  systemConfig: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  bot: { upsert: vi.fn() },
  citationSignal: { createMany: vi.fn() },
  adminAuditLog: { create: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

const now = new Date('2026-11-24T00:00:00.000Z');
const actorId = 'admin-1';

function citation(overrides: Partial<CitationRecord> = {}): CitationRecord {
  return {
    sourceType: 'github',
    sourceUrl: 'https://github.com/octo/example/blob/main/README.md#bot-0f5f5ac730fc',
    citerHandle: 'octo',
    citedAt: new Date('2026-11-23T12:00:00.000Z'),
    botUrl: 'http://x.ai/bot/alpha?utm_source=test',
    rawMeta: { privatePayload: 'must not be persisted' },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  database.$transaction.mockImplementation(async (operation) => operation(database));
  database.systemConfig.findUnique.mockResolvedValue(null);
  database.systemConfig.findMany.mockResolvedValue([
    { key: 'x_scrape_enabled', value: true },
    { key: 'x_scrape_legal_approved', value: true },
  ]);
  database.systemConfig.updateMany.mockResolvedValue({ count: 1 });
  database.systemConfig.upsert.mockResolvedValue({});
  database.bot.upsert.mockImplementation(async ({ create }) => ({
    id: `bot-${create.slug}`,
    ...create,
    authorHandle: null,
    authorGithub: null,
  }));
  database.citationSignal.createMany.mockResolvedValue({ count: 1 });
  database.adminAuditLog.create.mockResolvedValue({});
});

describe('ingestCitations', () => {
  it('creates a pending bot and stores only normalized public citation fields', async () => {
    const result = await ingestCitations([citation()], { collectedVia: 'api', now });

    expect(result).toEqual({ received: 1, inserted: 1, bots: 1 });
    expect(database.bot.upsert).toHaveBeenCalledWith({
      where: { canonicalKey: 'x.ai/bot/alpha' },
      update: {},
      create: {
        officialUrl: 'https://x.ai/bot/alpha',
        canonicalKey: 'x.ai/bot/alpha',
        slug: 'bot-0f5f5ac730fc',
        name: 'Pending github bot',
        summaryEn: 'Awaiting review.',
        source: 'github',
        status: 'pending',
      },
    });
    expect(database.citationSignal.createMany).toHaveBeenCalledWith({
      data: [
        {
          botId: 'bot-bot-0f5f5ac730fc',
          sourceType: 'github',
          sourceUrl: 'https://github.com/octo/example/blob/main/README.md#bot-0f5f5ac730fc',
          citerHandle: 'octo',
          isSelfCitation: false,
          isTeamCitation: false,
          citedAt: new Date('2026-11-23T12:00:00.000Z'),
          collectedVia: 'api',
          collectedById: null,
        },
      ],
      skipDuplicates: true,
    });
    const stored = JSON.stringify(database.citationSignal.createMany.mock.calls[0][0]);
    expect(stored).not.toContain('rawMeta');
    expect(stored).not.toContain('privatePayload');
    expect(stored).not.toContain('raw_storage_key');
  });

  it('keeps existing bot metadata and marks matching author citations as self citations', async () => {
    database.bot.upsert.mockResolvedValue({
      id: 'existing-bot',
      authorHandle: '@Alice',
      authorGithub: 'Alice',
      status: 'active',
    });

    await ingestCitations(
      [
        citation({ citerHandle: 'alice' }),
        citation({
          sourceType: 'x',
          sourceUrl: 'https://x.com/alice/status/1',
          citerHandle: 'ALICE',
        }),
      ],
      { collectedVia: 'api', now },
    );

    const data = database.citationSignal.createMany.mock.calls[0][0].data;
    expect(data.map((entry: { isSelfCitation: boolean }) => entry.isSelfCitation)).toEqual([
      true,
      true,
    ]);
    expect(database.bot.upsert.mock.calls[0][0].update).toEqual({});
  });

  it('marks configured team X handles without affecting GitHub citations', async () => {
    database.systemConfig.findUnique.mockResolvedValue({
      key: 'team_x_handles',
      value: ['@TeamBot', 'other'],
    });

    await ingestCitations(
      [
        citation({ sourceType: 'x', sourceUrl: 'https://x.com/teambot/status/1', citerHandle: 'TeamBot' }),
        citation({ citerHandle: 'TeamBot' }),
      ],
      { collectedVia: 'api', now },
    );

    const data = database.citationSignal.createMany.mock.calls[0][0].data;
    expect(data.map((entry: { isTeamCitation: boolean }) => entry.isTeamCitation)).toEqual([
      true,
      false,
    ]);
  });

  it('gives multiple bots cited by one X source distinct citation URLs', async () => {
    database.citationSignal.createMany.mockResolvedValue({ count: 2 });

    const result = await ingestCitations(
      [
        citation({
          sourceType: 'x',
          sourceUrl: 'https://x.com/alice/status/123',
          citerHandle: 'alice',
          botUrl: 'https://x.ai/bot/alpha',
        }),
        citation({
          sourceType: 'x',
          sourceUrl: 'https://x.com/alice/status/123',
          citerHandle: 'alice',
          botUrl: 'https://x.ai/bot/beta',
        }),
      ],
      { collectedVia: 'api', now },
    );

    expect(result).toEqual({ received: 2, inserted: 2, bots: 2 });
    const data = database.citationSignal.createMany.mock.calls[0][0].data;
    expect(data.map((entry: { sourceUrl: string }) => entry.sourceUrl)).toEqual([
      'https://x.com/alice/status/123#bot-0f5f5ac730fc',
      'https://x.com/alice/status/123#bot-7c328a427177',
    ]);
  });

  it('adds stable bot fragments to same-file GitHub citations from backup providers', async () => {
    database.citationSignal.createMany.mockResolvedValue({ count: 2 });

    await ingestCitations(
      [
        citation({
          sourceUrl: 'https://github.com/octo/example/blob/main/README.md',
          botUrl: 'https://x.ai/bot/alpha',
        }),
        citation({
          sourceUrl: 'https://github.com/octo/example/blob/main/README.md',
          botUrl: 'https://x.ai/bot/beta',
        }),
      ],
      { collectedVia: 'api', now },
    );

    const data = database.citationSignal.createMany.mock.calls[0][0].data;
    expect(data.map((entry: { sourceUrl: string }) => entry.sourceUrl)).toEqual([
      'https://github.com/octo/example/blob/main/README.md#bot-0f5f5ac730fc',
      'https://github.com/octo/example/blob/main/README.md#bot-7c328a427177',
    ]);
  });

  it('deduplicates repeated source URLs through the database unique constraint', async () => {
    database.citationSignal.createMany.mockResolvedValue({ count: 1 });

    const result = await ingestCitations([citation(), citation()], { collectedVia: 'api', now });

    expect(result).toEqual({ received: 2, inserted: 1, bots: 1 });
    expect(database.citationSignal.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
  });

  it.each([
    ['unsupported source', citation({ sourceType: 'blog' as never })],
    ['unsafe source URL', citation({ sourceUrl: 'https://evil.example/citation' })],
    ['invalid handle', citation({ citerHandle: 'bad handle' })],
    ['invalid date', citation({ citedAt: new Date('invalid') })],
    ['future date', citation({ citedAt: new Date('2026-11-24T00:06:00.000Z') })],
    ['non-bot URL', citation({ botUrl: 'https://x.ai/grok' })],
    ['credentialed bot URL', citation({ botUrl: 'https://user:password@x.ai/bot/alpha' })],
    ['non-object metadata', citation({ rawMeta: [] as never })],
  ])('rejects %s before opening a transaction', async (_name, record) => {
    await expect(
      ingestCitations([record], { collectedVia: 'api', now }),
    ).rejects.toThrow(/invalid citation/i);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('propagates database failures without reporting a successful import', async () => {
    const failure = new Error('database unavailable');
    database.citationSignal.createMany.mockRejectedValue(failure);

    await expect(
      ingestCitations([citation()], { collectedVia: 'api', now }),
    ).rejects.toBe(failure);
  });
});

describe('runOneOffXImport', () => {
  it('requires both legal approval and the default-off runtime switch before fetching', async () => {
    const fetchCitations = vi.fn();
    database.systemConfig.findMany.mockResolvedValue([
      { key: 'x_scrape_enabled', value: false },
      { key: 'x_scrape_legal_approved', value: true },
    ]);

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff: new Date('2026-11-23T23:00:00.000Z'),
        now,
        fetchCitations,
      }),
    ).rejects.toBeInstanceOf(XScrapeGateError);
    expect(fetchCitations).not.toHaveBeenCalled();
    expect(database.systemConfig.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    [[]],
    [[{ key: 'x_scrape_enabled', value: true }]],
    [[
      { key: 'x_scrape_enabled', value: true },
      { key: 'x_scrape_legal_approved', value: 'true' },
    ]],
    [[
      { key: 'x_scrape_enabled', value: 'true' },
      { key: 'x_scrape_legal_approved', value: true },
    ]],
  ])('fails closed for missing or non-boolean approval config %#', async (configs) => {
    const fetchCitations = vi.fn();
    database.systemConfig.findMany.mockResolvedValue(configs);

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff: new Date('2026-11-23T23:00:00.000Z'),
        now,
        fetchCitations,
      }),
    ).rejects.toBeInstanceOf(XScrapeGateError);
    expect(fetchCitations).not.toHaveBeenCalled();
  });

  it('atomically consumes the one-off switch before fetching', async () => {
    const fetchCitations = vi.fn().mockResolvedValue([]);
    database.systemConfig.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff: new Date('2026-11-23T23:00:00.000Z'),
        now,
        fetchCitations,
      }),
    ).rejects.toBeInstanceOf(XScrapeGateError);
    expect(fetchCitations).not.toHaveBeenCalled();
    expect(database.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it('imports as one_off_scrape, records the cutoff, and writes transaction audits', async () => {
    const fetchCitations = vi.fn().mockResolvedValue([
      citation({
        sourceType: 'x',
        sourceUrl: 'https://x.com/alice/status/123',
        citerHandle: 'alice',
      }),
    ]);
    const cutoff = new Date('2026-11-23T23:00:00.000Z');

    const result = await runOneOffXImport({
      actorId,
      query: 'x.ai/bot',
      sinceTime: new Date('2026-11-23T00:00:00.000Z'),
      cutoff,
      now,
      fetchCitations,
    });

    expect(result).toEqual({ received: 1, inserted: 1, bots: 1, cutoffDate: '2026-11-23' });
    expect(fetchCitations).toHaveBeenCalledWith(
      'x.ai/bot',
      new Date('2026-11-23T00:00:00.000Z'),
      { untilTime: cutoff },
    );
    expect(database.systemConfig.updateMany).toHaveBeenCalledWith({
      where: { key: 'x_scrape_enabled', value: { equals: true } },
      data: { value: false, updatedBy: actorId },
    });
    expect(database.systemConfig.upsert).toHaveBeenCalledWith({
      where: { key: 'x_data_cutoff_date' },
      update: { value: '2026-11-23', updatedBy: actorId },
      create: { key: 'x_data_cutoff_date', value: '2026-11-23', updatedBy: actorId },
    });
    expect(database.citationSignal.createMany.mock.calls[0][0].data[0].collectedVia).toBe(
      'one_off_scrape',
    );
    expect(database.adminAuditLog.create).toHaveBeenCalledTimes(2);
    expect(database.adminAuditLog.create.mock.calls.map(([entry]) => entry.data.action)).toEqual([
      'config.update',
      'citation.create',
    ]);
  });

  it('keeps the switch off when the provider fails and does not record a cutoff', async () => {
    const failure = new Error('provider unavailable');
    const fetchCitations = vi.fn().mockRejectedValue(failure);

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff: new Date('2026-11-23T23:00:00.000Z'),
        now,
        fetchCitations,
      }),
    ).rejects.toBe(failure);
    expect(database.systemConfig.upsert).not.toHaveBeenCalled();
    expect(database.adminAuditLog.create).toHaveBeenCalledTimes(1);
  });

  it('does not record a cutoff when citation ingestion fails', async () => {
    const failure = new Error('database unavailable');
    const fetchCitations = vi.fn().mockResolvedValue([
      citation({ sourceType: 'x', sourceUrl: 'https://x.com/alice/status/123' }),
    ]);
    database.citationSignal.createMany.mockRejectedValue(failure);

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff: new Date('2026-11-23T23:00:00.000Z'),
        now,
        fetchCitations,
      }),
    ).rejects.toBe(failure);
    expect(database.systemConfig.upsert).not.toHaveBeenCalled();
  });

  it.each([
    new Date('invalid'),
    new Date('2026-11-24T00:00:00.001Z'),
    new Date('2026-11-22T00:00:00.000Z'),
  ])('rejects an invalid cutoff %s before consuming the switch', async (cutoff) => {
    const fetchCitations = vi.fn();

    await expect(
      runOneOffXImport({
        actorId,
        query: 'x.ai/bot',
        sinceTime: new Date('2026-11-23T00:00:00.000Z'),
        cutoff,
        now,
        fetchCitations,
      }),
    ).rejects.toThrow(/cutoff/i);
    expect(database.systemConfig.findMany).not.toHaveBeenCalled();
    expect(fetchCitations).not.toHaveBeenCalled();
  });
});
