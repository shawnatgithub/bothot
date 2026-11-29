import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@/generated/prisma/client';

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  user: { findUnique: vi.fn() },
  userIdentity: { findMany: vi.fn() },
  inSiteVote: { findMany: vi.fn(), count: vi.fn() },
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn() },
}));

const transaction = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn() },
  userIdentity: { deleteMany: vi.fn() },
  inSiteVote: { deleteMany: vi.fn() },
  bookmark: { deleteMany: vi.fn() },
  userBotInstallation: { deleteMany: vi.fn() },
  developerFollow: { deleteMany: vi.fn() },
  outboundClickEvent: { updateMany: vi.fn() },
  citationSignal: { updateMany: vi.fn() },
  submission: { findMany: vi.fn(), updateMany: vi.fn() },
  appeal: { findMany: vi.fn(), updateMany: vi.fn() },
  adminAuditLog: { create: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { getMe } from '@/lib/public-api/account';

const now = new Date('2026-11-25T12:00:00.000Z');

function bot(id: string) {
  return {
    id,
    slug: `bot-${id}`,
    name: `Bot ${id}`,
    summaryEn: `English ${id}`,
    summaryZh: `中文 ${id}`,
    summaryZhProofread: false,
    reports: [{ safetyLevel: id === 'bot-red' ? 'red' : 'yellow' }],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  database.user.findUnique.mockResolvedValue({
    id: 'user-1',
    role: 'user',
    locale: 'zh',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
  });
  database.userIdentity.findMany.mockResolvedValue([
    {
      provider: 'github',
      handle: 'octocat',
      linkedAt: new Date('2026-02-01T00:00:00Z'),
    },
    {
      provider: 'x',
      handle: 'author',
      linkedAt: new Date('2026-03-01T00:00:00Z'),
    },
  ]);
  database.inSiteVote.findMany.mockResolvedValue([
    { createdAt: new Date('2026-11-25T10:00:00Z'), bot: bot('bot-red') },
    { createdAt: new Date('2026-11-24T10:00:00Z'), bot: bot('bot-two') },
  ]);
  database.inSiteVote.count.mockResolvedValue(3);
  database.snapshotRevision.findFirst.mockResolvedValue({ revision: 4 });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { botId: 'bot-red', rank: null },
    { botId: 'bot-two', rank: 7 },
  ]);
  database.$transaction.mockImplementation(
    async (operation: (tx: typeof transaction) => Promise<unknown>) =>
      operation(transaction),
  );
  transaction.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
  transaction.user.findUnique.mockResolvedValue({
    id: 'user-1',
    role: 'user',
    deletedAt: null,
  });
  transaction.submission.findMany.mockResolvedValue([
    { id: 'submission-1' },
    { id: 'submission-2' },
  ]);
  transaction.appeal.findMany.mockResolvedValue([{ id: 'appeal-1' }]);
});

afterEach(() => vi.useRealTimers());

