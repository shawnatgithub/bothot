import { beforeEach, describe, expect, it, vi } from 'vitest';

interface SubmissionRow {
  id: string;
  submittedUrl: string;
  canonicalKey: string;
  submitterUserId: string;
  isTeamMember: boolean;
  reason: string | null;
  citationUrls: string[];
  status: 'pending' | 'approved' | 'rejected' | 'duplicate';
  rejectReason: string | null;
  botId: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

interface BotRow {
  canonicalKey: string;
  slug: string;
  rawStorageKey: string;
  privateConfig: string;
}

const store = vi.hoisted(() => ({
  bots: new Map<string, BotRow>(),
  submissions: new Map<string, SubmissionRow>(),
  lockQueues: new Map<string, Promise<void>>(),
  heldLocks: new Set<string>(),
  events: [] as string[],
  nextSubmissionId: 1,
  lastCreateId: null as string | null,
  createFailure: null as Error | null,
  lockFailure: null as Error | null,
}));

const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  submission: {
    count: vi.fn(),
    create: vi.fn(),
    findMany: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

const boundary = vi.hoisted(() => ({ loadPublicApiConfig: vi.fn() }));

vi.mock('@/lib/db', () => ({ prisma: database }));
vi.mock('@/lib/public-api/config', () => ({
  loadPublicApiConfig: boundary.loadPublicApiConfig,
}));

import { createSubmission, listSubmissions, normalizeSubmissionUrl } from '@/lib/public-api/submission';

type TestTransaction = {
  $queryRaw: typeof database.$queryRaw;
  bot: typeof database.bot;
  user: typeof database.user;
  submission: typeof database.submission;
};

interface SubmissionCreateArgs {
  data: {
    submittedUrl: string;
    canonicalKey: string;
    submitterUserId: string;
    isTeamMember: boolean;
    reason: string | null;
    citationUrls: string[];
    status: 'pending';
    createdAt: Date;
  };
}

interface SubmissionCountArgs {
  where: {
    submitterUserId: string;
    createdAt?: { gte: Date; lt: Date };
  };
}

interface SubmissionFindManyArgs {
  where: { submitterUserId: string };
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }];
  skip: number;
  take: number;
}

const now = new Date('2026-11-25T12:00:00.000Z');

function seedBot(canonicalKey: string, slug: string): void {
  store.bots.set(canonicalKey, {
    canonicalKey,
    slug,
    rawStorageKey: `raw/${slug}/version-1`,
    privateConfig: `private-config-${slug}`,
  });
}

function submissionRow(
  id: string,
  submitterUserId: string,
  createdAt: Date,
  overrides: Partial<SubmissionRow> = {},
): SubmissionRow {
  return {
    id,
    submittedUrl: `https://x.ai/bot/${id}`,
    canonicalKey: `x.ai/bot/${id}`,
    submitterUserId,
    isTeamMember: false,
    reason: `reason-${id}`,
    citationUrls: [`https://example.test/${id}`],
    status: 'pending',
    rejectReason: null,
    botId: null,
    createdAt,
    reviewedAt: null,
    reviewedById: null,
    ...overrides,
  };
}

function seedSubmission(row: SubmissionRow): void {
  store.submissions.set(row.id, row);
}

function hasUserDayLock(userId: string, dateKey: string): boolean {
  return store.heldLocks.has(`submission:${userId}:${dateKey}`);
}

function assertUserDayLock(userId: string, date: Date): void {
  const dateKey = date.toISOString().slice(0, 10);
  if (!hasUserDayLock(userId, dateKey)) {
    throw new Error(`submission state was accessed before the user/day lock for ${dateKey}`);
  }
}

