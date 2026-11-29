import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ReportRow {
  id: string;
  status: string;
  isCurrent: boolean;
  safetyLevel: 'green' | 'yellow' | 'gray' | 'red';
}

interface BotRow {
  id: string;
  slug: string;
  name: string;
  officialUrl: string;
  status: string;
  authorHandle: string | null;
  authorGithub: string | null;
  firstCitedAt: Date | null;
  summaryEn: string;
  summaryZh: string | null;
  summaryZhProofread: boolean;
  reports: ReportRow[];
  rawStorageKey: string;
  privateConfig: string;
}

interface InstallationRow {
  userId: string;
  botId: string;
  createdAt: Date;
}

interface FollowRow {
  userId: string;
  provider: 'x' | 'github';
  handleNormalized: string;
  createdAt: Date;
}

interface BookmarkRow {
  userId: string;
  botId: string;
  createdAt: Date;
}

interface IdentityRow {
  userId: string;
  provider: 'x' | 'github';
  handle: string;
}

interface SubmissionRow {
  id: string;
  submitterUserId: string;
  botId: string | null;
}

interface RankingRow {
  snapshotDate: Date;
  revision: number;
  boardType: string;
  categoryKey: string;
  botId: string;
  rank: number | null;
}

interface PublicBotWhere {
  status: { in: string[] };
  reports: { some: { status: string; isCurrent: boolean } };
}

interface BotWhere extends PublicBotWhere {
  OR?: Array<Record<string, unknown>>;
  id?: { in: string[] };
}

interface BotFindManyArgs {
  where: BotWhere;
  orderBy: Array<Record<string, unknown>>;
  skip: number;
  take: number;
  distinct?: string[];
  select: {
    installations?: { where: { userId: string } };
  };
}

const store = vi.hoisted(() => ({
  bots: new Map<string, BotRow>(),
  installations: new Map<string, InstallationRow>(),
  follows: new Map<string, FollowRow>(),
  bookmarks: new Map<string, BookmarkRow>(),
  identities: [] as IdentityRow[],
  submissions: [] as SubmissionRow[],
  revisions: new Map<string, number[]>(),
  rankings: [] as RankingRow[],
  lockQueues: new Map<string, Promise<void>>(),
  heldLocks: new Set<string>(),
  events: [] as string[],
  writeFailure: null as Error | null,
  lockFailure: null as Error | null,
}));