describe('getMe', () => {
  it('returns only the current user, linked identities, and localized paginated active upvotes', async () => {
    database.inSiteVote.findMany.mockResolvedValue([
      { createdAt: new Date('2026-11-25T10:00:00Z'), bot: bot('bot-red') },
    ]);
    const result = await getMe({
      userId: 'user-1',
      query: { locale: 'zh', page: 2, pageSize: 1 },
    });

    expect(result.user).toEqual({
      id: 'user-1',
      role: 'user',
      locale: 'zh',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(result.identities).toEqual([
      {
        provider: 'github',
        handle: 'octocat',
        linkedAt: '2026-02-01T00:00:00.000Z',
      },
      {
        provider: 'x',
        handle: 'author',
        linkedAt: '2026-03-01T00:00:00.000Z',
      },
    ]);
    expect(result.upvotes).toMatchObject({ total: 3, hasMore: true });
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          revokedAt: null,
          bot: {
            status: { in: ['active', 'archived'] },
            reports: { some: { status: 'published', isCurrent: true } },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
        skip: 1,
        take: 1,
      }),
    );
    expect(database.inSiteVote.count).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        revokedAt: null,
        bot: {
          status: { in: ['active', 'archived'] },
          reports: { some: { status: 'published', isCurrent: true } },
        },
      },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        snapshotDate: new Date('2026-11-25T00:00:00.000Z'),
        revision: 4,
        boardType: 'all_time',
        categoryKey: '_all',
        botId: { in: ['bot-red'] },
      },
      select: { botId: true, rank: true },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /rawStorageKey|raw_storage_key|raw\/|privateConfig|providerUserId|accountWeight|deletedAt/,
    );
  });

  it('maps proofread status independently from locale and preserves null red rank', async () => {
    database.inSiteVote.findMany.mockResolvedValue([
      { createdAt: now, bot: bot('bot-red') },
    ]);
    database.inSiteVote.count.mockResolvedValue(1);

    const zh = await getMe({
      userId: 'user-1',
      query: { locale: 'zh', page: 1, pageSize: 50 },
    });
    expect(zh.upvotes.items[0]).toMatchObject({
      summary: '中文 bot-red',
      isSummaryMachineTranslated: true,
      safetyLevel: 'red',
      rank: null,
      votedAt: '2026-11-25T12:00:00.000Z',
    });

    const en = await getMe({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
    expect(en.upvotes.items[0]).toMatchObject({
      summary: 'English bot-red',
      isSummaryMachineTranslated: false,
    });
  });

  it('returns null ranks and does not query snapshot rows when today has no revision', async () => {
    database.snapshotRevision.findFirst.mockResolvedValue(null);
    const result = await getMe({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
    expect(result.upvotes.items.every((item) => item.rank === null)).toBe(true);
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('selects the snapshot day in UTC rather than the runtime local day', async () => {
    vi.setSystemTime(new Date('2026-11-25T23:30:00.000-02:00'));
    await getMe({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-26T00:00:00.000Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
  });

  it('returns an empty page without snapshot work for a user with no visible votes', async () => {
    database.inSiteVote.findMany.mockResolvedValue([]);
    database.inSiteVote.count.mockResolvedValue(0);
    const result = await getMe({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
    expect(result.upvotes).toEqual({ items: [], total: 0, hasMore: false });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'user-1', role: 'user', deletedAt: now }])(
    'rejects a missing or deleted user before personal reads',
    async (user) => {
      database.user.findUnique.mockResolvedValue(user);
      await expect(
        getMe({
          userId: 'user-1',
          query: { locale: 'en', page: 1, pageSize: 50 },
        }),
      ).rejects.toMatchObject({ code: 'forbidden', status: 403 });
      expect(database.userIdentity.findMany).not.toHaveBeenCalled();
      expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
      expect(database.inSiteVote.count).not.toHaveBeenCalled();
      expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
    },
  );

  it('falls back to English when the Chinese summary is blank', async () => {
    database.inSiteVote.findMany.mockResolvedValue([
      {
        createdAt: now,
        bot: { ...bot('bot-blank'), summaryZh: '   ' },
      },
    ]);
    database.inSiteVote.count.mockResolvedValue(1);

    const result = await getMe({
      userId: 'user-1',
      query: { locale: 'zh', page: 1, pageSize: 50 },
    });

    expect(result.upvotes.items[0]).toMatchObject({
      summary: 'English bot-blank',
      isSummaryMachineTranslated: false,
    });
  });

  it('selects only public identity columns for the current user', async () => {
    await getMe({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });

    expect(database.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: {
        id: true,
        role: true,
        locale: true,
        createdAt: true,
        deletedAt: true,
      },
    });
    expect(database.userIdentity.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { provider: true, handle: true, linkedAt: true },
      orderBy: [{ provider: 'asc' }, { linkedAt: 'asc' }],
    });
  });

  it('keeps staff profile roles without exposing account internals', async () => {
    database.user.findUnique.mockResolvedValue({
      id: 'staff-1',
      role: 'reviewer',
      locale: 'en',
      createdAt: now,
      deletedAt: null,
    });

    const result = await getMe({
      userId: 'staff-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });

    expect(result.user).toEqual({
      id: 'staff-1',
      role: 'reviewer',
      locale: 'en',
      createdAt: now.toISOString(),
    });
  });
});

describe('deleteAccount', () => {
  it('locks, checks the ordinary role, scrubs PII, soft-deletes, and audits in one transaction', async () => {
    const { deleteAccount } = await import('@/lib/public-api/account');

    await expect(deleteAccount({ userId: 'user-1', now })).resolves.toEqual({
      deletedAt: now.toISOString(),
      signedOut: true,
    });

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    expect(transaction.$queryRaw.mock.calls[0][1]).toBe('user-1');
    expect(transaction.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, role: true, deletedAt: true },
    });
    expect(transaction.userIdentity.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(transaction.inSiteVote.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(transaction.bookmark.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(transaction.userBotInstallation.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(transaction.developerFollow.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(transaction.userBotInstallation.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.user.update.mock.invocationCallOrder[0],
    );
    expect(transaction.developerFollow.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.user.update.mock.invocationCallOrder[0],
    );
    expect(transaction.outboundClickEvent.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: {
        userId: null,
        ipHash: '0'.repeat(64),
        sessionId: null,
        referrer: null,
      },
    });
    expect(transaction.citationSignal.updateMany).toHaveBeenCalledWith({
      where: { collectedById: 'user-1' },
      data: { collectedById: null },
    });

    for (const id of ['submission-1', 'submission-2']) {
      expect(transaction.submission.updateMany).toHaveBeenCalledWith({
        where: { id, submitterUserId: 'user-1' },
        data: {
          submittedUrl: `https://deleted.invalid/submissions/${id}`,
          canonicalKey: `deleted.invalid/submissions/${id}`,
          reason: null,
          citationUrls: [],
        },
      });
    }
    expect(transaction.appeal.updateMany).toHaveBeenCalledWith({
      where: { id: 'appeal-1', userId: 'user-1' },
      data: {
        xHandle: 'deleted:appeal:appeal-1',
        contactEmail: null,
        reason: '',
        attachments: [],
      },
    });
    expect(transaction.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { deletedAt: now },
    });
    expect(transaction.adminAuditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: 'user-1',
        action: 'account.delete',
        entityType: 'user',
        entityId: 'user-1',
        before: Prisma.DbNull,
        after: { role: 'user' },
        createdAt: now,
      },
    });
    expect(JSON.stringify(transaction.adminAuditLog.create.mock.calls)).not.toMatch(
      /private@example|xHandle|contactEmail|attachments|citationUrls|ipHash|reason/,
    );
  });

  it.each(['ops', 'reviewer', 'admin'] as const)(
    'rejects %s before any PII mutation',
    async (role) => {
      transaction.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role,
        deletedAt: null,
      });
      const { deleteAccount } = await import('@/lib/public-api/account');
      await expect(deleteAccount({ userId: 'user-1', now })).rejects.toMatchObject({
        code: 'forbidden',
        status: 403,
      });
      expect(transaction.userIdentity.deleteMany).not.toHaveBeenCalled();
      expect(transaction.user.update).not.toHaveBeenCalled();
      expect(transaction.adminAuditLog.create).not.toHaveBeenCalled();
    },
  );

  it.each([
    { locked: [] },
    { locked: [{ id: 'user-1', role: 'user', deletedAt: now }] },
    { locked: null },
  ])('rejects absent, already deleted, or concurrently missing users', async ({ locked }) => {
    transaction.$queryRaw.mockResolvedValue(locked);
    transaction.user.findUnique.mockResolvedValue(locked?.[0] ?? null);
    const { deleteAccount } = await import('@/lib/public-api/account');
    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toMatchObject({
      code: 'forbidden',
      status: 403,
    });
    expect(transaction.outboundClickEvent.updateMany).not.toHaveBeenCalled();
  });

  it('does not commit earlier PII scrubs when the final audit write fails', async () => {
    const committed = { deletedAt: null as Date | null, mutations: [] as string[] };
    const staged = { deletedAt: null as Date | null, mutations: [] as string[] };
    const stage = (mutation: string) => { staged.mutations.push(mutation); };

    database.$transaction.mockImplementation(async (operation) => {
      staged.deletedAt = null;
      staged.mutations = [];
      await operation(transaction);
      committed.deletedAt = staged.deletedAt;
      committed.mutations = [...staged.mutations];
    });
    transaction.userIdentity.deleteMany.mockImplementation(async () => { stage('identities'); });
    transaction.inSiteVote.deleteMany.mockImplementation(async () => { stage('votes'); });
    transaction.bookmark.deleteMany.mockImplementation(async () => { stage('bookmarks'); });
    transaction.userBotInstallation.deleteMany.mockImplementation(async () => { stage('installations'); });
    transaction.developerFollow.deleteMany.mockImplementation(async () => { stage('developer-follows'); });
    transaction.outboundClickEvent.updateMany.mockImplementation(async () => { stage('outbound'); });
    transaction.citationSignal.updateMany.mockImplementation(async () => { stage('citations'); });
    transaction.submission.updateMany.mockImplementation(async ({ where }) => {
      stage(`submission:${where.id}`);
    });
    transaction.appeal.updateMany.mockImplementation(async ({ where }) => {
      stage(`appeal:${where.id}`);
    });
    transaction.user.update.mockImplementation(async ({ data }) => {
      staged.deletedAt = data.deletedAt;
      stage('user');
    });
    transaction.adminAuditLog.create.mockImplementation(async () => {
      stage('audit');
      throw new Error('audit unavailable');
    });
    const { deleteAccount } = await import('@/lib/public-api/account');

    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toThrow(
      'audit unavailable',
    );

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(staged).toEqual({
      deletedAt: now,
      mutations: [
        'identities',
        'votes',
        'bookmarks',
        'installations',
        'developer-follows',
        'outbound',
        'citations',
        'submission:submission-1',
        'submission:submission-2',
        'appeal:appeal-1',
        'user',
        'audit',
      ],
    });
    expect(committed).toEqual({ deletedAt: null, mutations: [] });
  });

  it('uses zeroed IP hashes and unique sentinels rather than original PII', async () => {
    transaction.submission.findMany.mockResolvedValue([
      { id: 'submission-1' },
      { id: 'submission-2' },
    ]);
    const { deleteAccount } = await import('@/lib/public-api/account');
    await deleteAccount({ userId: 'user-1', now });
    const submissions = transaction.submission.updateMany.mock.calls.map(
      ([args]) => args.data.canonicalKey,
    );
    expect(new Set(submissions).size).toBe(2);
    expect(submissions).toEqual([
      'deleted.invalid/submissions/submission-1',
      'deleted.invalid/submissions/submission-2',
    ]);
  });

  it('handles empty submission and appeal lists without mutating missing rows', async () => {
    transaction.submission.findMany.mockResolvedValue([]);
    transaction.appeal.findMany.mockResolvedValue([]);
    const { deleteAccount } = await import('@/lib/public-api/account');

    await deleteAccount({ userId: 'user-1', now });

    expect(transaction.submission.updateMany).not.toHaveBeenCalled();
    expect(transaction.appeal.updateMany).not.toHaveBeenCalled();
    expect(transaction.user.update).toHaveBeenCalledTimes(1);
    expect(transaction.adminAuditLog.create).toHaveBeenCalledTimes(1);
  });

  it('uses the current time when no deletion timestamp is supplied', async () => {
    const { deleteAccount } = await import('@/lib/public-api/account');

    await expect(deleteAccount({ userId: 'user-1' })).resolves.toEqual({
      deletedAt: now.toISOString(),
      signedOut: true,
    });
    expect(transaction.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { deletedAt: now },
    });
  });

  it('propagates database transaction failures without reporting deletion', async () => {
    database.$transaction.mockRejectedValue(new Error('database unavailable'));
    const { deleteAccount } = await import('@/lib/public-api/account');

    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toThrow(
      'database unavailable',
    );
    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.adminAuditLog.create).not.toHaveBeenCalled();
  });
});