function assertUrlLock(canonicalKey: string): void {
  if (!store.heldLocks.has(`submission-url:${canonicalKey}`)) {
    throw new Error('submission state was accessed before its canonical URL lock');
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  store.bots.clear();
  store.submissions.clear();
  store.lockQueues.clear();
  store.heldLocks.clear();
  store.events.length = 0;
  store.nextSubmissionId = 1;
  store.lastCreateId = null;
  store.createFailure = null;
  store.lockFailure = null;
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
  boundary.loadPublicApiConfig.mockResolvedValue({
    searchRatePerMinute: 60,
    voteRatePerMinute: 10,
    submissionDailyLimit: 2,
  });

  database.bot.findUnique.mockImplementation(async ({ where }: { where: { canonicalKey: string } }) => {
    assertUrlLock(where.canonicalKey);
    store.events.push(`bot:read:${where.canonicalKey}`);
    const bot = store.bots.get(where.canonicalKey);
    return bot ? { ...bot } : null;
  });

  database.submission.count.mockImplementation(async ({ where }: SubmissionCountArgs) => {
    store.events.push(`submission:count:${where.submitterUserId}`);
    if (!where.createdAt) {
      return [...store.submissions.values()].filter(
        (row) => row.submitterUserId === where.submitterUserId,
      ).length;
    }
    assertUserDayLock(where.submitterUserId, where.createdAt.gte);
    const { gte, lt } = where.createdAt;
    return [...store.submissions.values()].filter((row) => (
      row.submitterUserId === where.submitterUserId
      && row.createdAt >= gte
      && row.createdAt < lt
    )).length;
  });

  database.submission.create.mockImplementation(async ({ data }: SubmissionCreateArgs) => {
    assertUserDayLock(data.submitterUserId, data.createdAt);
    assertUrlLock(data.canonicalKey);
    const id = `submission-${store.nextSubmissionId++}`;
    store.lastCreateId = id;
    const row: SubmissionRow = {
      ...data,
      id,
      citationUrls: [...data.citationUrls],
      rejectReason: null,
      botId: null,
      reviewedAt: null,
      reviewedById: null,
    };
    store.submissions.set(id, row);
    store.events.push(`submission:create:${id}`);
    if (store.createFailure) throw store.createFailure;
    return { ...row };
  });

  database.submission.findMany.mockImplementation(async (args: SubmissionFindManyArgs) => {
    const rows = [...store.submissions.values()]
      .filter((row) => row.submitterUserId === args.where.submitterUserId)
      .sort((a, b) => (
        b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id)
      ))
      .slice(args.skip, args.skip + args.take);
    return rows.map((row) => ({
      ...row,
      bot: row.botId ? { slug: store.bots.get(row.canonicalKey)?.slug ?? 'missing-bot' } : null,
    }));
  });

  database.$transaction.mockImplementation(async (operation: (tx: TestTransaction) => Promise<unknown>) => {
    const createdIds = new Set<string>();
    const acquired: Array<{ namespace: string; release: () => void; queue: Promise<void> }> = [];
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, value: string) => {
      if (strings.join('?').includes('SELECT id FROM users')) {
        store.events.push(`user-lock:${value}`);
        return [{ id: value }];
      }
      const namespace = value;
      store.events.push(`lock:${namespace}`);
      if (store.lockFailure) throw store.lockFailure;
      const previous = store.lockQueues.get(namespace) ?? Promise.resolve();
      let release!: () => void;
      const queue = new Promise<void>((resolve) => { release = resolve; });
      store.lockQueues.set(namespace, queue);
      await previous;
      store.heldLocks.add(namespace);
      acquired.push({ namespace, release, queue });
      return [];
    });
    const create = vi.fn(async (args: SubmissionCreateArgs) => {
      try {
        return await database.submission.create(args);
      } catch (error) {
        if (store.lastCreateId) createdIds.add(store.lastCreateId);
        throw error;
      }
    });
    const tx: TestTransaction = {
      $queryRaw: queryRaw,
      bot: database.bot,
      user: database.user,
      submission: {
        count: database.submission.count,
        create,
        findMany: database.submission.findMany,
      },
    };

    store.events.push('transaction:start');
    try {
      const result = await operation(tx);
      store.events.push('transaction:commit');
      return result;
    } catch (error) {
      for (const id of createdIds) store.submissions.delete(id);
      store.events.push('transaction:rollback');
      throw error;
    } finally {
      for (const { namespace, release, queue } of acquired) {
        store.heldLocks.delete(namespace);
        release();
        if (store.lockQueues.get(namespace) === queue) store.lockQueues.delete(namespace);
      }
    }
  });
});

