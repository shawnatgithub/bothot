import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cacheBoundary = vi.hoisted(() => ({
  entries: new Map<string, Promise<unknown>>(),
  keys: [] as unknown[][],
  registrations: [] as string[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cacheBoundary.registrations.push(keyParts);
    cacheBoundary.options = options;
    return (...args: unknown[]) => {
      cacheBoundary.keys.push([...keyParts, ...args]);
      const key = JSON.stringify([keyParts, args]);
      const cached = cacheBoundary.entries.get(key);
      if (cached) return cached;
      const pending = operation(...args);
      cacheBoundary.entries.set(key, pending);
      return pending;
    };
  },
}));

const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn(), aggregate: vi.fn() },
  citationSignal: { findMany: vi.fn(), groupBy: vi.fn() },
  systemConfig: { findUnique: vi.fn() },
  inSiteVote: { findMany: vi.fn() },
  bookmark: { findMany: vi.fn() },
  userBotInstallation: { findMany: vi.fn() },
  userIdentity: { findFirst: vi.fn() },
  appeal: { findFirst: vi.fn(), findMany: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { getBotDetail } from '@/lib/public-api/detail';

const now = new Date('2026-11-25T12:00:00Z');

function reportRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'report-1',
    botVersionId: 'version-1',
    safetyLevel: 'yellow',
    subTags: ['routine', 'external-actions'],
    ruleHits: [
      { rule_id: 'R-01', evidence_en: 'English evidence A', evidence_zh: '中文证据 A' },
      { rule_id: 'Y-02', evidence_en: 'English evidence B', evidence_zh: '中文证据 B' },
    ],
    auditMode: 'auto',
    scannedAt: new Date('2026-11-25T10:30:00Z'),
    zhProofread: true,
    status: 'published',
    isCurrent: true,
    ...overrides,
  };
}

function appealRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'appeal-1',
    botId: 'bot-1',
    botVersionId: 'version-1',
    userId: 'user-1',
    xHandle: 'private-handle',
    contactEmail: 'private@example.test',
    ruleIds: ['R-01'],
    reason: 'private reason',
    attachments: [{ url: 'https://private.example.test/file' }],
    status: 'upheld',
    supersededReason: null,
    resolutionEn: 'English resolution',
    resolutionZh: '中文结案说明',
    openedAt: new Date('2026-11-01T12:00:00Z'),
    dueAt: new Date('2026-11-08T12:00:00Z'),
    resolvedAt: new Date('2026-11-10T12:00:00Z'),
    resolvedById: 'reviewer-1',
    ...overrides,
  };
}

function botRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bot-1',
    slug: 'example-bot',
    name: 'Example Bot',
    officialUrl: 'https://x.ai/bot/example',
    status: 'active',
    archivedAt: null,
    authorHandle: 'ExampleAuthor',
    summaryEn: 'English summary',
    summaryZh: '中文摘要',
    summaryZhProofread: true,
    categories: [
      { category: { key: 'productivity', nameEn: 'Productivity', nameZh: '效率工具' } },
      { category: { key: 'social', nameEn: 'Social', nameZh: '社交' } },
    ],
    connectors: [
      { scope: 'write', connector: { key: 'calendar', name: 'Calendar' } },
      { scope: 'read', connector: { key: 'gmail', name: 'Gmail' } },
      { scope: 'send', connector: { key: 'slack', name: 'Slack' } },
    ],
    reports: [reportRow()],
    appeals: [] as ReturnType<typeof appealRow>[],
    _count: { votes: 7 },
    ...overrides,
  };
}