const database = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  bot: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  userBotInstallation: { upsert: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  developerFollow: { upsert: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  userIdentity: { findMany: vi.fn() },
  bookmark: { findMany: vi.fn(), count: vi.fn() },
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn() },
  inSiteVote: { upsert: vi.fn(), deleteMany: vi.fn() },
  inSiteMetricsDaily: { upsert: vi.fn(), updateMany: vi.fn() },
  verificationReport: { upsert: vi.fn(), deleteMany: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { listMyBots, setDeveloperFollow, setInstallation } from '@/lib/public-api/my-bots';

type TestTransaction = {
  $queryRaw: typeof database.$queryRaw;
  user: typeof database.user;
  bot: typeof database.bot;
  userBotInstallation: typeof database.userBotInstallation;
  developerFollow: typeof database.developerFollow;
};

const now = new Date('2026-11-25T12:00:00.000Z');

function reportRow(overrides: Partial<ReportRow> = {}): ReportRow {
  return { id: 'report-1', status: 'published', isCurrent: true, safetyLevel: 'yellow', ...overrides };
}

function botRow(id: string, overrides: Partial<BotRow> = {}): BotRow {
  return {
    id,
    slug: id,
    name: `Bot ${id}`,
    officialUrl: `https://x.ai/bot/${id}`,
    status: 'active',
    authorHandle: null,
    authorGithub: null,
    firstCitedAt: now,
    summaryEn: `English ${id}`,
    summaryZh: `中文 ${id}`,
    summaryZhProofread: true,
    reports: [reportRow()],
    rawStorageKey: `raw/${id}/version-1`,
    privateConfig: `private-config-${id}`,
    ...overrides,
  };
}

function installationKey(userId: string, botId: string): string {
  return `${userId}:${botId}`;
}

function followKey(userId: string, provider: string, handle: string): string {
  return `${userId}:${provider}:${handle}`;
}

function seedInstallation(userId: string, botId: string, createdAt = now): void {
  store.installations.set(installationKey(userId, botId), { userId, botId, createdAt });
}

function seedFollow(userId: string, provider: 'x' | 'github', handleNormalized: string, createdAt = now): void {
  store.follows.set(followKey(userId, provider, handleNormalized), {
    userId, provider, handleNormalized, createdAt,
  });
}

function seedBookmark(userId: string, botId: string, createdAt = now): void {
  store.bookmarks.set(installationKey(userId, botId), { userId, botId, createdAt });
}

function hasLock(namespace: string): boolean {
  return store.heldLocks.has(namespace);
}

function assertInstallationLock(botId: string, userId: string): void {
  if (!hasLock(`installation:${botId}:${userId}`)) {
    throw new Error('installation state accessed before its lock');
  }
}

function assertFollowLock(userId: string, provider: string, handle: string): void {
  if (!hasLock(`developer-follow:${userId}:${provider}:${handle}`)) {
    throw new Error('developer follow state accessed before its lock');
  }
}

function isPublic(bot: BotRow | undefined): bot is BotRow {
  return Boolean(
    bot
    && ['active', 'archived'].includes(bot.status)
    && bot.reports.some((report) => report.status === 'published' && report.isCurrent),
  );
}

function selectedBot(bot: BotRow, userId?: string): BotRow {
  const currentReport = bot.reports.find((report) => report.status === 'published' && report.isCurrent);
  const publicFields = {
    id: bot.id,
    slug: bot.slug,
    name: bot.name,
    officialUrl: bot.officialUrl,
    status: bot.status,
    authorHandle: bot.authorHandle,
    authorGithub: bot.authorGithub,
    firstCitedAt: bot.firstCitedAt,
    summaryEn: bot.summaryEn,
    summaryZh: bot.summaryZh,
    summaryZhProofread: bot.summaryZhProofread,
    reports: currentReport ? [{ safetyLevel: currentReport.safetyLevel }] : [],
    installations: userId
      ? (store.installations.has(installationKey(userId, bot.id)) ? [{ userId: true }] : [])
      : [],
  };
  return { ...bot, ...publicFields };
}

function matchesCreated(bot: BotRow, where: BotWhere): boolean {
  if (!isPublic(bot) || !where.OR) return false;
  return where.OR.some((clause) => {
    if ('id' in clause) {
      return (clause.id as { in: string[] }).in.includes(bot.id);
    }
    if ('submissions' in clause) {
      const filter = clause.submissions as {
        some: { submitterUserId: string; botId: { not: null } };
      };
      return store.submissions.some((submission) => (
        submission.submitterUserId === filter.some.submitterUserId
        && submission.botId !== null
        && submission.botId === bot.id
      ));
    }
    return false;
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  store.bots.clear();
  store.installations.clear();
  store.follows.clear();
  store.bookmarks.clear();
  store.identities.length = 0;
  store.submissions.length = 0;
  store.revisions.clear();
  store.rankings.length = 0;
  store.lockQueues.clear();
  store.heldLocks.clear();
  store.events.length = 0;
  store.writeFailure = null;
  store.lockFailure = null;
  store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot' }));
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });

  database.bot.findUnique.mockImplementation(async ({ where }: { where: { slug: string } }) => {
    store.events.push(`bot:read:${where.slug}`);
    const bot = [...store.bots.values()].find((candidate) => candidate.slug === where.slug);
    return bot ? { id: bot.id, status: bot.status } : null;
  });

  database.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, handle: string) => {
    const sql = strings.join('?');
    const field = sql.includes('lower(author_handle)')
      ? 'authorHandle'
      : sql.includes('lower(author_github)')
        ? 'authorGithub'
        : null;
    if (!field) throw new Error(`Unexpected raw author query: ${sql}`);
    return [...store.bots.values()]
      .filter((bot) => bot[field]?.toLowerCase() === handle.toLowerCase())
      .map((bot) => ({ id: bot.id }));
  });

  database.userBotInstallation.upsert.mockImplementation(async ({ where, create, update }: {
    where: { userId_botId: { userId: string; botId: string } };
    create: InstallationRow;
    update: Record<string, never>;
  }) => {
    const { userId, botId } = where.userId_botId;
    assertInstallationLock(botId, userId);
    if (store.writeFailure) throw store.writeFailure;
    const key = installationKey(userId, botId);
    const existing = store.installations.get(key);
    const row = existing ?? { ...create };
    store.installations.set(key, row);
    store.events.push(`installation:upsert:${key}`);
    return { ...row, ...update };
  });

  database.userBotInstallation.deleteMany.mockImplementation(async ({ where }: {
    where: { userId: string; botId: string };
  }) => {
    assertInstallationLock(where.botId, where.userId);
    if (store.writeFailure) throw store.writeFailure;
    const count = store.installations.delete(installationKey(where.userId, where.botId)) ? 1 : 0;
    store.events.push(`installation:delete:${where.userId}:${where.botId}`);
    return { count };
  });

  database.developerFollow.upsert.mockImplementation(async ({ where, create, update }: {
    where: { userId_provider_handleNormalized: { userId: string; provider: string; handleNormalized: string } };
    create: FollowRow;
    update: Record<string, never>;
  }) => {
    const { userId, provider, handleNormalized } = where.userId_provider_handleNormalized;
    assertFollowLock(userId, provider, handleNormalized);
    if (store.writeFailure) throw store.writeFailure;
    const key = followKey(userId, provider, handleNormalized);
    const row = store.follows.get(key) ?? { ...create };
    store.follows.set(key, row);
    store.events.push(`follow:upsert:${key}`);
    return { ...row, ...update };
  });

  database.developerFollow.deleteMany.mockImplementation(async ({ where }: {
    where: { userId: string; provider: string; handleNormalized: string };
  }) => {
    assertFollowLock(where.userId, where.provider, where.handleNormalized);
    if (store.writeFailure) throw store.writeFailure;
    const count = store.follows.delete(followKey(where.userId, where.provider, where.handleNormalized)) ? 1 : 0;
    store.events.push(`follow:delete:${where.userId}:${where.provider}:${where.handleNormalized}`);
    return { count };
  });

  database.bot.findMany.mockImplementation(async (args: BotFindManyArgs) => {
    const userId = args.select.installations?.where.userId;
    let rows = [...store.bots.values()].filter((bot) => isPublic(bot));
    if (args.where.OR) {
      rows = rows.filter((bot) => matchesCreated(bot, args.where));
    }
    rows.sort((a, b) => {
      if (args.orderBy[0]?.firstCitedAt) {
        return (b.firstCitedAt?.getTime() ?? Number.NEGATIVE_INFINITY)
          - (a.firstCitedAt?.getTime() ?? Number.NEGATIVE_INFINITY)
          || b.id.localeCompare(a.id);
      }
      return b.id.localeCompare(a.id);
    });
    return rows.slice(args.skip, args.skip + args.take).map((bot) => selectedBot(bot, userId));
  });

  database.userIdentity.findMany.mockImplementation(async ({ where }: {
    where: { userId: string; provider: { in: string[] } };
  }) => store.identities.filter((identity) => (
    identity.userId === where.userId && where.provider.in.includes(identity.provider)
  )));

  database.userBotInstallation.findMany.mockImplementation(async ({ where, orderBy, skip, take, select }: {
    where: { userId: string; bot?: PublicBotWhere; botId?: { in: string[] } };
    orderBy?: [{ createdAt: 'desc' }, { botId: 'desc' }];
    skip?: number;
    take?: number;
    select: { botId: true; bot?: unknown };
  }) => {
    let rows = [...store.installations.values()].filter((row) => (
      row.userId === where.userId
      && (!where.botId || where.botId.in.includes(row.botId))
      && (!where.bot || isPublic(store.bots.get(row.botId)))
    ));
    if (orderBy) {
      rows = rows.sort((a, b) => (
        b.createdAt.getTime() - a.createdAt.getTime() || b.botId.localeCompare(a.botId)
      ));
    }
    if (skip !== undefined && take !== undefined) rows = rows.slice(skip, skip + take);
    return rows.map((row) => (
      select.bot
        ? { ...row, bot: selectedBot(store.bots.get(row.botId)!, row.userId) }
        : { botId: row.botId }
    ));
  });

  database.userBotInstallation.count.mockImplementation(async ({ where }: {
    where: { userId: string; bot?: PublicBotWhere };
  }) => [...store.installations.values()].filter((row) => (
    row.userId === where.userId
    && (!where.bot || isPublic(store.bots.get(row.botId)))
  )).length);

  database.bookmark.findMany.mockImplementation(async ({ where, skip, take }: {
    where: { userId: string; bot: PublicBotWhere };
    orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }];
    skip: number;
    take: number;
    select: unknown;
  }) => [...store.bookmarks.values()]
    .filter((bookmark) => (
      bookmark.userId === where.userId
      && isPublic(store.bots.get(bookmark.botId))
    ))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.botId.localeCompare(a.botId))
    .slice(skip, skip + take)
    .map((bookmark) => ({
      ...bookmark,
      bot: selectedBot(store.bots.get(bookmark.botId)!, bookmark.userId),
    })));

  database.bookmark.count.mockImplementation(async ({ where }: { where: { userId: string } }) => (
    [...store.bookmarks.values()].filter((bookmark) => (
      bookmark.userId === where.userId && isPublic(store.bots.get(bookmark.botId))
    )).length
  ));

  database.developerFollow.findMany.mockImplementation(async ({ where, skip, take }: {
    where: { userId: string };
    orderBy: [{ createdAt: 'desc' }, { provider: 'asc' }, { handleNormalized: 'asc' }];
    skip: number;
    take: number;
  }) => [...store.follows.values()]
    .filter((follow) => follow.userId === where.userId)
    .sort((a, b) => {
      const providerOrder = { x: 0, github: 1 };
      return b.createdAt.getTime() - a.createdAt.getTime()
        || providerOrder[a.provider] - providerOrder[b.provider]
        || a.handleNormalized.localeCompare(b.handleNormalized);
    })
    .slice(skip, skip + take));

  database.developerFollow.count.mockImplementation(async ({ where }: { where: { userId: string } }) => (
    [...store.follows.values()].filter((follow) => follow.userId === where.userId).length
  ));

  database.bot.count.mockImplementation(async ({ where }: { where: BotWhere }) => {
    if (where.id) {
      return [...store.bots.values()].filter((bot) => (
        isPublic(bot) && where.id?.in.includes(bot.id)
      )).length;
    }
    if (where.OR) {
      return [...store.bots.values()].filter((bot) => matchesCreated(bot, where)).length;
    }
    throw new Error('developer count must use an exact author ID filter');
  });

  database.snapshotRevision.findFirst.mockImplementation(async ({ where }: {
    where: { snapshotDate: Date };
  }) => {
    const revisions = store.revisions.get(where.snapshotDate.toISOString().slice(0, 10)) ?? [];
    return revisions.length > 0 ? { revision: Math.max(...revisions) } : null;
  });

  database.rankingsSnapshot.findMany.mockImplementation(async ({ where }: {
    where: { snapshotDate: Date; revision: number; boardType: string; categoryKey: string; botId: { in: string[] } };
  }) => store.rankings
    .filter((row) => (
      row.snapshotDate.toISOString().slice(0, 10) === where.snapshotDate.toISOString().slice(0, 10)
      && row.revision === where.revision
      && row.boardType === where.boardType
      && row.categoryKey === where.categoryKey
      && where.botId.in.includes(row.botId)
    ))
    .map((row) => ({ botId: row.botId, rank: row.rank })));

  database.$transaction.mockImplementation(async (operation: (tx: TestTransaction) => Promise<unknown>) => {
    const installationSnapshot = new Map(store.installations);
    const followSnapshot = new Map(store.follows);
    let acquiredNamespace: string | null = null;
    let releaseLock: (() => void) | undefined;
    let lockQueue: Promise<void> | undefined;
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, value: string) => {
      if (strings.join('?').includes('SELECT id FROM users')) {
        store.events.push(`user-lock:${value}`);
        return [{ id: value }];
      }
      store.events.push(`lock:${value}`);
      if (store.lockFailure) throw store.lockFailure;
      const previous = store.lockQueues.get(value) ?? Promise.resolve();
      lockQueue = new Promise<void>((resolve) => { releaseLock = resolve; });
      store.lockQueues.set(value, lockQueue);
      await previous;
      acquiredNamespace = value;
      store.heldLocks.add(value);
      return [];
    });
    const tx: TestTransaction = {
      $queryRaw: queryRaw,
      user: database.user,
      bot: database.bot,
      userBotInstallation: database.userBotInstallation,
      developerFollow: database.developerFollow,
    };
    store.events.push('transaction:start');
    try {
      const result = await operation(tx);
      store.events.push('transaction:commit');
      return result;
    } catch (error) {
      store.installations.clear();
      for (const [key, row] of installationSnapshot) store.installations.set(key, row);
      store.follows.clear();
      for (const [key, row] of followSnapshot) store.follows.set(key, row);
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

function expectNoUnrelatedWrites(): void {
  expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  expect(database.inSiteMetricsDaily.updateMany).not.toHaveBeenCalled();
  expect(database.inSiteVote.upsert).not.toHaveBeenCalled();
  expect(database.inSiteVote.deleteMany).not.toHaveBeenCalled();
  expect(database.bookmark.findMany).not.toHaveBeenCalled();
  expect(database.bookmark.count).not.toHaveBeenCalled();
  expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  expect(database.verificationReport.upsert).not.toHaveBeenCalled();
  expect(database.verificationReport.deleteMany).not.toHaveBeenCalled();
}

describe('setInstallation', () => {
  it.each([true, false])('rejects a deleted user before active=%s reads or writes', async (active) => {
    seedInstallation('user-1', 'bot-1');
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active, now }))
      .rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(store.events).toContain('user-lock:user-1');
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.userBotInstallation.upsert).not.toHaveBeenCalled();
    expect(database.userBotInstallation.deleteMany).not.toHaveBeenCalled();
    expect(store.installations.size).toBe(1);
  });

  it('creates an installation with an empty update and locks before the write', async () => {
    const result = await setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now });

    expect(result).toEqual({ botId: 'bot-1', active: true });
    expect(store.installations.get(installationKey('user-1', 'bot-1'))).toEqual({
      userId: 'user-1', botId: 'bot-1', createdAt: now,
    });
    expect(database.userBotInstallation.upsert).toHaveBeenCalledWith({
      where: { userId_botId: { userId: 'user-1', botId: 'bot-1' } },
      create: { userId: 'user-1', botId: 'bot-1', createdAt: now },
      update: {},
    });
    expect(store.events.indexOf('lock:installation:bot-1:user-1')).toBeLessThan(
      store.events.indexOf('installation:upsert:user-1:bot-1'),
    );
    expectNoUnrelatedWrites();
  });

  it('keeps the original installation time on repeated active=true calls', async () => {
    const original = new Date('2026-11-20T08:00:00.000Z');
    seedInstallation('user-1', 'bot-1', original);

    await setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now });
    await setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now });

    expect(store.installations.get(installationKey('user-1', 'bot-1'))?.createdAt).toEqual(original);
    expect(database.userBotInstallation.upsert).toHaveBeenCalledTimes(2);
    expectNoUnrelatedWrites();
  });

  it('removes an installation idempotently and isolates users', async () => {
    seedInstallation('user-1', 'bot-1');
    seedInstallation('user-2', 'bot-1');

    const first = await setInstallation({ slug: 'example-bot', userId: 'user-1', active: false, now });
    const second = await setInstallation({ slug: 'example-bot', userId: 'user-1', active: false, now });

    expect(first).toEqual({ botId: 'bot-1', active: false });
    expect(second).toEqual(first);
    expect(store.installations.has(installationKey('user-1', 'bot-1'))).toBe(false);
    expect(store.installations.has(installationKey('user-2', 'bot-1'))).toBe(true);
    expect(database.userBotInstallation.deleteMany).toHaveBeenCalledTimes(2);
    expect(database.userBotInstallation.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId: 'bot-1' },
    });
    expectNoUnrelatedWrites();
  });

  it('allows removal of an archived installation', async () => {
    store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', status: 'archived' }));
    seedInstallation('user-1', 'bot-1');

    await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: false, now }))
      .resolves.toEqual({ botId: 'bot-1', active: false });
    expect(store.installations.size).toBe(0);
  });

  it.each(['pending', 'rejected', 'taken_down'])(
    'returns 404 for a %s bot without acquiring an interaction lock',
    async (status) => {
      store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', status }));
      await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: false, now }))
        .rejects.toMatchObject({ code: 'not_found', status: 404 });
      expect(store.events.some((event) => event.startsWith('lock:'))).toBe(false);
      expect(database.userBotInstallation.deleteMany).not.toHaveBeenCalled();
    },
  );

  it.each(['archived', 'pending', 'rejected', 'taken_down'])(
    'rejects active=true for a %s bot',
    async (status) => {
      store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', status }));
      await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }))
        .rejects.toMatchObject({ code: 'not_found', status: 404 });
      expect(database.userBotInstallation.upsert).not.toHaveBeenCalled();
    },
  );

  it('returns 404 for a missing bot', async () => {
    store.bots.clear();
    await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('rolls back and releases locks when a write fails', async () => {
    const failure = new Error('write failed');
    store.writeFailure = failure;
    await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toBe(failure);
    expect(store.installations.size).toBe(0);
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
  });

  it('does not access installation state if advisory locking fails', async () => {
    store.lockFailure = new Error('lock failed');
    await expect(setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }))
      .rejects.toThrow('lock failed');
    expect(database.userBotInstallation.upsert).not.toHaveBeenCalled();
    expect(database.userBotInstallation.deleteMany).not.toHaveBeenCalled();
  });

  it('serializes concurrent repeated adds', async () => {
    const results = await Promise.all([
      setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }),
      setInstallation({ slug: 'example-bot', userId: 'user-1', active: true, now }),
    ]);
    expect(results).toEqual([
      { botId: 'bot-1', active: true },
      { botId: 'bot-1', active: true },
    ]);
    expect(store.installations.size).toBe(1);
    expect(store.heldLocks.size).toBe(0);
  });
});