describe('normalizeSubmissionUrl', () => {
  it('normalizes www and http input to canonical https x.ai bot URL', () => {
    expect(normalizeSubmissionUrl('http://www.x.ai/bot/example/?utm_source=test#top')).toEqual({
      officialUrl: 'https://x.ai/bot/example',
      canonicalKey: 'x.ai/bot/example',
    });
  });

  it.each([
    [' HTTPS://WWW.X.AI/bot/Example///?q=1#top ', 'https://x.ai/bot/Example', 'x.ai/bot/Example'],
    ['http://x.ai:80/bot/example', 'https://x.ai/bot/example', 'x.ai/bot/example'],
    ['https://x.ai:443/bot/example/', 'https://x.ai/bot/example', 'x.ai/bot/example'],
  ])('canonicalizes scheme, host, port, and trailing separators for %s', (input, officialUrl, canonicalKey) => {
    expect(normalizeSubmissionUrl(input)).toEqual({ officialUrl, canonicalKey });
  });

  it.each([
    'not-a-url',
    'https://x.ai.evil.test/bot/example',
    'https://www.x.ai.evil.test/bot/example',
    'https://x.ai/grok/example',
    'https://x.ai/bot/',
    'https://x.ai/bot//example',
    'https://x.ai/bot/example/nested',
    'https://user:pass@x.ai/bot/example',
    'https://x.ai:444/bot/example',
    'ftp://x.ai/bot/example',
  ])('rejects lookalike hosts, unsafe URLs, and non-single-segment Bot paths: %s', (input) => {
    expect(() => normalizeSubmissionUrl(input)).toThrow();
  });
});

