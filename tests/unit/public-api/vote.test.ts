import { beforeEach, describe, expect, it, vi } from 'vitest';

interface VoteRow {
  id: string;
  botId: string;
  userId: string;
  accountWeight: number;
  navSource: string | null;
  createdAt: Date;
  revokedAt: Date | null;
}

interface MetricRow {
  rawUpvotes: number;
  weightedUpvotes: number;
  bookmarks: number;
}

interface BotRow {
  id: string;
  slug: string;
  status: string;
}

const store = vi.hoisted(() => ({
  bots: new Map<string, BotRow>(),
  votes: new Map<string, VoteRow>(),
  metrics: new Map<string, MetricRow>(),
  identities: new Map<string, number[]>(),
  lockQueues: new Map<string, Promise<void>>(),
  heldLocks: new Set<string>(),
  events: [] as string[],
  nextVoteId: 1,
  metricFailure: null as Error | null,
  lockFailure: null as Error | null,
}));

const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  userIdentity: { findMany: vi.fn() },
  inSiteVote: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  },
  inSiteMetricsDaily: {
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { setVote } from '@/lib/public-api/vote';

type TestTransaction = {
  $queryRaw: typeof database.$queryRaw;
  bot: typeof database.bot;
  user: typeof database.user;
  userIdentity: typeof database.userIdentity;
  inSiteVote: typeof database.inSiteVote;
  inSiteMetricsDaily: typeof database.inSiteMetricsDaily;
};

const now = new Date('2026-11-25T12:00:00.000Z');

function voteKey(botId: string, userId: string): string {
  return `${botId}:${userId}`;
}

function metricKey(botId: string, date: Date): string {
  return `${botId}:${date.toISOString().slice(0, 10)}`;
}

function activeVote(overrides: Partial<VoteRow> = {}): VoteRow {
  return {
    id: 'vote-1',
    botId: 'bot-1',
    userId: 'user-1',
    accountWeight: 0.6,
    navSource: 'board',
    createdAt: new Date('2026-11-20T08:00:00.000Z'),
    revokedAt: null,
    ...overrides,
  };
}

function seedVote(vote: VoteRow): void {
  store.votes.set(voteKey(vote.botId, vote.userId), vote);
}

function seedMetric(date: Date, rawUpvotes: number, weightedUpvotes: number): void {
  store.metrics.set(metricKey('bot-1', date), { rawUpvotes, weightedUpvotes, bookmarks: 0 });
}

function hasLock(kind: string, botId: string, userId: string): boolean {
  return [...store.heldLocks].some((namespace) => {
    const parts = namespace.split(':');
    return parts.includes(kind) && parts.includes(botId) && parts.includes(userId);
  });
}

function assertLock(kind: string, botId: string, userId: string): void {
  if (!hasLock(kind, botId, userId)) {
    throw new Error(`${kind} state was accessed before its per-Bot/user lock`);
  }
}

function assertUserLock(kind: string, userId: string): void {
  const locked = [...store.heldLocks].some((namespace) => {
    const parts = namespace.split(':');
    return parts.includes(kind) && parts.includes(userId);
  });
  if (!locked) throw new Error(`${kind} identities were accessed before the interaction lock`);
}

interface VoteFindArgs {
  where: { botId_userId: { botId: string; userId: string } };
}

interface VoteCreateArgs {
  data: VoteRow;
}

interface VoteUpdateArgs extends VoteFindArgs {
  data: Partial<VoteRow>;
}

interface VoteUpdateManyArgs {
  where: { botId: string; userId: string; revokedAt: null };
  data: { revokedAt: Date };
}

interface MetricUpsertArgs {
  where: { botId_date: { botId: string; date: Date } };
  create: { botId: string; date: Date; rawUpvotes: number; weightedUpvotes: number };
  update: {
    rawUpvotes: { increment: number };
    weightedUpvotes: { increment: number };
  };
}

type MetricUpdateManyArgs =
  | {
      where: {
        botId: string;
        date: Date;
        rawUpvotes: { gt: number };
      };
      data: { rawUpvotes: { decrement: number } };
    }
  | {
      where: {
        botId: string;
        date: Date;
        weightedUpvotes: { gte: number };
      };
      data: { weightedUpvotes: { decrement: number } };
    };

beforeEach(() => {
  vi.resetAllMocks();
  store.bots.clear();
  store.votes.clear();
  store.metrics.clear();
  store.identities.clear();
  store.lockQueues.clear();
  store.heldLocks.clear();
  store.events.length = 0;
  store.nextVoteId = 1;
  store.metricFailure = null;
  store.lockFailure = null;
  store.bots.set('example-bot', { id: 'bot-1', slug: 'example-bot', status: 'active' });
  store.identities.set('user-1', [0.2, 0.6]);
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });

  database.bot.findUnique.mockImplementation(async ({ where }: { where: { slug: string } }) => {
    store.events.push(`bot:read:${where.slug}`);
    const bot = store.bots.get(where.slug);
    return bot ? { ...bot } : null;
  });

  database.userIdentity.findMany.mockImplementation(async ({ where }: { where: { userId: string } }) => {
    assertUserLock('vote', where.userId);
    store.events.push(`identity:read:${where.userId}`);
    return (store.identities.get(where.userId) ?? []).map((accountWeight) => ({ accountWeight }));
  });

  database.inSiteVote.findUnique.mockImplementation(async ({ where }: VoteFindArgs) => {
    const { botId, userId } = where.botId_userId;
    assertLock('vote', botId, userId);
    store.events.push(`vote:read:${voteKey(botId, userId)}`);
    const vote = store.votes.get(voteKey(botId, userId));
    return vote ? { ...vote } : null;
  });

  database.inSiteVote.create.mockImplementation(async ({ data }: VoteCreateArgs) => {
    const key = voteKey(data.botId, data.userId);
    assertLock('vote', data.botId, data.userId);
    if (store.votes.has(key)) throw new Error('duplicate vote');
    const vote = { ...data, id: `vote-${store.nextVoteId++}` };
    store.votes.set(key, vote);
    store.events.push(`vote:create:${key}`);
    return { ...vote };
  });

  database.inSiteVote.update.mockImplementation(async ({ where, data }: VoteUpdateArgs) => {
    const { botId, userId } = where.botId_userId;
    assertLock('vote', botId, userId);
    const key = voteKey(botId, userId);
    const existing = store.votes.get(key);
    if (!existing) throw new Error('missing vote');
    const vote = { ...existing, ...data };
    store.votes.set(key, vote);
    store.events.push(`vote:update:${key}`);
    return { ...vote };
  });

  database.inSiteVote.updateMany.mockImplementation(async ({ where, data }: VoteUpdateManyArgs) => {
    const { botId, userId } = where;
    assertLock('vote', botId, userId);
    const key = voteKey(botId, userId);
    const existing = store.votes.get(key);
    if (!existing || existing.revokedAt !== null) return { count: 0 };
    store.votes.set(key, { ...existing, revokedAt: data.revokedAt });
    store.events.push(`vote:revoke:${key}`);
    return { count: 1 };
  });

  database.inSiteVote.count.mockImplementation(async ({ where }: {
    where: { botId: string; revokedAt: null };
  }) => {
    assertLock('vote', where.botId, 'user-1');
    store.events.push(`vote:count:${where.botId}`);
    return [...store.votes.values()].filter(
      (vote) => vote.botId === where.botId && vote.revokedAt === null,
    ).length;
  });

  database.inSiteMetricsDaily.upsert.mockImplementation(async (args: MetricUpsertArgs) => {
    const { botId, date } = args.where.botId_date;
    assertLock('vote', botId, 'user-1');
    if (store.metricFailure) throw store.metricFailure;
    const key = metricKey(botId, date);
    const existing = store.metrics.get(key);
    const metric: MetricRow = {
      rawUpvotes: (existing?.rawUpvotes ?? args.create.rawUpvotes)
        + (existing ? args.update.rawUpvotes.increment : 0),
      weightedUpvotes: (existing?.weightedUpvotes ?? args.create.weightedUpvotes)
        + (existing ? args.update.weightedUpvotes.increment : 0),
      bookmarks: existing?.bookmarks ?? 0,
    };
    store.metrics.set(key, metric);
    store.events.push(`metric:upsert:${key}`);
    return { ...metric };
  });

  database.inSiteMetricsDaily.updateMany.mockImplementation(async (args: MetricUpdateManyArgs) => {
    const { botId, date } = args.where;
    assertLock('vote', botId, 'user-1');
    const key = metricKey(botId, date);
    const existing = store.metrics.get(key);
    if ('rawUpvotes' in args.where) {
      if (!existing || existing.rawUpvotes <= args.where.rawUpvotes.gt) return { count: 0 };
      store.metrics.set(key, {
        ...existing,
        rawUpvotes: existing.rawUpvotes - args.data.rawUpvotes.decrement,
      });
    } else {
      if (!existing || existing.weightedUpvotes < args.where.weightedUpvotes.gte) {
        return { count: 0 };
      }
      store.metrics.set(key, {
        ...existing,
        weightedUpvotes: existing.weightedUpvotes - args.data.weightedUpvotes.decrement,
      });
    }
    store.events.push(`metric:decrement:${key}`);
    return { count: 1 };
  });

  database.$transaction.mockImplementation(async (operation: (tx: TestTransaction) => Promise<unknown>) => {
    const voteSnapshot = new Map(
      [...store.votes].map(([key, vote]) => [key, { ...vote }] as const),
    );
    const metricSnapshot = new Map(
      [...store.metrics].map(([key, metric]) => [key, { ...metric }] as const),
    );
    let acquiredNamespace: string | null = null;
    let releaseLock: (() => void) | undefined;
    let lockQueue: Promise<void> | undefined;
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, value: string) => {
      if (strings.join('?').includes('SELECT id FROM users')) {
        store.events.push(`user-lock:${value}`);
        return [{ id: value }];
      }
      const namespace = value;
      store.events.push(`lock:${namespace}`);
      if (store.lockFailure) throw store.lockFailure;
      const previous = store.lockQueues.get(namespace) ?? Promise.resolve();
      lockQueue = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });
      store.lockQueues.set(namespace, lockQueue);
      await previous;
      acquiredNamespace = namespace;
      store.heldLocks.add(namespace);
      return [];
    });
    const tx: TestTransaction = {
      $queryRaw: queryRaw,
      bot: database.bot,
      user: database.user,
      userIdentity: database.userIdentity,
      inSiteVote: database.inSiteVote,
      inSiteMetricsDaily: database.inSiteMetricsDaily,
    };

    store.events.push('transaction:start');
    try {
      const result = await operation(tx);
      store.events.push('transaction:commit');
      return result;
    } catch (error) {
      store.votes.clear();
      for (const [key, vote] of voteSnapshot) store.votes.set(key, vote);
      store.metrics.clear();
      for (const [key, metric] of metricSnapshot) store.metrics.set(key, metric);
      store.events.push('transaction:rollback');
      throw error;
    } finally {
      if (acquiredNamespace) {
        store.heldLocks.delete(acquiredNamespace);
        releaseLock?.();
        if (lockQueue && store.lockQueues.get(acquiredNamespace) === lockQueue) {
          store.lockQueues.delete(acquiredNamespace);
        }
      }
    }
  });
});

