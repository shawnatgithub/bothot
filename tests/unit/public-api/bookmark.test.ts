import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface BookmarkRow {
  userId: string;
  botId: string;
  createdAt: Date;
}

interface ReportRow {
  id: string;
  status: string;
  isCurrent: boolean;
  safetyLevel: string;
}

interface BotRow {
  id: string;
  slug: string;
  name: string;
  officialUrl: string;
  status: string;
  summaryEn: string;
  summaryZh: string | null;
  summaryZhProofread: boolean;
  reports: ReportRow[];
  rawStorageKey: string;
  privateConfig: string;
}

interface MetricRow {
  rawUpvotes: number;
  weightedUpvotes: number;
  bookmarks: number;
}

interface RankingRow {
  snapshotDate: Date;
  revision: number;
  boardType: string;
  categoryKey: string;
  botId: string;
  rank: number | null;
  safetyLevel: string;
}

const store = vi.hoisted(() => ({
  bots: new Map<string, BotRow>(),
  bookmarks: new Map<string, BookmarkRow>(),
  metrics: new Map<string, MetricRow>(),
  revisions: new Map<string, number[]>(),
  rankings: [] as RankingRow[],
  lockQueues: new Map<string, Promise<void>>(),
  heldLocks: new Set<string>(),
  events: [] as string[],
  metricFailure: null as Error | null,
  lockFailure: null as Error | null,
}));

const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  bookmark: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  inSiteMetricsDaily: {
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { listBookmarks, setBookmark } from '@/lib/public-api/bookmark';

type TestTransaction = {
  $queryRaw: typeof database.$queryRaw;
  bot: typeof database.bot;
  user: typeof database.user;
  bookmark: typeof database.bookmark;
  inSiteMetricsDaily: typeof database.inSiteMetricsDaily;
};

const now = new Date('2026-11-25T12:00:00.000Z');

function bookmarkKey(userId: string, botId: string): string {
  return `${userId}:${botId}`;
}

function metricKey(botId: string, date: Date): string {
  return `${botId}:${date.toISOString().slice(0, 10)}`;
}

function reportRow(overrides: Partial<ReportRow> = {}): ReportRow {
  return {
    id: 'report-1',
    status: 'published',
    isCurrent: true,
    safetyLevel: 'yellow',
    ...overrides,
  };
}

function botRow(id: string, overrides: Partial<BotRow> = {}): BotRow {
  return {
    id,
    slug: id,
    name: `Bot ${id}`,
    officialUrl: `https://x.ai/bot/${id}`,
    status: 'active',
    summaryEn: `English ${id}`,
    summaryZh: `中文 ${id}`,
    summaryZhProofread: true,
    reports: [reportRow()],
    rawStorageKey: `raw/${id}/version-1`,
    privateConfig: `private-config-${id}`,
    ...overrides,
  };
}

function seedBookmark(userId: string, botId: string, createdAt: Date): void {
  store.bookmarks.set(bookmarkKey(userId, botId), { userId, botId, createdAt });
}

function seedMetric(date: Date, bookmarks: number): void {
  store.metrics.set(metricKey('bot-1', date), {
    rawUpvotes: 0,
    weightedUpvotes: 0,
    bookmarks,
  });
}

function hasLock(botId: string, userId: string): boolean {
  return [...store.heldLocks].some((namespace) => {
    const parts = namespace.split(':');
    return parts.includes('bookmark') && parts.includes(botId) && parts.includes(userId);
  });
}

function assertLock(botId: string, userId: string): void {
  if (!hasLock(botId, userId)) {
    throw new Error('bookmark state was accessed before its per-Bot/user lock');
  }
}

function assertBotLock(botId: string): void {
  const locked = [...store.heldLocks].some((namespace) => {
    const parts = namespace.split(':');
    return parts.includes('bookmark') && parts.includes(botId);
  });
  if (!locked) throw new Error('bookmark metrics were accessed before the interaction lock');
}

interface BookmarkWhere {
  userId: string;
  bot: {
    status: { in: string[] };
    reports: { some: { status: string; isCurrent: boolean } };
  };
}

interface BookmarkFindManyArgs {
  where: BookmarkWhere;
  orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }];
  skip: number;
  take: number;
}