describe('createSubmission', () => {
  it('rejects a deleted user before acquiring submission locks or writing', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    await expect(createSubmission({
      userId: 'user-1', role: 'user', payload: { url: 'https://x.ai/bot/new-bot' }, now,
    })).rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(store.events).toContain('user-lock:user-1');
    expect(store.events.filter((event) => event.startsWith('lock:'))).toEqual([]);
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.submission.count).not.toHaveBeenCalled();
    expect(database.submission.create).not.toHaveBeenCalled();
    expect(store.submissions.size).toBe(0);
    expect(store.heldLocks.size).toBe(0);
  });

  it('returns duplicate without counting or creating when the canonical Bot exists', async () => {
    seedBot('x.ai/bot/existing', 'existing-bot');
    seedSubmission(submissionRow('today-1', 'user-1', now));
    seedSubmission(submissionRow('today-2', 'user-1', new Date('2026-11-25T13:00:00Z')));

    const result = await createSubmission({
      userId: 'user-1',
      role: 'user',
      payload: { url: 'https://www.x.ai/bot/existing/?utm_source=test#top' },
      now,
    });

    expect(result).toMatchObject({ result: 'duplicate', existingBotSlug: 'existing-bot' });
    expect(JSON.stringify(result)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|privateConfig/);
    expect(database.submission.create).not.toHaveBeenCalled();
    expect(database.submission.count).not.toHaveBeenCalled();
    expect(store.events.filter((event) => event.startsWith('lock:'))).toEqual([
      'lock:submission:user-1:2026-11-25',
      'lock:submission-url:x.ai/bot/existing',
    ]);
    expect(store.events.indexOf('lock:submission-url:x.ai/bot/existing')).toBeLessThan(
      store.events.indexOf('bot:read:x.ai/bot/existing'),
    );
  });

  it('creates a pending submission with normalized fields below the configured limit', async () => {
    seedSubmission(submissionRow('today-1', 'user-1', new Date('2026-11-25T11:00:00Z')));

    const result = await createSubmission({
      userId: 'user-1',
      role: 'user',
      payload: {
        url: 'http://www.x.ai/bot/new-bot/?utm_source=test#top',
        reason: 'Missing from the board',
        citationUrls: ['https://example.test/citation'],
      },
      now,
    });

    expect(result).toMatchObject({ result: 'accepted', submissionId: 'submission-1' });
    expect(store.submissions.get('submission-1')).toEqual({
      id: 'submission-1',
      submittedUrl: 'https://x.ai/bot/new-bot',
      canonicalKey: 'x.ai/bot/new-bot',
      submitterUserId: 'user-1',
      isTeamMember: false,
      reason: 'Missing from the board',
      citationUrls: ['https://example.test/citation'],
      status: 'pending',
      rejectReason: null,
      botId: null,
      createdAt: now,
      reviewedAt: null,
      reviewedById: null,
    });
    expect(database.submission.create).toHaveBeenCalledWith({
      data: {
        submittedUrl: 'https://x.ai/bot/new-bot',
        canonicalKey: 'x.ai/bot/new-bot',
        submitterUserId: 'user-1',
        isTeamMember: false,
        reason: 'Missing from the board',
        citationUrls: ['https://example.test/citation'],
        status: 'pending',
        createdAt: now,
      },
      select: { id: true },
    });
    expect(store.events.filter((event) => event.startsWith('lock:'))).toEqual([
      'lock:submission:user-1:2026-11-25',
      'lock:submission-url:x.ai/bot/new-bot',
    ]);
    expect(store.events.indexOf('lock:submission-url:x.ai/bot/new-bot')).toBeLessThan(
      store.events.indexOf('bot:read:x.ai/bot/new-bot'),
    );
    expect(store.events.indexOf('bot:read:x.ai/bot/new-bot')).toBeLessThan(
      store.events.indexOf('submission:count:user-1'),
    );
    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(store.heldLocks.size).toBe(0);
  });

  it.each(['ops', 'reviewer', 'admin'] as const)('marks the %s role as a team member', async (role) => {
    await createSubmission({
      userId: 'user-1', role, payload: { url: 'https://x.ai/bot/new-bot' }, now,
    });

    expect(store.submissions.get('submission-1')).toMatchObject({
      isTeamMember: true,
      reason: null,
      citationUrls: [],
    });
  });

  it('counts only the user UTC day and returns 429 at the configured limit', async () => {
    const localNow = new Date('2026-11-25T23:30:00.000-02:00');
    seedSubmission(submissionRow('before-day', 'user-1', new Date('2026-11-25T23:59:59.999Z')));
    seedSubmission(submissionRow('in-day-1', 'user-1', new Date('2026-11-26T00:00:00.000Z')));
    seedSubmission(submissionRow('in-day-2', 'user-1', new Date('2026-11-26T23:59:59.999Z')));
    seedSubmission(submissionRow('next-day', 'user-1', new Date('2026-11-27T00:00:00.000Z')));
    seedSubmission(submissionRow('other-user', 'user-2', new Date('2026-11-26T12:00:00.000Z')));

    await expect(createSubmission({
      userId: 'user-1',
      role: 'user',
      payload: { url: 'https://x.ai/bot/new-bot' },
      now: localNow,
    })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });

    expect(database.submission.count).toHaveBeenCalledWith({
      where: {
        submitterUserId: 'user-1',
        createdAt: {
          gte: new Date('2026-11-26T00:00:00.000Z'),
          lt: new Date('2026-11-27T00:00:00.000Z'),
        },
      },
    });
    expect(database.submission.create).not.toHaveBeenCalled();
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
  });

  it('uses the configured daily limit rather than a hard-coded default', async () => {
    boundary.loadPublicApiConfig.mockResolvedValue({
      searchRatePerMinute: 60,
      voteRatePerMinute: 10,
      submissionDailyLimit: 1,
    });
    seedSubmission(submissionRow('today-1', 'user-1', now));

    await expect(createSubmission({
      userId: 'user-1', role: 'user', payload: { url: 'https://x.ai/bot/new-bot' }, now,
    })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });

    expect(database.submission.create).not.toHaveBeenCalled();
  });

  it('serializes concurrent daily submissions so the configured limit cannot be exceeded', async () => {
    const results = await Promise.allSettled(['bot-a', 'bot-b', 'bot-c'].map((slug) => (
      createSubmission({
        userId: 'user-1',
        role: 'user',
        payload: { url: `https://x.ai/bot/${slug}` },
        now,
      })
    )));

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect(results[2]).toMatchObject({
      status: 'rejected',
      reason: { code: 'rate_limited', status: 429 },
    });
    expect(store.submissions.size).toBe(2);
    expect(database.submission.create).toHaveBeenCalledTimes(2);
    expect(store.heldLocks.size).toBe(0);
    expect(store.lockQueues.size).toBe(0);
  });

  it('does not read or mutate submission state when advisory locking fails', async () => {
    const failure = new Error('lock unavailable');
    store.lockFailure = failure;

    await expect(createSubmission({
      userId: 'user-1', role: 'user', payload: { url: 'https://x.ai/bot/new-bot' }, now,
    })).rejects.toBe(failure);

    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.submission.count).not.toHaveBeenCalled();
    expect(database.submission.create).not.toHaveBeenCalled();
    expect(store.events).toContain('transaction:rollback');
  });

  it('rolls back a failed creation and releases every acquired lock', async () => {
    const failure = new Error('submission write failed');
    store.createFailure = failure;

    await expect(createSubmission({
      userId: 'user-1', role: 'user', payload: { url: 'https://x.ai/bot/new-bot' }, now,
    })).rejects.toBe(failure);

    expect(store.submissions.size).toBe(0);
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
    expect(store.lockQueues.size).toBe(0);
  });
});