describe('setDeveloperFollow', () => {
  it.each([
    { provider: 'x' as const, handle: ' @Mixed_User ', normalized: 'mixed_user' },
    { provider: 'github' as const, handle: ' @Mixed-User ', normalized: 'mixed-user' },
  ])('normalizes and adds a $provider follow with update: {}', async ({ provider, handle, normalized }) => {
    const result = await setDeveloperFollow({ userId: 'user-1', provider, handle, active: true, now });

    expect(result).toEqual({ provider, handle: normalized, active: true });
    expect(store.follows.get(followKey('user-1', provider, normalized))).toEqual({
      userId: 'user-1', provider, handleNormalized: normalized, createdAt: now,
    });
    expect(database.developerFollow.upsert).toHaveBeenCalledWith({
      where: { userId_provider_handleNormalized: { userId: 'user-1', provider, handleNormalized: normalized } },
      create: { userId: 'user-1', provider, handleNormalized: normalized, createdAt: now },
      update: {},
    });
    expect(store.events.indexOf(`lock:developer-follow:user-1:${provider}:${normalized}`)).toBeLessThan(
      store.events.indexOf(`follow:upsert:user-1:${provider}:${normalized}`),
    );
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.userIdentity.findMany).not.toHaveBeenCalled();
    expectNoUnrelatedWrites();
  });

  it('rejects invalid handles before opening a transaction', async () => {
    await expect(setDeveloperFollow({
      userId: 'user-1', provider: 'github', handle: 'bad--handle', active: true, now,
    })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('keeps the original followedAt on repeated active=true calls', async () => {
    const original = new Date('2026-11-20T08:00:00.000Z');
    seedFollow('user-1', 'x', 'developer', original);

    await setDeveloperFollow({ userId: 'user-1', provider: 'x', handle: '@Developer', active: true, now });
    await setDeveloperFollow({ userId: 'user-1', provider: 'x', handle: 'DEVELOPER', active: true, now });

    expect(store.follows.get(followKey('user-1', 'x', 'developer'))?.createdAt).toEqual(original);
    expect(database.developerFollow.upsert).toHaveBeenCalledTimes(2);
  });

  it('removes a follow idempotently and isolates providers and users', async () => {
    seedFollow('user-1', 'x', 'developer');
    seedFollow('user-1', 'github', 'developer');
    seedFollow('user-2', 'x', 'developer');

    await setDeveloperFollow({ userId: 'user-1', provider: 'x', handle: '@Developer', active: false, now });
    const second = await setDeveloperFollow({
      userId: 'user-1', provider: 'x', handle: 'developer', active: false, now,
    });

    expect(second).toEqual({ provider: 'x', handle: 'developer', active: false });
    expect(store.follows.size).toBe(2);
    expect(database.developerFollow.deleteMany).toHaveBeenCalledTimes(2);
    expect(database.developerFollow.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', provider: 'x', handleNormalized: 'developer' },
    });
    expectNoUnrelatedWrites();
  });

  it('rejects deleted users before opening follow state', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });
    await expect(setDeveloperFollow({
      userId: 'user-1', provider: 'x', handle: 'developer', active: true, now,
    })).rejects.toMatchObject({ code: 'forbidden', status: 403 });
    expect(database.developerFollow.upsert).not.toHaveBeenCalled();
  });

  it('rolls back and releases locks when a follow write fails', async () => {
    seedFollow('user-1', 'x', 'developer');
    const failure = new Error('follow failed');
    store.writeFailure = failure;
    await expect(setDeveloperFollow({
      userId: 'user-1', provider: 'x', handle: 'developer', active: false, now,
    })).rejects.toBe(failure);
    expect(store.follows.size).toBe(1);
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
  });

  it('does not access follow state if advisory locking fails', async () => {
    store.lockFailure = new Error('lock failed');
    await expect(setDeveloperFollow({
      userId: 'user-1', provider: 'x', handle: 'developer', active: true, now,
    })).rejects.toThrow('lock failed');
    expect(database.developerFollow.upsert).not.toHaveBeenCalled();
    expect(database.developerFollow.deleteMany).not.toHaveBeenCalled();
  });
});

