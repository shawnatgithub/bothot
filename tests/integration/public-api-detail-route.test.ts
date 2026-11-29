import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  capturePublicApiError: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));
vi.mock('next/cache', () => ({
  unstable_cache: (operation: (...args: unknown[]) => Promise<unknown>) => operation,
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

import { GET } from '@/app/api/v1/bots/[slug]/route';

const now = new Date('2026-11-25T12:00:00Z');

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
    ],
    connectors: [
      { scope: 'read', connector: { key: 'gmail', name: 'Gmail' } },
    ],
    reports: [{
      botVersionId: 'version-1',
      safetyLevel: 'yellow',
      subTags: ['routine'],
      ruleHits: [
        { rule_id: 'R-01', evidence_en: 'English evidence', evidence_zh: '中文证据' },
      ],
      auditMode: 'manual',
      scannedAt: new Date('2026-11-25T10:00:00Z'),
      zhProofread: true,
      status: 'published',
      isCurrent: true,
    }],
    appeals: [],
    _count: { votes: 7 },
    ...overrides,
  };
}

function request(slug = 'example-bot', query = '', headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`https://bothot.test/api/v1/bots/${slug}${query}`, { headers });
}

function context(slug = 'example-bot') {
  return { params: Promise.resolve({ slug }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  boundary.auth.mockResolvedValue(null);
  database.bot.findUnique.mockResolvedValue(botRow());
  database.snapshotRevision.findFirst.mockResolvedValue({ revision: 2 });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { boardType: 'all_time', rank: 1 },
    { boardType: 'new', rank: 3 },
    { boardType: 'trending', rank: null },
  ]);
  database.rankingsSnapshot.aggregate.mockResolvedValue({ _min: { rank: 1 } });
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

describe('GET /api/v1/bots/[slug]', () => {
  it('rejects cross-site requests before authentication or database reads', async () => {
    const response = await GET(
      request('example-bot', '', { 'sec-fetch-site': 'cross-site' }),
      context(),
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'forbidden', message: 'Forbidden' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.bot.findUnique).not.toHaveBeenCalled();
  });

  it.each(['Bad_Slug', 'bad%20slug', 'example-'])('rejects invalid slug %s', async (slug) => {
    const response = await GET(request(slug), context(slug));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.bot.findUnique).not.toHaveBeenCalled();
  });

  it.each(['fr', 'EN'])('rejects invalid locale %s', async (locale) => {
    const response = await GET(request('example-bot', `?locale=${locale}`), context());

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(database.bot.findUnique).not.toHaveBeenCalled();
  });

  it('returns not_found for an unknown bot', async () => {
    database.bot.findUnique.mockResolvedValue(null);

    const response = await GET(request('unknown-bot'), context('unknown-bot'));

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('returns not_found for a non-public bot', async () => {
    database.bot.findUnique.mockResolvedValue(botRow({ status: 'taken_down' }));

    const response = await GET(request(), context());

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('returns not_found when no current published report exists', async () => {
    const bot = botRow();
    bot.reports = [];
    database.bot.findUnique.mockResolvedValue(bot);

    const response = await GET(request(), context());

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('returns a no-store public DTO without raw configuration fields', async () => {
    database.bot.findUnique.mockResolvedValue(botRow({
      versions: [{ id: 'version-1', rawStorageKey: 'raw/bot-1/version-1' }],
      currentVersion: { id: 'version-1', rawStorageKey: 'raw/bot-1/version-1' },
    }));

    const response = await GET(request(), context());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body).toMatchObject({
      id: 'bot-1',
      slug: 'example-bot',
      summary: 'English summary',
      rankings: { allTime: 1, new: 3, trending: null, bestHistoricalRank: 1 },
      citations: { githubCount: 0, xCount: 0, xDataCutoffDate: '2026-11-24', items: [] },
      appeals: { authorVerification: 'unauthenticated', canAppeal: false },
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
    });
    expect(JSON.stringify(body)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|SKILL\.md/);
    expect(JSON.stringify(database.bot.findUnique.mock.calls)).not.toContain('rawStorageKey');
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
    expect(boundary.auth).toHaveBeenCalledWith();
  });

  it('uses the validated locale for localized detail output', async () => {
    const response = await GET(request('example-bot', '?locale=zh'), context());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body).toMatchObject({
      summary: '中文摘要',
      categories: [{ key: 'productivity', name: '效率工具' }],
      safetyCard: {
        fallbackToEnglish: false,
        ruleHits: [{ ruleId: 'R-01', evidence: '中文证据' }],
      },
    });
  });

  it('merges authenticated interaction, installation, and author state into the no-store response', async () => {
    boundary.auth.mockResolvedValue({ user: { id: 'user-1', role: 'user' } });
    database.userIdentity.findFirst.mockResolvedValue({ handle: 'exampleauthor' });
    database.inSiteVote.findMany.mockResolvedValue([{ botId: 'bot-1' }]);
    database.bookmark.findMany.mockResolvedValue([{ botId: 'bot-1' }]);
    database.userBotInstallation.findMany.mockResolvedValue([{ botId: 'bot-1' }]);

    const response = await GET(request(), context());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body).toMatchObject({
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
      appeals: { authorVerification: 'verified', canAppeal: true },
    });
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1'] }, revokedAt: null },
      select: { botId: true },
    });
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: { in: ['bot-1'] } },
      select: { botId: true },
    });
  });

  it('captures unknown failures without request data and returns a sanitized 500', async () => {
    database.bot.findUnique.mockRejectedValue(
      new Error('DATABASE_URL=private-host raw/bot-1/version-1'),
    );

    const response = await GET(request(), context());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-bot-detail');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toContain('private-host');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toContain('raw/');
  });
});