describe('listSubmissions', () => {
  it('returns only the current user rows ordered by creation time then id descending', async () => {
    seedSubmission(submissionRow('submission-a', 'user-1', now));
    seedSubmission(submissionRow('submission-z', 'user-1', now));
    seedSubmission(submissionRow('submission-old', 'user-1', new Date('2026-11-24T12:00:00Z')));
    seedSubmission(submissionRow('submission-other', 'user-2', new Date('2026-11-26T12:00:00Z')));

    const firstPage = await listSubmissions({ userId: 'user-1', page: 1, pageSize: 2 });
    const secondPage = await listSubmissions({ userId: 'user-1', page: 2, pageSize: 2 });

    expect(firstPage.items.map((item) => item.id)).toEqual(['submission-z', 'submission-a']);
    expect(firstPage).toMatchObject({ total: 3, hasMore: true });
    expect(secondPage.items.map((item) => item.id)).toEqual(['submission-old']);
    expect(secondPage).toMatchObject({ total: 3, hasMore: false });
    expect(database.submission.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { submitterUserId: 'user-1' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 2,
    }));
    expect(database.submission.count).toHaveBeenCalledWith({
      where: { submitterUserId: 'user-1' },
    });
  });

  it('maps approved Bot slugs and nullable review fields without exposing private columns', async () => {
    seedBot('x.ai/bot/approved', 'approved-bot');
    seedSubmission(submissionRow('approved', 'user-1', now, {
      canonicalKey: 'x.ai/bot/approved',
      submittedUrl: 'https://x.ai/bot/approved',
      status: 'approved',
      botId: 'bot-1',
      reviewedAt: new Date('2026-11-25T13:00:00Z'),
      reviewedById: 'reviewer-1',
      rejectReason: 'private-review-note',
    }));
    seedSubmission(submissionRow('pending', 'user-1', new Date('2026-11-24T12:00:00Z')));

    const result = await listSubmissions({ userId: 'user-1', page: 1, pageSize: 10 });

    expect(result.items).toEqual([
      {
        id: 'approved',
        submittedUrl: 'https://x.ai/bot/approved',
        status: 'approved',
        createdAt: '2026-11-25T12:00:00.000Z',
        reviewedAt: '2026-11-25T13:00:00.000Z',
        botSlug: 'approved-bot',
      },
      {
        id: 'pending',
        submittedUrl: 'https://x.ai/bot/pending',
        status: 'pending',
        createdAt: '2026-11-24T12:00:00.000Z',
        reviewedAt: null,
        botSlug: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /canonicalKey|submitterUserId|isTeamMember|citationUrls|rejectReason|reviewedById|private-review-note|rawStorageKey|raw_storage_key|raw\/|privateConfig/,
    );
    expect(JSON.stringify(database.submission.findMany.mock.calls)).not.toMatch(
      /rawStorageKey|raw_storage_key|privateConfig|rejectReason|reviewedById/,
    );
  });

  it('returns an empty page for a user with no submissions', async () => {
    seedSubmission(submissionRow('other', 'user-2', now));

    await expect(listSubmissions({ userId: 'user-1', page: 1, pageSize: 50 })).resolves.toEqual({
      items: [], total: 0, hasMore: false,
    });
  });
});