describe('setVote', () => {
  it.each([true, false])('rejects a deleted user before active=%s writes', async (active) => {
    seedVote(activeVote());
    seedMetric(now, 1, 0.6);
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    await expect(setVote({ slug: 'example-bot', userId: 'user-1', active, now }))
      .rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(store.events).toContain('user-lock:user-1');
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.inSiteVote.findUnique).not.toHaveBeenCalled();
    expect(database.inSiteVote.create).not.toHaveBeenCalled();
    expect(database.inSiteVote.updateMany).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.updateMany).not.toHaveBeenCalled();
    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.revokedAt).toBeNull();
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 1, weightedUpvotes: 0.6, bookmarks: 0,
    });
  });

  it('creates a vote with the maximum linked weight and fresh active raw count', async () => {
    store.identities.set('user-1', [0.2, 1.0, 0.6]);
    seedVote(activeVote({ id: 'other-vote', userId: 'user-2', accountWeight: 0.2 }));
    seedVote(activeVote({ id: 'revoked-vote', userId: 'user-3', revokedAt: now }));
    seedMetric(now, 40, 4.4);

    const result = await setVote({
      slug: 'example-bot',
      userId: 'user-1',
      active: true,
      navSource: 'search',
      now,
    });

    expect(result).toEqual({ botId: 'bot-1', active: true, rawUpvotes: 2 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))).toEqual({
      id: 'vote-1',
      botId: 'bot-1',
      userId: 'user-1',
      accountWeight: 1.0,
      navSource: 'search',
      createdAt: now,
      revokedAt: null,
    });
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 41,
      weightedUpvotes: 5.4,
      bookmarks: 0,
    });
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledWith({
      where: { botId_date: { botId: 'bot-1', date: new Date('2026-11-25T00:00:00.000Z') } },
      create: {
        botId: 'bot-1',
        date: new Date('2026-11-25T00:00:00.000Z'),
        rawUpvotes: 1,
        weightedUpvotes: 1.0,
      },
      update: {
        rawUpvotes: { increment: 1 },
        weightedUpvotes: { increment: 1.0 },
      },
    });
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('updates only navSource for an already active vote without counting again', async () => {
    const original = activeVote();
    seedVote(original);
    seedMetric(now, 7, 0.6);

    const result = await setVote({
      slug: 'example-bot', userId: 'user-1', active: true, navSource: 'detail', now,
    });

    expect(result).toEqual({ botId: 'bot-1', active: true, rawUpvotes: 1 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))).toEqual({
      ...original,
      navSource: 'detail',
    });
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 7,
      weightedUpvotes: 0.6,
      bookmarks: 0,
    });
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(database.userIdentity.findMany).not.toHaveBeenCalled();
  });

  it('clears navSource when an already active vote omits it', async () => {
    seedVote(activeVote({ navSource: 'filter' }));

    await setVote({ slug: 'example-bot', userId: 'user-1', active: true, now });

    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.navSource).toBeNull();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('restores a revoked vote with refreshed maximum weight, source, and time', async () => {
    seedVote(activeVote({
      accountWeight: 0.2,
      navSource: 'external',
      createdAt: new Date('2026-11-01T08:00:00.000Z'),
      revokedAt: new Date('2026-11-10T08:00:00.000Z'),
    }));
    store.identities.set('user-1', [0.6, 1.0]);
    seedMetric(now, 3, 0.2);

    const result = await setVote({
      slug: 'example-bot', userId: 'user-1', active: true, navSource: 'board', now,
    });

    expect(result).toEqual({ botId: 'bot-1', active: true, rawUpvotes: 1 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))).toEqual({
      id: 'vote-1',
      botId: 'bot-1',
      userId: 'user-1',
      accountWeight: 1.0,
      navSource: 'board',
      createdAt: now,
      revokedAt: null,
    });
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 4,
      weightedUpvotes: 1.2,
      bookmarks: 0,
    });
  });

  it('revokes an active vote and decrements metrics exactly once across repeated requests', async () => {
    const original = activeVote({ createdAt: now });
    seedVote(original);
    seedVote(activeVote({ id: 'other-vote', userId: 'user-2', accountWeight: 0.2 }));
    seedMetric(now, 8, 1.4);

    const first = await setVote({ slug: 'example-bot', userId: 'user-1', active: false, now });
    const second = await setVote({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(first).toEqual({ botId: 'bot-1', active: false, rawUpvotes: 1 });
    expect(second).toEqual(first);
    expect(store.votes.get(voteKey('bot-1', 'user-1'))).toEqual({ ...original, revokedAt: now });
    const metric = store.metrics.get(metricKey('bot-1', now));
    expect(metric).toMatchObject({ rawUpvotes: 7, bookmarks: 0 });
    expect(metric?.weightedUpvotes).toBeCloseTo(0.8);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledTimes(2);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        botId: 'bot-1',
        date: new Date('2026-11-25T00:00:00.000Z'),
        rawUpvotes: { gt: 0 },
      },
      data: { rawUpvotes: { decrement: 1 } },
    });
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        botId: 'bot-1',
        date: new Date('2026-11-25T00:00:00.000Z'),
        weightedUpvotes: { gte: 0.6 },
      },
      data: { weightedUpvotes: { decrement: 0.6 } },
    });
  });

  it('decrements the original UTC day while preserving an underfunded weighted total', async () => {
    const originalDay = new Date('2026-11-24T00:00:00.000Z');
    seedVote(activeVote({
      accountWeight: 1.0,
      createdAt: new Date('2026-11-24T08:00:00.000Z'),
    }));
    seedVote(activeVote({
      id: 'other-vote',
      userId: 'user-2',
      accountWeight: 0.2,
      createdAt: now,
    }));
    seedMetric(originalDay, 1, 0.2);
    seedMetric(now, 2, 0.3);

    const result = await setVote({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false, rawUpvotes: 1 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.revokedAt).toEqual(now);
    expect(store.metrics.get(metricKey('bot-1', originalDay))).toEqual({
      rawUpvotes: 0,
      weightedUpvotes: 0.2,
      bookmarks: 0,
    });
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 2,
      weightedUpvotes: 0.3,
      bookmarks: 0,
    });
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        botId: 'bot-1',
        date: originalDay,
        rawUpvotes: { gt: 0 },
      },
      data: { rawUpvotes: { decrement: 1 } },
    });
  });

  it.each([
    { label: 'absent', vote: null },
    { label: 'already revoked', vote: activeVote({ revokedAt: new Date('2026-11-24T08:00:00.000Z') }) },
  ])('treats active=false for an $label vote as a no-op', async ({ vote }) => {
    if (vote) seedVote(vote);
    seedVote(activeVote({ id: 'other-vote', userId: 'user-2', accountWeight: 0.2 }));
    seedMetric(now, 5, 0.8);

    const result = await setVote({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false, rawUpvotes: 1 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))).toEqual(vote ?? undefined);
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 5,
      weightedUpvotes: 0.8,
      bookmarks: 0,
    });
    expect(database.inSiteVote.create).not.toHaveBeenCalled();
    expect(database.inSiteVote.update).not.toHaveBeenCalled();
    expect(database.inSiteVote.updateMany).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.updateMany).not.toHaveBeenCalled();
  });

  it('does not create or negative a missing daily aggregate during revocation', async () => {
    seedVote(activeVote());

    const result = await setVote({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false, rawUpvotes: 0 });
    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.revokedAt).toEqual(now);
    expect(store.metrics.has(metricKey('bot-1', now))).toBe(false);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledTimes(1);
  });

  it('uses the UTC metric date even when the supplied local date is previous-day', async () => {
    const localNow = new Date('2026-11-25T23:30:00.000-02:00');

    await setVote({
      slug: 'example-bot', userId: 'user-1', active: true, navSource: 'board', now: localNow,
    });

    expect(store.metrics.has(metricKey('bot-1', new Date('2026-11-26T00:00:00.000Z')))).toBe(true);
    expect(store.metrics.has(metricKey('bot-1', new Date('2026-11-25T00:00:00.000Z')))).toBe(false);
    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.createdAt).toEqual(localNow);
  });

  it('uses zero weight when the user has no linked identities', async () => {
    store.identities.set('user-1', []);

    const result = await setVote({ slug: 'example-bot', userId: 'user-1', active: true, now });

    expect(result.active).toBe(true);
    expect(store.votes.get(voteKey('bot-1', 'user-1'))?.accountWeight).toBe(0);
    expect(store.metrics.get(metricKey('bot-1', now))?.weightedUpvotes).toBe(0);
  });

  it('returns not_found for a missing bot without acquiring an interaction lock or mutating state', async () => {
    store.bots.delete('example-bot');

    await expect(setVote({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });

    expect(store.votes.size).toBe(0);
    expect(store.metrics.size).toBe(0);
    expect(store.events.some((event) => event.startsWith('lock:'))).toBe(false);
  });

  it.each(['pending', 'archived', 'rejected', 'taken_down'])(
    'returns not_found for a %s bot without mutating interaction state',
    async (status) => {
      store.bots.set('example-bot', { id: 'bot-1', slug: 'example-bot', status });

      await expect(setVote({ slug: 'example-bot', userId: 'user-1', active: true, now }))
        .rejects.toMatchObject({ code: 'not_found', status: 404 });

      expect(store.votes.size).toBe(0);
      expect(store.metrics.size).toBe(0);
      expect(database.inSiteVote.findUnique).not.toHaveBeenCalled();
    },
  );

  it('rolls back the vote and metrics when a transaction write fails', async () => {
    seedMetric(now, 2, 0.2);
    const failure = new Error('metric write failed');
    store.metricFailure = failure;

    await expect(setVote({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toBe(failure);

    expect(store.votes.size).toBe(0);
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 2,
      weightedUpvotes: 0.2,
      bookmarks: 0,
    });
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
  });

  it('serializes concurrent repeated requests so only one create and increment commits', async () => {
    const results = await Promise.all([
      setVote({ slug: 'example-bot', userId: 'user-1', active: true, navSource: 'board', now }),
      setVote({ slug: 'example-bot', userId: 'user-1', active: true, navSource: 'detail', now }),
    ]);

    expect(results).toEqual([
      { botId: 'bot-1', active: true, rawUpvotes: 1 },
      { botId: 'bot-1', active: true, rawUpvotes: 1 },
    ]);
    expect(store.votes.size).toBe(1);
    expect(store.metrics.get(metricKey('bot-1', now))).toEqual({
      rawUpvotes: 1,
      weightedUpvotes: 0.6,
      bookmarks: 0,
    });
    expect(database.inSiteVote.create).toHaveBeenCalledTimes(1);
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledTimes(1);
    expect(store.events.findIndex((event) => event.startsWith('lock:'))).toBeLessThan(
      store.events.findIndex((event) => event.startsWith('vote:read:')),
    );
    expect(store.heldLocks.size).toBe(0);
  });

  it('does not read or mutate vote state when advisory locking fails', async () => {
    const failure = new Error('lock unavailable');
    store.lockFailure = failure;

    await expect(setVote({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toBe(failure);

    expect(database.inSiteVote.findUnique).not.toHaveBeenCalled();
    expect(database.inSiteVote.create).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(store.events).toContain('transaction:rollback');
  });
});