interface BookmarkUniqueArgs {
  where: { userId_botId: { userId: string; botId: string } };
}

interface BookmarkDeleteManyArgs {
  where: { userId: string; botId: string };
}

interface BookmarkUpsertArgs {
  where: BookmarkUniqueArgs['where'];
  create: BookmarkRow;
  update: Record<string, never>;
}

interface MetricUpsertArgs {
  where: { botId_date: { botId: string; date: Date } };
  create: { botId: string; date: Date; bookmarks: number };
  update: { bookmarks: { increment: number } };
}

interface MetricUpdateManyArgs {
  where: {
    botId: string;
    date: Date;
    bookmarks: { gt: number };
  };
  data: { bookmarks: { decrement: number } };
}

function matchesPublicBookmark(bookmark: BookmarkRow, where: BookmarkWhere): boolean {
  if (bookmark.userId !== where.userId) return false;
  const bot = store.bots.get(bookmark.botId);
  if (!bot || !where.bot.status.in.includes(bot.status)) return false;
  return bot.reports.some((report) => (
    report.status === where.bot.reports.some.status && report.isCurrent === where.bot.reports.some.isCurrent
  ));
}

function selectedBot(bot: BotRow): BotRow {
  const currentReport = bot.reports.find((report) => report.status === 'published' && report.isCurrent);
  return {
    ...bot,
    reports: currentReport ? [{ ...currentReport }] : [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  store.bots.clear();
  store.bookmarks.clear();
  store.metrics.clear();
  store.revisions.clear();
  store.rankings.length = 0;
  store.lockQueues.clear();
  store.heldLocks.clear();
  store.events.length = 0;
  store.metricFailure = null;
  store.lockFailure = null;
  store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot' }));
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });

  database.bot.findUnique.mockImplementation(async ({ where }: { where: { slug: string } }) => {
    store.events.push(`bot:read:${where.slug}`);
    const bot = [...store.bots.values()].find((candidate) => candidate.slug === where.slug);
    return bot ? { id: bot.id, status: bot.status } : null;
  });

  database.bookmark.findUnique.mockImplementation(async ({ where }: BookmarkUniqueArgs) => {
    const { userId, botId } = where.userId_botId;
    assertLock(botId, userId);
    store.events.push(`bookmark:read:${bookmarkKey(userId, botId)}`);
    const bookmark = store.bookmarks.get(bookmarkKey(userId, botId));
    return bookmark ? { ...bookmark } : null;
  });

  database.bookmark.create.mockImplementation(async ({ data }: { data: BookmarkRow }) => {
    assertLock(data.botId, data.userId);
    const key = bookmarkKey(data.userId, data.botId);
    if (store.bookmarks.has(key)) throw new Error('duplicate bookmark');
    const bookmark = { ...data };
    store.bookmarks.set(key, bookmark);
    store.events.push(`bookmark:create:${key}`);
    return { ...bookmark };
  });

  database.bookmark.upsert.mockImplementation(async ({ where, create, update }: BookmarkUpsertArgs) => {
    const { userId, botId } = where.userId_botId;
    assertLock(botId, userId);
    const key = bookmarkKey(userId, botId);
    const existing = store.bookmarks.get(key);
    if (existing) return { ...existing, ...update };
    const bookmark = { ...create };
    store.bookmarks.set(key, bookmark);
    store.events.push(`bookmark:upsert:${key}`);
    return { ...bookmark };
  });

  database.bookmark.delete.mockImplementation(async ({ where }: BookmarkUniqueArgs) => {
    const { userId, botId } = where.userId_botId;
    assertLock(botId, userId);
    const key = bookmarkKey(userId, botId);
    const bookmark = store.bookmarks.get(key);
    if (!bookmark) throw new Error('missing bookmark');
    store.bookmarks.delete(key);
    store.events.push(`bookmark:delete:${key}`);
    return { ...bookmark };
  });

  database.bookmark.deleteMany.mockImplementation(async ({ where }: BookmarkDeleteManyArgs) => {
    const { userId, botId } = where;
    assertLock(botId, userId);
    const key = bookmarkKey(userId, botId);
    if (!store.bookmarks.delete(key)) return { count: 0 };
    store.events.push(`bookmark:delete:${key}`);
    return { count: 1 };
  });

  database.inSiteMetricsDaily.upsert.mockImplementation(async (args: MetricUpsertArgs) => {
    const { botId, date } = args.where.botId_date;
    assertBotLock(botId);
    if (store.metricFailure) throw store.metricFailure;
    const key = metricKey(botId, date);
    const existing = store.metrics.get(key);
    const metric: MetricRow = {
      rawUpvotes: existing?.rawUpvotes ?? 0,
      weightedUpvotes: existing?.weightedUpvotes ?? 0,
      bookmarks: (existing?.bookmarks ?? args.create.bookmarks)
        + (existing ? args.update.bookmarks.increment : 0),
    };
    store.metrics.set(key, metric);
    store.events.push(`metric:upsert:${key}`);
    return { ...metric };
  });

  database.inSiteMetricsDaily.updateMany.mockImplementation(async (args: MetricUpdateManyArgs) => {
    const { botId, date } = args.where;
    assertBotLock(botId);
    const key = metricKey(botId, date);
    const existing = store.metrics.get(key);
    if (!existing || existing.bookmarks <= args.where.bookmarks.gt) return { count: 0 };
    store.metrics.set(key, {
      ...existing,
      bookmarks: existing.bookmarks - args.data.bookmarks.decrement,
    });
    store.events.push(`metric:decrement:${key}`);
    return { count: 1 };
  });

  database.bookmark.findMany.mockImplementation(async (args: BookmarkFindManyArgs) => {
    const rows = [...store.bookmarks.values()]
      .filter((bookmark) => matchesPublicBookmark(bookmark, args.where))
      .sort((a, b) => (
        b.createdAt.getTime() - a.createdAt.getTime() || b.botId.localeCompare(a.botId)
      ))
      .slice(args.skip, args.skip + args.take);
    return rows.map((bookmark) => {
      const bot = store.bots.get(bookmark.botId);
      if (!bot) throw new Error('bookmark bot disappeared');
      return { ...bookmark, bot: selectedBot(bot) };
    });
  });

  database.bookmark.count.mockImplementation(async ({ where }: { where: BookmarkWhere }) => (
    [...store.bookmarks.values()].filter((bookmark) => matchesPublicBookmark(bookmark, where)).length
  ));

  database.snapshotRevision.findFirst.mockImplementation(async ({ where }: {
    where: { snapshotDate: Date };
  }) => {
    const key = where.snapshotDate.toISOString().slice(0, 10);
    const revisions = store.revisions.get(key) ?? [];
    if (revisions.length === 0) return null;
    return { revision: Math.max(...revisions) };
  });

  database.rankingsSnapshot.findMany.mockImplementation(async ({ where }: {
    where: {
      snapshotDate: Date;
      revision: number;
      boardType: string;
      categoryKey: string;
      botId: { in: string[] };
    };
  }) => {
    const dateKey = where.snapshotDate.toISOString().slice(0, 10);
    return store.rankings
      .filter((row) => (
        row.snapshotDate.toISOString().slice(0, 10) === dateKey
        && row.revision === where.revision
        && row.boardType === where.boardType
        && row.categoryKey === where.categoryKey
        && where.botId.in.includes(row.botId)
      ))
      .map((row) => ({ botId: row.botId, rank: row.rank, safetyLevel: row.safetyLevel }));
  });

  database.$transaction.mockImplementation(async (operation: (tx: TestTransaction) => Promise<unknown>) => {
    const bookmarkSnapshot = new Map(
      [...store.bookmarks].map(([key, bookmark]) => [key, { ...bookmark }] as const),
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
      bookmark: database.bookmark,
      inSiteMetricsDaily: database.inSiteMetricsDaily,
    };

    store.events.push('transaction:start');
    try {
      const result = await operation(tx);
      store.events.push('transaction:commit');
      return result;
    } catch (error) {
      store.bookmarks.clear();
      for (const [key, bookmark] of bookmarkSnapshot) store.bookmarks.set(key, bookmark);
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

afterEach(() => {
  vi.useRealTimers();
});

describe('setBookmark', () => {
  it.each([true, false])('rejects a deleted user before active=%s writes', async (active) => {
    seedBookmark('user-1', 'bot-1', now);
    seedMetric(now, 1);
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    await expect(setBookmark({ slug: 'example-bot', userId: 'user-1', active, now }))
      .rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(store.events).toContain('user-lock:user-1');
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.bookmark.findUnique).not.toHaveBeenCalled();
    expect(database.bookmark.upsert).not.toHaveBeenCalled();
    expect(database.bookmark.delete).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.updateMany).not.toHaveBeenCalled();
    expect(store.bookmarks.has(bookmarkKey('user-1', 'bot-1'))).toBe(true);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(1);
  });

  it('creates a bookmark and increments the UTC daily metric once', async () => {
    const localNow = new Date('2026-11-25T23:30:00.000-02:00');
    seedMetric(new Date('2026-11-26T00:00:00.000Z'), 4);

    const result = await setBookmark({
      slug: 'example-bot', userId: 'user-1', active: true, now: localNow,
    });

    expect(result).toEqual({ botId: 'bot-1', active: true });
    expect(store.bookmarks.get(bookmarkKey('user-1', 'bot-1'))).toEqual({
      userId: 'user-1', botId: 'bot-1', createdAt: localNow,
    });
    expect(store.metrics.get(metricKey('bot-1', new Date('2026-11-26T00:00:00.000Z')))).toEqual({
      rawUpvotes: 0,
      weightedUpvotes: 0,
      bookmarks: 5,
    });
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledWith({
      where: {
        botId_date: { botId: 'bot-1', date: new Date('2026-11-26T00:00:00.000Z') },
      },
      create: {
        botId: 'bot-1',
        date: new Date('2026-11-26T00:00:00.000Z'),
        bookmarks: 1,
      },
      update: { bookmarks: { increment: 1 } },
    });
    expect(database.bookmark.upsert).toHaveBeenCalledWith({
      where: { userId_botId: { userId: 'user-1', botId: 'bot-1' } },
      create: { userId: 'user-1', botId: 'bot-1', createdAt: localNow },
      update: {},
    });
    expect(database.bookmark.create).not.toHaveBeenCalled();
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('keeps the original bookmark time and metrics on repeated active=true', async () => {
    const original = { userId: 'user-1', botId: 'bot-1', createdAt: new Date('2026-11-20T08:00:00Z') };
    seedBookmark(original.userId, original.botId, original.createdAt);
    seedMetric(now, 3);

    const result = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now });

    expect(result).toEqual({ botId: 'bot-1', active: true });
    expect(store.bookmarks.get(bookmarkKey('user-1', 'bot-1'))).toEqual(original);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(3);
    expect(database.bookmark.upsert).not.toHaveBeenCalled();
    expect(database.bookmark.create).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('deletes a bookmark and conditionally decrements metrics exactly once', async () => {
    seedBookmark('user-1', 'bot-1', now);
    seedMetric(now, 2);

    const first = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: false, now });
    const second = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(first).toEqual({ botId: 'bot-1', active: false });
    expect(second).toEqual(first);
    expect(store.bookmarks.has(bookmarkKey('user-1', 'bot-1'))).toBe(false);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(1);
    expect(database.bookmark.delete).toHaveBeenCalledTimes(1);
    expect(database.bookmark.delete).toHaveBeenCalledWith({
      where: { userId_botId: { userId: 'user-1', botId: 'bot-1' } },
    });
    expect(database.bookmark.deleteMany).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledTimes(1);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledWith({
      where: {
        botId: 'bot-1',
        date: new Date('2026-11-25T00:00:00.000Z'),
        bookmarks: { gt: 0 },
      },
      data: { bookmarks: { decrement: 1 } },
    });
  });

  it('decrements the bookmark original UTC day without touching the current day', async () => {
    const originalDay = new Date('2026-11-24T00:00:00.000Z');
    seedBookmark('user-1', 'bot-1', new Date('2026-11-24T08:00:00.000Z'));
    seedMetric(originalDay, 2);
    seedMetric(now, 3);

    const result = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false });
    expect(store.bookmarks.size).toBe(0);
    expect(store.metrics.get(metricKey('bot-1', originalDay))?.bookmarks).toBe(1);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(3);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledWith({
      where: {
        botId: 'bot-1',
        date: originalDay,
        bookmarks: { gt: 0 },
      },
      data: { bookmarks: { decrement: 1 } },
    });
  });

  it('treats active=false for an absent bookmark as a no-op', async () => {
    seedMetric(now, 3);

    const result = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false });
    expect(store.bookmarks.size).toBe(0);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(3);
    expect(database.bookmark.delete).not.toHaveBeenCalled();
    expect(database.bookmark.deleteMany).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.updateMany).not.toHaveBeenCalled();
  });

  it('does not create or negative a missing daily aggregate during cancellation', async () => {
    seedBookmark('user-1', 'bot-1', now);

    const result = await setBookmark({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(result).toEqual({ botId: 'bot-1', active: false });
    expect(store.bookmarks.size).toBe(0);
    expect(store.metrics.has(metricKey('bot-1', now))).toBe(false);
    expect(database.inSiteMetricsDaily.updateMany).toHaveBeenCalledTimes(1);
  });

  it('keeps bookmark keys isolated by user', async () => {
    await setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now });
    await setBookmark({ slug: 'example-bot', userId: 'user-2', active: true, now });

    expect(store.bookmarks.size).toBe(2);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(2);
  });

  it('returns not_found for a missing bot without interaction locks, reads, or writes', async () => {
    store.bots.clear();

    await expect(setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });

    expect(database.bookmark.findUnique).not.toHaveBeenCalled();
    expect(store.bookmarks.size).toBe(0);
    expect(store.events.some((event) => event.startsWith('lock:'))).toBe(false);
  });

  it.each(['pending', 'archived', 'rejected', 'taken_down'])(
    'returns not_found for a %s bot without mutating bookmarks',
    async (status) => {
      store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', status }));

      await expect(setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }))
        .rejects.toMatchObject({ code: 'not_found', status: 404 });

      expect(database.bookmark.findUnique).not.toHaveBeenCalled();
      expect(store.bookmarks.size).toBe(0);
      expect(store.metrics.size).toBe(0);
    },
  );

  it('rolls back the bookmark and metric when a transaction write fails', async () => {
    seedMetric(now, 2);
    const failure = new Error('metric write failed');
    store.metricFailure = failure;

    await expect(setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toBe(failure);

    expect(store.bookmarks.size).toBe(0);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(2);
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
  });

  it('locks before state reads and serializes concurrent repeated creates', async () => {
    const results = await Promise.all([
      setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }),
      setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }),
    ]);

    expect(results).toEqual([
      { botId: 'bot-1', active: true },
      { botId: 'bot-1', active: true },
    ]);
    expect(store.bookmarks.size).toBe(1);
    expect(store.metrics.get(metricKey('bot-1', now))?.bookmarks).toBe(1);
    expect(database.bookmark.upsert).toHaveBeenCalledTimes(1);
    expect(database.bookmark.create).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledTimes(1);
    expect(store.events.findIndex((event) => event.startsWith('lock:'))).toBeLessThan(
      store.events.findIndex((event) => event.startsWith('bookmark:read:')),
    );
    expect(store.heldLocks.size).toBe(0);
  });

  it('does not read or mutate bookmark state when advisory locking fails', async () => {
    const failure = new Error('lock unavailable');
    store.lockFailure = failure;

    await expect(setBookmark({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toBe(failure);

    expect(database.bookmark.findUnique).not.toHaveBeenCalled();
    expect(database.bookmark.upsert).not.toHaveBeenCalled();
    expect(database.bookmark.create).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(store.events).toContain('transaction:rollback');
  });
});

describe('listBookmarks', () => {
  it('returns only the current user\'s active or archived bots with a current published report', async () => {
    store.bots.set('bot-2', botRow('bot-2', { status: 'archived' }));
    store.bots.set('bot-3', botRow('bot-3', { status: 'pending' }));
    store.bots.set('bot-4', botRow('bot-4', { status: 'rejected' }));
    store.bots.set('bot-5', botRow('bot-5', { status: 'taken_down' }));
    store.bots.set('bot-6', botRow('bot-6', { reports: [] }));
    store.bots.set('bot-7', botRow('bot-7', {
      reports: [reportRow({ status: 'draft', isCurrent: true })],
    }));
    store.bots.set('bot-8', botRow('bot-8', {
      reports: [reportRow({ status: 'published', isCurrent: false })],
    }));
    for (const botId of ['bot-1', 'bot-2', 'bot-3', 'bot-4', 'bot-5', 'bot-6', 'bot-7', 'bot-8']) {
      seedBookmark('user-1', botId, now);
    }
    seedBookmark('user-1', 'bot-2', new Date('2026-11-24T12:00:00Z'));
    seedBookmark('user-2', 'bot-1', new Date('2026-11-24T12:00:00Z'));

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 50 });

    expect(result.items.map((item) => item.botId)).toEqual(['bot-1', 'bot-2']);
    expect(result.total).toBe(2);
    expect(result.hasMore).toBe(false);
    expect(database.bookmark.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 'user-1',
        bot: {
          status: { in: ['active', 'archived'] },
          reports: { some: { status: 'published', isCurrent: true } },
        },
      },
    }));
    expect(database.bookmark.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'user-1' }),
    }));
  });

  it('sorts by bookmarkedAt descending and paginates the filtered total', async () => {
    for (let index = 1; index <= 5; index += 1) {
      const botId = `bot-${index}`;
      store.bots.set(botId, botRow(botId));
      seedBookmark('user-1', botId, new Date(Date.UTC(2026, 10, 20 + index, 12)));
    }

    const secondPage = await listBookmarks({ userId: 'user-1', locale: 'en', page: 2, pageSize: 2 });
    const lastPage = await listBookmarks({ userId: 'user-1', locale: 'en', page: 3, pageSize: 2 });

    expect(secondPage.items.map((item) => item.botId)).toEqual(['bot-3', 'bot-2']);
    expect(secondPage.items.map((item) => item.bookmarkedAt)).toEqual([
      '2026-11-23T12:00:00.000Z',
      '2026-11-22T12:00:00.000Z',
    ]);
    expect(secondPage).toMatchObject({ total: 5, hasMore: true });
    expect(lastPage.items.map((item) => item.botId)).toEqual(['bot-1']);
    expect(lastPage).toMatchObject({ total: 5, hasMore: false });
    expect(database.bookmark.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip: 2,
      take: 2,
    }));
  });

  it('uses proofread Chinese text and English fallback without a machine-translation marker', async () => {
    store.bots.set('bot-2', botRow('bot-2', { summaryZh: null, summaryZhProofread: false }));
    store.bots.set('bot-3', botRow('bot-3', { summaryZh: '   ', summaryZhProofread: true }));
    seedBookmark('user-1', 'bot-1', new Date('2026-11-25T13:00:00Z'));
    seedBookmark('user-1', 'bot-2', new Date('2026-11-25T12:00:00Z'));
    seedBookmark('user-1', 'bot-3', new Date('2026-11-25T11:00:00Z'));

    const result = await listBookmarks({ userId: 'user-1', locale: 'zh', page: 1, pageSize: 10 });

    expect(result.items.map((item) => ({
      summary: item.summary,
      isSummaryMachineTranslated: item.isSummaryMachineTranslated,
    }))).toEqual([
      { summary: '中文 bot-1', isSummaryMachineTranslated: false },
      { summary: 'English bot-2', isSummaryMachineTranslated: false },
      { summary: 'English bot-3', isSummaryMachineTranslated: false },
    ]);
  });

  it('marks an unproofread Chinese summary as machine translated', async () => {
    store.bots.set('bot-1', botRow('bot-1', {
      slug: 'example-bot',
      summaryZhProofread: false,
    }));
    seedBookmark('user-1', 'bot-1', now);

    const result = await listBookmarks({ userId: 'user-1', locale: 'zh', page: 1, pageSize: 10 });

    expect(result.items[0]).toMatchObject({
      summary: '中文 bot-1',
      isSummaryMachineTranslated: true,
    });
  });

  it('keeps an English summary unmarked when an unproofread Chinese summary exists', async () => {
    store.bots.set('bot-1', botRow('bot-1', {
      slug: 'example-bot',
      summaryZhProofread: false,
    }));
    seedBookmark('user-1', 'bot-1', now);

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items[0]).toMatchObject({
      summary: 'English bot-1',
      isSummaryMachineTranslated: false,
    });
  });

  it('uses current report safety and only today\'s latest-revision all-time rank', async () => {
    store.bots.set('bot-1', botRow('bot-1', {
      slug: 'example-bot',
      reports: [reportRow({ safetyLevel: 'red' })],
    }));
    seedBookmark('user-1', 'bot-1', now);
    store.revisions.set('2026-11-25', [1, 4]);
    store.revisions.set('2026-11-24', [9]);
    store.rankings.push(
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 7, safetyLevel: 'green' },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 1, boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 99, safetyLevel: 'green' },
      { snapshotDate: new Date('2026-11-24T00:00:00Z'), revision: 9, boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 1, safetyLevel: 'green' },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'new', categoryKey: '_all', botId: 'bot-1', rank: 2, safetyLevel: 'green' },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'category', categoryKey: 'productivity', botId: 'bot-1', rank: 3, safetyLevel: 'green' },
    );

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items[0]).toMatchObject({ botId: 'bot-1', safetyLevel: 'red', rank: 7 });
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-25T00:00:00.000Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        snapshotDate: new Date('2026-11-25T00:00:00.000Z'),
        revision: 4,
        boardType: 'all_time',
        categoryKey: '_all',
        botId: { in: ['bot-1'] },
      },
      select: { botId: true, rank: true },
    });
  });

  it('returns bookmarks with null rank when today\'s snapshot revision is absent', async () => {
    seedBookmark('user-1', 'bot-1', now);
    store.revisions.set('2026-11-24', [9]);

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].rank).toBeNull();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('returns null rank when the latest snapshot has no all-time row for the bookmark', async () => {
    seedBookmark('user-1', 'bot-1', now);
    store.revisions.set('2026-11-25', [2]);

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items[0].rank).toBeNull();
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledTimes(1);
  });

  it('selects the UTC today even when the system clock crosses a local date boundary', async () => {
    vi.setSystemTime(new Date('2026-11-25T23:30:00.000-02:00'));
    seedBookmark('user-1', 'bot-1', now);
    store.revisions.set('2026-11-26', [3]);
    store.rankings.push({
      snapshotDate: new Date('2026-11-26T00:00:00Z'),
      revision: 3,
      boardType: 'all_time',
      categoryKey: '_all',
      botId: 'bot-1',
      rank: 5,
      safetyLevel: 'yellow',
    });

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items[0].rank).toBe(5);
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { snapshotDate: new Date('2026-11-26T00:00:00.000Z') },
    }));
  });

  it('uses the caller-provided clock for the UTC snapshot day', async () => {
    seedBookmark('user-1', 'bot-1', now);
    store.revisions.set('2026-11-26', [3]);
    store.rankings.push({
      snapshotDate: new Date('2026-11-26T00:00:00Z'),
      revision: 3,
      boardType: 'all_time',
      categoryKey: '_all',
      botId: 'bot-1',
      rank: 5,
      safetyLevel: 'yellow',
    });

    const result = await listBookmarks({
      userId: 'user-1',
      locale: 'en',
      page: 1,
      pageSize: 10,
      now: new Date('2026-11-25T23:30:00.000-02:00'),
    });

    expect(result.items[0].rank).toBe(5);
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { snapshotDate: new Date('2026-11-26T00:00:00.000Z') },
    }));
  });

  it('returns an empty page for a user with no visible bookmarks', async () => {
    seedBookmark('user-2', 'bot-1', now);

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 50 });

    expect(result).toEqual({ items: [], total: 0, hasMore: false });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('never selects or serializes raw storage keys or private configuration', async () => {
    seedBookmark('user-1', 'bot-1', now);

    const result = await listBookmarks({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(JSON.stringify(result)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|privateConfig|private-config/);
    expect(JSON.stringify(database.bookmark.findMany.mock.calls)).not.toMatch(
      /rawStorageKey|raw_storage_key|privateConfig/,
    );
    expect(result.items[0]).toEqual({
      botId: 'bot-1',
      slug: 'example-bot',
      name: 'Bot bot-1',
      officialUrl: 'https://x.ai/bot/bot-1',
      summary: 'English bot-1',
      isSummaryMachineTranslated: false,
      safetyLevel: 'yellow',
      rank: null,
      bookmarkedAt: '2026-11-25T12:00:00.000Z',
    });
  });
});