describe('listMyBots', () => {
  it('lists only the user\'s public installations newest first with filtered pagination and ties', async () => {
    for (let index = 1; index <= 5; index += 1) {
      const botId = `bot-${index}`;
      store.bots.set(botId, botRow(botId));
      seedInstallation('user-1', botId, new Date(Date.UTC(2026, 10, 20 + index, 12)));
    }
    seedInstallation('user-2', 'bot-1', new Date('2026-11-30T12:00:00Z'));
    store.bots.set('taken-down', botRow('taken-down', { status: 'taken_down' }));
    store.bots.set('no-report', botRow('no-report', { reports: [] }));
    seedInstallation('user-1', 'taken-down');
    seedInstallation('user-1', 'no-report');

    const result = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'en', page: 2, pageSize: 2, now });

    expect(result.items?.map((item) => item.botId)).toEqual(['bot-3', 'bot-2']);
    expect(result).toMatchObject({ total: 5, hasMore: true });
    expect(database.bot.findMany).not.toHaveBeenCalled();
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 'user-1',
        bot: {
          status: { in: ['active', 'archived'] },
          reports: { some: { status: 'published', isCurrent: true } },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip: 2,
      take: 2,
    }));
    expect(result.items?.every((item) => item.source === 'installed' && item.userInstalled)).toBe(true);
  });

  it('uses botId descending to break equal installation timestamps', async () => {
    for (const botId of ['bot-a', 'bot-b', 'bot-c']) {
      store.bots.set(botId, botRow(botId));
      seedInstallation('user-1', botId);
    }

    const result = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 3, now });

    expect(result.items?.map((item) => item.botId)).toEqual(['bot-c', 'bot-b', 'bot-a']);
  });

  it('finds distinct public created bots through exact X, GitHub, and linked submission matches', async () => {
    store.identities.push(
      { userId: 'user-1', provider: 'x', handle: 'CaseDev' },
      { userId: 'user-1', provider: 'github', handle: 'RepoDev' },
      { userId: 'user-2', provider: 'x', handle: 'OtherDev' },
    );
    store.bots.set('x-bot', botRow('x-bot', { authorHandle: 'casedev' }));
    store.bots.set('github-bot', botRow('github-bot', { authorGithub: 'repodev' }));
    store.bots.set('submitted-bot', botRow('submitted-bot'));
    store.bots.set('both-bot', botRow('both-bot', { authorHandle: 'CASEDEV' }));
    store.bots.set('substring-bot', botRow('substring-bot', { authorHandle: 'casedev-extra' }));
    store.bots.set('substring-github', botRow('substring-github', { authorGithub: 'prefix-repodev' }));
    store.bots.set('private-bot', botRow('private-bot', { status: 'pending', authorHandle: 'casedev' }));
    store.bots.set('unreported-bot', botRow('unreported-bot', { authorHandle: 'casedev', reports: [] }));
    store.bots.set('other-user', botRow('other-user', { authorHandle: 'otherdev' }));
    store.submissions.push(
      { id: 'submission-1', submitterUserId: 'user-1', botId: 'submitted-bot' },
      { id: 'submission-2', submitterUserId: 'user-1', botId: 'both-bot' },
      { id: 'submission-3', submitterUserId: 'user-1', botId: null },
      { id: 'submission-4', submitterUserId: 'user-2', botId: 'other-user' },
    );

    const result = await listMyBots({ userId: 'user-1', view: 'created', locale: 'en', page: 1, pageSize: 50, now });

    expect(result.items?.map((item) => item.botId).sort()).toEqual([
      'both-bot', 'github-bot', 'submitted-bot', 'x-bot',
    ]);
    expect(result.total).toBe(4);
    expect(result.items?.every((item) => item.source === 'created')).toBe(true);
    const query = database.bot.findMany.mock.calls[0][0] as BotFindManyArgs;
    expect(query.distinct).toEqual(['id']);
    expect(query.orderBy).toEqual([
      { firstCitedAt: { sort: 'desc', nulls: 'last' } },
      { id: 'desc' },
    ]);
    const authorClause = query.where.OR?.find((clause) => 'id' in clause) as { id: { in: string[] } };
    expect(new Set(authorClause.id.in)).toEqual(new Set([
      'x-bot', 'both-bot', 'github-bot', 'private-bot', 'unreported-bot',
    ]));
    expect(query.where).toMatchObject({
      status: { in: ['active', 'archived'] },
      reports: { some: { status: 'published', isCurrent: true } },
      OR: expect.arrayContaining([
        { submissions: { some: { submitterUserId: 'user-1', botId: { not: null } } } },
      ]),
    });
    expect(database.$queryRaw.mock.calls.map(([strings, handle]) => [strings.join('?'), handle]))
      .toEqual(expect.arrayContaining([
        ['SELECT id FROM bots WHERE lower(author_handle) = lower(?)', 'casedev'],
        ['SELECT id FROM bots WHERE lower(author_github) = lower(?)', 'repodev'],
      ]));
    expect(JSON.stringify(query.where)).not.toMatch(/contains|startsWith|endsWith|mode/);
  });

  it('treats underscores literally in X handles for created totals and pagination', async () => {
    store.identities.push({ userId: 'user-1', provider: 'x', handle: 'Dev_1' });
    store.bots.set('exact-new', botRow('exact-new', {
      authorHandle: 'dev_1', firstCitedAt: new Date('2026-11-25T12:00:00Z'),
    }));
    store.bots.set('wildcard', botRow('wildcard', {
      authorHandle: 'devX1', firstCitedAt: new Date('2026-11-26T12:00:00Z'),
    }));
    store.bots.set('exact-old', botRow('exact-old', {
      authorHandle: 'DEV_1', firstCitedAt: new Date('2026-11-24T12:00:00Z'),
    }));

    const first = await listMyBots({ userId: 'user-1', view: 'created', locale: 'en', page: 1, pageSize: 1, now });
    const second = await listMyBots({ userId: 'user-1', view: 'created', locale: 'en', page: 2, pageSize: 1, now });

    expect(first).toMatchObject({ total: 2, hasMore: true });
    expect(first.items?.map((item) => item.botId)).toEqual(['exact-new']);
    expect(second).toMatchObject({ total: 2, hasMore: false });
    expect(second.items?.map((item) => item.botId)).toEqual(['exact-old']);
    expect(database.$queryRaw).toHaveBeenCalledWith(expect.anything(), 'dev_1');
  });

  it('orders created bots by firstCitedAt descending, nulls last, then id descending', async () => {
    store.identities.push({ userId: 'user-1', provider: 'x', handle: 'developer' });
    for (const [id, firstCitedAt] of [
      ['bot-a', new Date('2026-11-20T12:00:00Z')],
      ['bot-b', new Date('2026-11-20T12:00:00Z')],
      ['bot-c', new Date('2026-11-24T12:00:00Z')],
      ['bot-d', null],
    ] as const) {
      store.bots.set(id, botRow(id, { authorHandle: 'developer', firstCitedAt }));
    }

    const result = await listMyBots({ userId: 'user-1', view: 'created', locale: 'en', page: 1, pageSize: 50, now });

    expect(result.items?.map((item) => item.botId)).toEqual(['bot-c', 'bot-b', 'bot-a', 'bot-d']);
  });

  it('delegates bookmarked view and preserves D42 summaries, ranks, and installation state', async () => {
    store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', summaryZhProofread: false }));
    store.bots.set('bot-2', botRow('bot-2', { summaryZh: null, summaryZhProofread: false }));
    seedBookmark('user-1', 'bot-1', new Date('2026-11-25T13:00:00Z'));
    seedBookmark('user-1', 'bot-2', new Date('2026-11-25T12:00:00Z'));
    seedInstallation('user-1', 'bot-2');
    store.revisions.set('2026-11-25', [2]);
    store.rankings.push({
      snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 2,
      boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 4,
    });

    const result = await listMyBots({ userId: 'user-1', view: 'bookmarked', locale: 'zh', page: 1, pageSize: 50, now });

    expect(database.bookmark.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 'user-1',
        bot: {
          status: { in: ['active', 'archived'] },
          reports: { some: { status: 'published', isCurrent: true } },
        },
      },
    }));
    expect(result.items).toEqual([
      expect.objectContaining({
        source: 'bookmarked', botId: 'bot-1', summary: '中文 bot-1',
        isSummaryMachineTranslated: true, rank: 4, userInstalled: false,
      }),
      expect.objectContaining({
        source: 'bookmarked', botId: 'bot-2', summary: 'English bot-2',
        isSummaryMachineTranslated: false, rank: null, userInstalled: true,
      }),
    ]);
    expect(JSON.stringify(result)).not.toContain('bookmarkedAt');
  });

  it('returns machine-translation labels only for Chinese summaries across installed and created views', async () => {
    store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', summaryZhProofread: false }));
    seedInstallation('user-1', 'bot-1');
    const zh = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'zh', page: 1, pageSize: 10, now });
    const en = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 10, now });
    expect(zh.items?.[0]).toMatchObject({ summary: '中文 bot-1', isSummaryMachineTranslated: true });
    expect(en.items?.[0]).toMatchObject({ summary: 'English bot-1', isSummaryMachineTranslated: false });
  });

  it('uses current report safety and today\'s latest all-time rank, null for red and absent ranks', async () => {
    store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', reports: [reportRow({ safetyLevel: 'red' })] }));
    store.bots.set('bot-2', botRow('bot-2'));
    store.bots.set('bot-3', botRow('bot-3'));
    seedInstallation('user-1', 'bot-1');
    seedInstallation('user-1', 'bot-2');
    seedInstallation('user-1', 'bot-3');
    store.revisions.set('2026-11-25', [1, 4]);
    store.revisions.set('2026-11-24', [9]);
    store.rankings.push(
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 7 },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'all_time', categoryKey: '_all', botId: 'bot-2', rank: 3 },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'all_time', categoryKey: '_all', botId: 'bot-3', rank: null },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 1, boardType: 'all_time', categoryKey: '_all', botId: 'bot-2', rank: 99 },
      { snapshotDate: new Date('2026-11-24T00:00:00Z'), revision: 9, boardType: 'all_time', categoryKey: '_all', botId: 'bot-2', rank: 1 },
      { snapshotDate: new Date('2026-11-25T00:00:00Z'), revision: 4, boardType: 'new', categoryKey: '_all', botId: 'bot-2', rank: 2 },
    );

    const result = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 50, now });

    expect(result.items?.find((item) => item.botId === 'bot-1')).toMatchObject({ safetyLevel: 'red', rank: null });
    expect(result.items?.find((item) => item.botId === 'bot-2')).toMatchObject({ safetyLevel: 'yellow', rank: 3 });
    expect(result.items?.find((item) => item.botId === 'bot-3')).toMatchObject({ rank: null });
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-25T00:00:00.000Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        snapshotDate: new Date('2026-11-25T00:00:00.000Z'), revision: 4,
        boardType: 'all_time', categoryKey: '_all', botId: { in: ['bot-3', 'bot-2', 'bot-1'] },
      },
      select: { botId: true, rank: true },
    });
  });

  it('returns null ranks and avoids snapshot reads when today has no revision or the page is empty', async () => {
    seedInstallation('user-1', 'bot-1');
    store.revisions.set('2026-11-24', [9]);
    const result = await listMyBots({ userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 10, now });
    expect(result.items?.[0].rank).toBeNull();
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const empty = await listMyBots({ userId: 'user-2', view: 'installed', locale: 'en', page: 1, pageSize: 10, now });
    expect(empty).toEqual({ items: [], total: 0, hasMore: false });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it('honors the injected now for UTC snapshot dates', async () => {
    seedInstallation('user-1', 'bot-1');
    store.revisions.set('2026-11-26', [3]);
    store.rankings.push({
      snapshotDate: new Date('2026-11-26T00:00:00Z'), revision: 3,
      boardType: 'all_time', categoryKey: '_all', botId: 'bot-1', rank: 5,
    });
    const result = await listMyBots({
      userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 10,
      now: new Date('2026-11-25T23:30:00.000-02:00'),
    });
    expect(result.items?.[0].rank).toBe(5);
  });

  it('paginates followed developers with deterministic ties and exact public bot counts', async () => {
    store.bots.set('x-public', botRow('x-public', { authorHandle: 'Developer' }));
    store.bots.set('x-archived', botRow('x-archived', { status: 'archived', authorHandle: 'DEVELOPER' }));
    store.bots.set('x-private', botRow('x-private', { status: 'taken_down', authorHandle: 'developer' }));
    store.bots.set('x-unreported', botRow('x-unreported', { authorHandle: 'developer', reports: [] }));
    store.bots.set('x-substring', botRow('x-substring', { authorHandle: 'developer-extra' }));
    store.bots.set('github-public', botRow('github-public', { authorGithub: 'RepoDev' }));
    store.bots.set('github-substring', botRow('github-substring', { authorGithub: 'my-repodev' }));
    seedFollow('user-1', 'x', 'alpha', new Date('2026-11-24T12:00:00Z'));
    seedFollow('user-1', 'x', 'developer', now);
    seedFollow('user-1', 'github', 'repodev', now);
    seedFollow('user-1', 'x', 'zeta', now);
    seedFollow('user-2', 'x', 'developer', new Date('2026-11-30T12:00:00Z'));

    const result = await listMyBots({ userId: 'user-1', view: 'developers', locale: 'en', page: 2, pageSize: 2, now });

    expect(result).toEqual({
      items: [
        { provider: 'github', handle: 'repodev', followedAt: now.toISOString(), botCount: 1 },
        { provider: 'x', handle: 'alpha', followedAt: '2026-11-24T12:00:00.000Z', botCount: 0 },
      ],
      total: 4,
      hasMore: false,
    });
    expect(database.developerFollow.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { provider: true, handleNormalized: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { provider: 'asc' }, { handleNormalized: 'asc' }],
      skip: 2,
      take: 2,
    });
    expect(database.bot.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        id: { in: ['github-public'] },
      },
    });
    expect(database.bot.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        id: { in: [] },
      },
    });
  });

  it('counts only public exact author matches for each followed provider', async () => {
    store.bots.set('x-public', botRow('x-public', { authorHandle: 'Developer' }));
    store.bots.set('x-archived', botRow('x-archived', { status: 'archived', authorHandle: 'DEVELOPER' }));
    store.bots.set('x-private', botRow('x-private', { status: 'taken_down', authorHandle: 'developer' }));
    store.bots.set('x-unreported', botRow('x-unreported', { authorHandle: 'developer', reports: [] }));
    store.bots.set('x-substring', botRow('x-substring', { authorHandle: 'developer-extra' }));
    store.bots.set('github-public', botRow('github-public', { authorGithub: 'RepoDev' }));
    store.bots.set('github-substring', botRow('github-substring', { authorGithub: 'my-repodev' }));
    seedFollow('user-1', 'x', 'developer');
    seedFollow('user-1', 'github', 'repodev');

    const result = await listMyBots({ userId: 'user-1', view: 'developers', locale: 'en', page: 1, pageSize: 10, now });

    expect(result.items).toEqual([
      { provider: 'x', handle: 'developer', followedAt: now.toISOString(), botCount: 2 },
      { provider: 'github', handle: 'repodev', followedAt: now.toISOString(), botCount: 1 },
    ]);
    expect(database.bot.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        id: { in: ['x-public', 'x-archived', 'x-private', 'x-unreported'] },
      },
    });
    expect(database.bot.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        id: { in: ['github-public'] },
      },
    });
  });

  it('treats underscores literally in followed X handles when counting public bots', async () => {
    store.bots.set('exact', botRow('exact', { authorHandle: 'Dev_1' }));
    store.bots.set('wildcard', botRow('wildcard', { authorHandle: 'devX1' }));
    seedFollow('user-1', 'x', 'dev_1');

    const result = await listMyBots({ userId: 'user-1', view: 'developers', locale: 'en', page: 1, pageSize: 10, now });

    expect(result.items).toEqual([
      { provider: 'x', handle: 'dev_1', followedAt: now.toISOString(), botCount: 1 },
    ]);
    expect(database.$queryRaw).toHaveBeenCalledWith(expect.anything(), 'dev_1');
    expect(database.bot.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        id: { in: ['exact'] },
      },
    });
  });

  it('returns installation state for created bots and excludes private fields from every Bot view', async () => {
    store.identities.push({ userId: 'user-1', provider: 'x', handle: 'developer' });
    store.bots.set('bot-1', botRow('bot-1', { slug: 'example-bot', authorHandle: 'developer' }));
    seedInstallation('user-1', 'bot-1');

    for (const view of ['created', 'installed', 'bookmarked'] as const) {
      if (view === 'bookmarked') seedBookmark('user-1', 'bot-1');
      const result = await listMyBots({ userId: 'user-1', view, locale: 'en', page: 1, pageSize: 10, now });
      expect(result.items?.[0].userInstalled).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(
        /rawStorageKey|raw_storage_key|raw\/|privateConfig|private-config|providerUserId|contactEmail|rejectReason|submittedUrl/,
      );
    }
    const queries = JSON.stringify([
      ...database.bot.findMany.mock.calls,
      ...database.bookmark.findMany.mock.calls,
      ...database.userBotInstallation.findMany.mock.calls,
    ]);
    expect(queries).not.toMatch(/rawStorageKey|raw_storage_key|privateConfig|contactEmail|rejectReason/);
  });

  it('returns an empty result for every view without private-user leakage', async () => {
    for (const view of ['created', 'installed', 'bookmarked', 'developers'] as const) {
      const result = await listMyBots({ userId: 'empty-user', view, locale: 'en', page: 1, pageSize: 10, now });
      expect(result).toEqual({ items: [], total: 0, hasMore: false });
    }
  });
});