function currentSnapshotRows() {
  return [
    { boardType: 'all_time', rank: 4 },
    { boardType: 'new', rank: 2 },
    { boardType: 'trending', rank: null },
  ];
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  cacheBoundary.entries.clear();
  cacheBoundary.keys.length = 0;
  cacheBoundary.registrations.length = 0;
  cacheBoundary.options = undefined;

  database.bot.findUnique.mockResolvedValue(botRow());
  database.snapshotRevision.findFirst.mockResolvedValue({ revision: 3 });
  database.rankingsSnapshot.findMany.mockResolvedValue(currentSnapshotRows());
  database.rankingsSnapshot.aggregate.mockResolvedValue({ _min: { rank: 2 } });
  database.citationSignal.findMany.mockResolvedValue([]);
  database.citationSignal.groupBy.mockResolvedValue([]);
  database.systemConfig.findUnique.mockResolvedValue({ value: '2026-11-24' });
  database.inSiteVote.findMany.mockResolvedValue([]);
  database.bookmark.findMany.mockResolvedValue([]);
  database.userBotInstallation.findMany.mockResolvedValue([]);
  database.userIdentity.findFirst.mockResolvedValue(null);
  database.appeal.findFirst.mockResolvedValue(null);
  database.appeal.findMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('bot detail public aggregation', () => {
  it('aggregates only the public detail DTO fields', async () => {
    const result = await getBotDetail({
      slug: 'example-bot', locale: 'en', userId: null, now,
    });

    expect(result).toEqual({
      id: 'bot-1',
      slug: 'example-bot',
      name: 'Example Bot',
      officialUrl: 'https://x.ai/bot/example',
      status: 'active',
      archivedAt: null,
      authorHandle: 'ExampleAuthor',
      categories: [
        { key: 'productivity', name: 'Productivity' },
        { key: 'social', name: 'Social' },
      ],
      rankings: { allTime: 4, new: 2, trending: null, bestHistoricalRank: 2 },
      summary: 'English summary',
      isSummaryMachineTranslated: false,
      rawUpvotes: 7,
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
      safetyCard: {
        safetyLevel: 'yellow',
        subTags: ['routine', 'external-actions'],
        auditMode: 'auto',
        scannedAt: '2026-11-25T10:30:00.000Z',
        zhProofread: true,
        fallbackToEnglish: false,
        ruleHits: [
          { ruleId: 'R-01', evidence: 'English evidence A' },
          { ruleId: 'Y-02', evidence: 'English evidence B' },
        ],
        permissions: [
          { connectorKey: 'calendar', name: 'Calendar', scope: 'write' },
          { connectorKey: 'gmail', name: 'Gmail', scope: 'read' },
          { connectorKey: 'slack', name: 'Slack', scope: 'send' },
        ],
      },
      citations: {
        githubCount: 0,
        xCount: 0,
        xDataCutoffDate: '2026-11-24',
        items: [],
      },
      appeals: {
        authorVerification: 'unauthenticated',
        canAppeal: false,
        cooldownUntil: null,
        activeAppeal: null,
        publicHistory: [],
      },
    });
  });

  it('falls back the entire Chinese evidence block when proofreading is false', async () => {
    const bot = botRow();
    bot.reports[0].zhProofread = false;
    database.bot.findUnique.mockResolvedValue(bot);

    const result = await getBotDetail({
      slug: 'example-bot', locale: 'zh', userId: null,
      now: new Date('2026-11-25T12:00:00Z'),
    });

    expect(result.safetyCard.fallbackToEnglish).toBe(true);
    expect(result.safetyCard.ruleHits.map((hit) => hit.evidence)).toEqual([
      'English evidence A',
      'English evidence B',
    ]);
    expect(result.summary).toBe('中文摘要');
    expect(result.isSummaryMachineTranslated).toBe(false);
    expect(result.categories[0].name).toBe('效率工具');
  });

  it('uses Chinese evidence only when the report block is proofread', async () => {
    const result = await getBotDetail({ slug: 'example-bot', locale: 'zh', userId: null, now });

    expect(result.safetyCard.fallbackToEnglish).toBe(false);
    expect(result.safetyCard.ruleHits.map((hit) => hit.evidence)).toEqual([
      '中文证据 A',
      '中文证据 B',
    ]);
  });

  it('never selects or serializes rawStorageKey', async () => {
    await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(JSON.stringify(database.bot.findUnique.mock.calls)).not.toContain('rawStorageKey');
    expect(JSON.stringify(database.bot.findUnique.mock.results)).not.toContain('raw/');
  });

  it('does not copy unexpected raw version fields returned by the database boundary', async () => {
    database.bot.findUnique.mockResolvedValue(botRow({
      versions: [{ id: 'version-1', rawStorageKey: 'raw/bot-1/version-1' }],
      currentVersion: { id: 'version-1', rawStorageKey: 'raw/bot-1/version-1' },
    }));

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(JSON.stringify(result)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|SKILL\.md/);
    expect(JSON.stringify(database.bot.findUnique.mock.calls)).not.toContain('rawStorageKey');
  });

  it('returns not_found for a missing bot', async () => {
    database.bot.findUnique.mockResolvedValue(null);

    await expect(getBotDetail({ slug: 'missing', locale: 'en', userId: null, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it.each(['pending', 'rejected', 'taken_down'])('returns not_found for a %s bot', async (status) => {
    database.bot.findUnique.mockResolvedValue(botRow({ status }));

    await expect(getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('returns not_found without a current published report', async () => {
    database.bot.findUnique.mockResolvedValue(botRow({
      reports: [
        reportRow({ id: 'draft', status: 'draft', isCurrent: false }),
        reportRow({ id: 'old', status: 'published', isCurrent: false }),
      ],
    }));

    await expect(getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('keeps archived bots visible with their official URL and archive date', async () => {
    database.bot.findUnique.mockResolvedValue(botRow({
      status: 'archived',
      archivedAt: new Date('2026-11-20T08:00:00Z'),
    }));

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result).toMatchObject({
      status: 'archived',
      officialUrl: 'https://x.ai/bot/example',
      archivedAt: '2026-11-20T08:00:00.000Z',
    });
  });

  it('reads current ranks only from today at its latest revision', async () => {
    const result = await getBotDetail({
      slug: 'example-bot', locale: 'en', userId: null,
      now: new Date('2026-11-25T23:30:00-02:00'),
    });

    expect(result.rankings).toEqual({ allTime: 4, new: 2, trending: null, bestHistoricalRank: 2 });
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-26T00:00:00Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        botId: 'bot-1',
        snapshotDate: new Date('2026-11-26T00:00:00Z'),
        revision: 3,
        boardType: { in: ['all_time', 'new', 'trending', 'trending_simple'] },
        categoryKey: '_all',
      },
      select: { boardType: true, rank: true },
    });
  });

  it.each([
    { label: 'simple-only', rows: [{ boardType: 'trending_simple', rank: 5 }], expected: 5 },
    {
      label: 'formal-preferred',
      rows: [{ boardType: 'trending_simple', rank: 5 }, { boardType: 'trending', rank: 6 }],
      expected: 6,
    },
  ])('maps the $label trending snapshot to the detail trending rank', async ({ rows, expected }) => {
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time', rank: 4 },
      { boardType: 'new', rank: 2 },
      ...rows,
    ]);

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.rankings.trending).toBe(expected);
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        boardType: { in: ['all_time', 'new', 'trending', 'trending_simple'] },
      }),
    }));
  });

  it('does not reuse yesterday current ranks after the UTC date changes', async () => {
    const first = await getBotDetail({
      slug: 'example-bot', locale: 'en', userId: null,
      now: new Date('2026-11-25T23:59:00Z'),
    });
    database.snapshotRevision.findFirst.mockResolvedValue({ revision: 4 });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time', rank: 9 },
      { boardType: 'new', rank: 8 },
      { boardType: 'trending', rank: 7 },
    ]);

    const second = await getBotDetail({
      slug: 'example-bot', locale: 'en', userId: null,
      now: new Date('2026-11-26T00:01:00Z'),
    });

    expect(first.rankings).toMatchObject({ allTime: 4, new: 2, trending: null });
    expect(second.rankings).toMatchObject({ allTime: 9, new: 8, trending: 7 });
    expect(database.snapshotRevision.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { snapshotDate: new Date('2026-11-25T00:00:00Z') },
    }));
    expect(database.snapshotRevision.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { snapshotDate: new Date('2026-11-26T00:00:00Z') },
    }));
    expect(cacheBoundary.entries.size).toBe(2);
  });

  it('returns null current ranks without substituting an older snapshot', async () => {
    database.snapshotRevision.findFirst.mockResolvedValue(null);
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time', rank: 1 },
      { boardType: 'new', rank: 1 },
      { boardType: 'trending', rank: 1 },
    ]);
    database.rankingsSnapshot.aggregate.mockResolvedValue({ _min: { rank: 1 } });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.rankings).toEqual({ allTime: null, new: null, trending: null, bestHistoricalRank: 1 });
    expect(result.id).toBe('bot-1');
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('uses the minimum non-null all-time historical rank', async () => {
    database.rankingsSnapshot.aggregate.mockResolvedValue({ _min: { rank: 1 } });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.rankings.bestHistoricalRank).toBe(1);
    expect(database.rankingsSnapshot.aggregate).toHaveBeenCalledWith({
      where: { botId: 'bot-1', boardType: 'all_time', categoryKey: '_all', rank: { not: null } },
      _min: { rank: true },
    });
  });

  it('returns a null historical best rank when no ranked all-time snapshot exists', async () => {
    database.rankingsSnapshot.aggregate.mockResolvedValue({ _min: { rank: null } });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.rankings.bestHistoricalRank).toBeNull();
  });

  it('filters, counts, orders, and limits citations over the same public source set', async () => {
    const eligible = Array.from({ length: 55 }, (_, index) => ({
      id: `citation-${index}`,
      sourceType: index % 2 === 0 ? 'github' : 'x',
      sourceUrl: `https://${index % 2 === 0 ? 'github.com' : 'x.com'}/example/status/${index}`,
      citerHandle: `citer-${index}`,
      isSelfCitation: false,
      isTeamCitation: false,
      citedAt: new Date(now.getTime() - index * 60_000),
      collectedVia: index === 0 ? 'manual' : 'api',
    }));
    const rows = [
      { ...eligible[0], id: 'excluded-blog', sourceType: 'blog', sourceUrl: 'https://blog.example/newest' },
      { ...eligible[1], id: 'excluded-self', isSelfCitation: true },
      { ...eligible[2], id: 'excluded-team', isTeamCitation: true },
      { ...eligible[3], id: 'excluded-reddit', sourceType: 'reddit' },
      ...eligible,
    ];
    const filteredRows = ({ where }: { where: {
      sourceType: { in: string[] };
      isSelfCitation: boolean;
      isTeamCitation: boolean;
    } }) => rows.filter((row) => (
      where.sourceType.in.includes(row.sourceType)
      && row.isSelfCitation === where.isSelfCitation
      && row.isTeamCitation === where.isTeamCitation
    ));
    database.citationSignal.findMany.mockImplementation(async (args: Parameters<typeof filteredRows>[0] & {
      orderBy: [{ citedAt: string }, { id: string }];
      take: number;
    }) => filteredRows(args)
      .sort((a, b) => b.citedAt.getTime() - a.citedAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, args.take));
    database.citationSignal.groupBy.mockImplementation(async (args: Parameters<typeof filteredRows>[0]) => {
      const filtered = filteredRows(args);
      return (['github', 'x'] as const).map((sourceType) => ({
        sourceType,
        _count: { _all: filtered.filter((row) => row.sourceType === sourceType).length },
      }));
    });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.citations.githubCount).toBe(28);
    expect(result.citations.xCount).toBe(27);
    expect(result.citations.xDataCutoffDate).toBe('2026-11-24');
    expect(result.citations.items).toHaveLength(50);
    expect(result.citations.items[0]).toEqual({
      sourceType: 'github',
      sourceUrl: 'https://github.com/example/status/0',
      citerHandle: 'citer-0',
      citedAt: '2026-11-25T12:00:00.000Z',
      isManual: true,
    });
    expect(result.citations.items[49]).toMatchObject({
      sourceUrl: 'https://x.com/example/status/49',
      citedAt: '2026-11-25T11:11:00.000Z',
      isManual: false,
    });
    expect(result.citations.items.every((item) => ['github', 'x'].includes(item.sourceType))).toBe(true);
    expect(database.citationSignal.findMany).toHaveBeenCalledWith({
      where: {
        botId: 'bot-1',
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
      },
      select: { sourceType: true, sourceUrl: true, citerHandle: true, citedAt: true, collectedVia: true },
      orderBy: [{ citedAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    expect(database.citationSignal.groupBy).toHaveBeenCalledWith({
      by: ['sourceType'],
      where: {
        botId: 'bot-1',
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
      },
      _count: { _all: true },
    });
  });

  it('filters and localizes public appeal history without private appeal fields', async () => {
    const bot = botRow();
    bot.appeals = [
      appealRow({ id: 'open', status: 'open', resolvedAt: null }),
      appealRow({ id: 'superseded', status: 'superseded', supersededReason: 'config_changed' }),
      appealRow({
        id: 'upheld-old', status: 'upheld', resolvedAt: new Date('2026-11-05T12:00:00Z'),
        resolutionEn: 'Older English resolution', resolutionZh: '较早的中文结案',
      }),
      appealRow({
        id: 'revised-new', status: 'revised', resolvedAt: new Date('2026-11-20T12:00:00Z'),
        resolutionEn: 'Revised English fallback', resolutionZh: null,
      }),
      appealRow({
        id: 'upheld-unresolved', status: 'upheld', resolvedAt: null,
        resolutionEn: null, resolutionZh: null,
      }),
    ];
    database.bot.findUnique.mockResolvedValue(bot);

    const result = await getBotDetail({ slug: 'example-bot', locale: 'zh', userId: null, now });

    expect(result.appeals.publicHistory).toEqual([
      {
        id: 'revised-new', status: 'revised', resolution: 'Revised English fallback',
        resolvedAt: '2026-11-20T12:00:00.000Z',
      },
      {
        id: 'upheld-old', status: 'upheld', resolution: '较早的中文结案',
        resolvedAt: '2026-11-05T12:00:00.000Z',
      },
    ]);
    expect(JSON.stringify(result.appeals.publicHistory)).not.toMatch(
      /xHandle|contactEmail|reason|attachments|supersededReason|resolvedBy|userId/,
    );
    expect(database.bot.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        appeals: {
          where: { status: { in: ['upheld', 'revised'] } },
          select: {
            id: true, status: true, resolutionEn: true, resolutionZh: true, resolvedAt: true,
          },
          orderBy: [{ resolvedAt: 'desc' }, { id: 'desc' }],
        },
      }),
    }));
  });
});

describe('bot detail personalized appeal state', () => {
  it.each([
    { label: 'anonymous', userId: null, identity: null, authorHandle: 'ExampleAuthor', expected: 'unauthenticated' },
    { label: 'logged in without X', userId: 'user-1', identity: null, authorHandle: 'ExampleAuthor', expected: 'manual_required' },
    { label: 'matching X handle ignoring case', userId: 'user-1', identity: { handle: 'exampleauthor' }, authorHandle: 'ExampleAuthor', expected: 'verified' },
    { label: 'bound X handle mismatch', userId: 'user-1', identity: { handle: 'someone-else' }, authorHandle: 'ExampleAuthor', expected: 'not_author' },
    { label: 'bound X handle with no bot author', userId: 'user-1', identity: { handle: 'exampleauthor' }, authorHandle: null, expected: 'not_author' },
  ])('marks $label author verification independently from eligibility', async (testCase) => {
    database.bot.findUnique.mockResolvedValue(botRow({ authorHandle: testCase.authorHandle }));
    database.userIdentity.findFirst.mockResolvedValue(testCase.identity);

    const result = await getBotDetail({
      slug: 'example-bot', locale: 'en', userId: testCase.userId, now,
    });

    expect(result.appeals.authorVerification).toBe(testCase.expected);
    expect(result.appeals.canAppeal).toBe(testCase.expected === 'verified');
    if (!testCase.userId) expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    if (testCase.userId) {
      expect(database.userIdentity.findFirst).toHaveBeenCalledWith({
        where: { userId: testCase.userId, provider: 'x' },
        select: { handle: true },
      });
    }
  });

  it('returns an open bot appeal even when the caller is anonymous', async () => {
    database.appeal.findFirst.mockResolvedValue({
      id: 'open-appeal',
      openedAt: new Date('2026-11-24T12:00:00Z'),
      dueAt: new Date('2026-12-01T12:00:00Z'),
    });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });

    expect(result.appeals).toMatchObject({
      authorVerification: 'unauthenticated',
      canAppeal: false,
      cooldownUntil: null,
      activeAppeal: {
        id: 'open-appeal',
        openedAt: '2026-11-24T12:00:00.000Z',
        dueAt: '2026-12-01T12:00:00.000Z',
      },
    });
    expect(database.appeal.findMany).not.toHaveBeenCalled();
  });

  it('returns both active appeal and cooldown when either already blocks a new appeal', async () => {
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'exampleauthor' });
    database.appeal.findFirst.mockResolvedValue({
      id: 'open-appeal',
      openedAt: new Date('2026-11-24T12:00:00Z'),
      dueAt: new Date('2026-12-01T12:00:00Z'),
    });
    database.appeal.findMany.mockResolvedValue([{ resolvedAt: new Date('2026-11-20T12:00:00Z') }]);

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-1', now });

    expect(result.appeals.canAppeal).toBe(false);
    expect(result.appeals.activeAppeal?.id).toBe('open-appeal');
    expect(result.appeals.cooldownUntil).toBe('2026-12-20T12:00:00.000Z');
  });

  it('scopes cooldown to the current user, version, and intersecting rules and uses the latest cutoff', async () => {
    const rows = [
      appealRow({ id: 'relevant-r01', userId: 'user-1', botVersionId: 'version-1', ruleIds: ['R-01'], status: 'upheld', resolvedAt: new Date('2026-11-10T12:00:00Z') }),
      appealRow({ id: 'relevant-y02', userId: 'user-1', botVersionId: 'version-1', ruleIds: ['Y-02'], status: 'upheld', resolvedAt: new Date('2026-11-20T12:00:00Z') }),
      appealRow({ id: 'other-user', userId: 'user-2', botVersionId: 'version-1', ruleIds: ['R-01'], status: 'upheld', resolvedAt: new Date('2026-11-24T12:00:00Z') }),
      appealRow({ id: 'other-version', userId: 'user-1', botVersionId: 'version-old', ruleIds: ['R-01'], status: 'upheld', resolvedAt: new Date('2026-11-24T12:00:00Z') }),
      appealRow({ id: 'other-rule', userId: 'user-1', botVersionId: 'version-1', ruleIds: ['G-99'], status: 'upheld', resolvedAt: new Date('2026-11-24T12:00:00Z') }),
      appealRow({ id: 'revised', userId: 'user-1', botVersionId: 'version-1', ruleIds: ['R-01'], status: 'revised', resolvedAt: new Date('2026-11-24T12:00:00Z') }),
      appealRow({ id: 'superseded', userId: 'user-1', botVersionId: 'version-1', ruleIds: ['R-01'], status: 'superseded', resolvedAt: new Date('2026-11-24T12:00:00Z') }),
    ];
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'exampleauthor' });
    database.appeal.findMany.mockImplementation(async ({ where }: { where: {
      userId: string;
      botVersionId: string;
      ruleIds: { hasSome: string[] };
      status: string;
    } }) => rows.filter((row) => (
      row.userId === where.userId
      && row.botVersionId === where.botVersionId
      && row.status === where.status
      && where.ruleIds.hasSome.some((ruleId) => row.ruleIds.includes(ruleId))
    )));

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-1', now });

    expect(result.appeals.cooldownUntil).toBe('2026-12-20T12:00:00.000Z');
    expect(result.appeals.canAppeal).toBe(false);
    expect(database.appeal.findMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        botVersionId: 'version-1',
        ruleIds: { hasSome: ['R-01', 'Y-02'] },
        status: 'upheld',
      },
      select: { resolvedAt: true },
    });
  });

  it.each([
    { safetyLevel: 'green', canAppeal: false },
    { safetyLevel: 'yellow', canAppeal: true },
    { safetyLevel: 'gray', canAppeal: true },
    { safetyLevel: 'red', canAppeal: true },
  ])('sets eligibility for a verified author on a $safetyLevel report', async ({ safetyLevel, canAppeal }) => {
    const bot = botRow();
    bot.reports[0].safetyLevel = safetyLevel;
    database.bot.findUnique.mockResolvedValue(bot);
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'EXAMPLEAUTHOR' });

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-1', now });

    expect(result.appeals.authorVerification).toBe('verified');
    expect(result.appeals.canAppeal).toBe(canAppeal);
  });

  it('allows a new appeal when the upheld cooldown ends exactly at now', async () => {
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'exampleauthor' });
    database.appeal.findMany.mockResolvedValue([{ resolvedAt: new Date('2026-10-26T12:00:00Z') }]);

    const result = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-1', now });

    expect(result.appeals.cooldownUntil).toBeNull();
    expect(result.appeals.canAppeal).toBe(true);
  });

  it('merges interactions and appeal state outside the slug/locale cache', async () => {
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'exampleauthor' });
    database.inSiteVote.findMany.mockImplementation(async ({ where }) => (
      where.userId === 'user-1' ? [{ botId: 'bot-1' }] : []
    ));
    database.bookmark.findMany.mockImplementation(async ({ where }) => (
      where.userId === 'user-2' ? [{ botId: 'bot-1' }] : []
    ));
    database.userBotInstallation.findMany.mockImplementation(async ({ where }) => (
      where.userId === 'user-1' ? [{ botId: 'bot-1' }] : []
    ));

    const first = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-1', now });
    const second = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: 'user-2', now });
    const anonymous = await getBotDetail({ slug: 'example-bot', locale: 'en', userId: null, now });
    const chinese = await getBotDetail({ slug: 'example-bot', locale: 'zh', userId: null, now });

    expect(first).toMatchObject({
      userUpvoted: true, userBookmarked: false, userInstalled: true, rawUpvotes: 7,
    });
    expect(second).toMatchObject({
      userUpvoted: false, userBookmarked: true, userInstalled: false, rawUpvotes: 7,
    });
    expect(anonymous).toMatchObject({
      userUpvoted: false, userBookmarked: false, userInstalled: false, rawUpvotes: 7,
    });
    expect(chinese).toMatchObject({
      userUpvoted: false, userBookmarked: false, userInstalled: false, rawUpvotes: 7,
    });
    expect(first.appeals.authorVerification).toBe('verified');
    expect(second.appeals.authorVerification).toBe('verified');
    expect(anonymous.appeals.authorVerification).toBe('unauthenticated');
    expect(cacheBoundary.entries.size).toBe(2);
    expect(cacheBoundary.keys).toEqual([
      ['public-bot-detail', 'example-bot', 'en', '2026-11-25'],
      ['public-bot-detail', 'example-bot', 'en', '2026-11-25'],
      ['public-bot-detail', 'example-bot', 'en', '2026-11-25'],
      ['public-bot-detail', 'example-bot', 'zh', '2026-11-25'],
    ]);
    expect(cacheBoundary.keys.every((key) => !key.includes('user-1') && !key.includes('user-2'))).toBe(true);
    expect(cacheBoundary.options).toEqual({ revalidate: 300, tags: ['rankings', 'bot:example-bot'] });
    expect(database.bot.findUnique).toHaveBeenCalledTimes(2);
    expect(database.inSiteVote.findMany).toHaveBeenCalledTimes(2);
    expect(database.bookmark.findMany).toHaveBeenCalledTimes(2);
    expect(database.userBotInstallation.findMany).toHaveBeenCalledTimes(2);
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1'] } },
      select: { botId: true },
    });
  });
});
