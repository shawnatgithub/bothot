import { beforeEach, describe, expect, it, vi } from 'vitest';

interface ReportRow {
  id: string;
  botId: string;
  botVersionId: string;
  safetyLevel: 'green' | 'yellow' | 'gray' | 'red';
  ruleHits: Array<{
    rule_id?: string;
    ruleId?: string;
    evidence_en?: string;
    evidenceEn?: string;
    evidence_zh?: string | null;
    evidenceZh?: string | null;
  }>;
  status: 'draft' | 'in_review' | 'published' | 'superseded';
  isCurrent: boolean;
  rawStorageKey?: string;
}

interface BotRow {
  id: string;
  slug: string;
  authorHandle: string | null;
  status: 'pending' | 'active' | 'archived' | 'rejected' | 'taken_down';
  reports: ReportRow[];
  rawStorageKey?: string;
  privateConfig?: string;
}

interface AppealRow {
  id: string;
  botId: string;
  reportId: string;
  botVersionId: string;
  userId: string;
  xHandle: string;
  contactEmail: string | null;
  ruleIds: string[];
  reason: string;
  attachments: string[];
  status: 'open' | 'upheld' | 'revised' | 'superseded';
  supersededReason: 'config_changed' | 'archived' | 'taken_down' | null;
  resolutionEn: string | null;
  resolutionZh: string | null;
  openedAt: Date;
  dueAt: Date;
  resolvedAt: Date | null;
  resolvedById: string | null;
}

const store = vi.hoisted(() => ({
  bots: new Map<string, BotRow>(),
  appeals: new Map<string, AppealRow>(),
  identities: new Map<string, string | null>(),
  lockQueues: new Map<string, Promise<void>>(),
  heldLocks: new Set<string>(),
  events: [] as string[],
  nextAppealId: 1,
  lastCreateId: null as string | null,
  createFailure: null as Error | null,
  lockFailure: null as Error | null,
}));

const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  userIdentity: { findFirst: vi.fn() },
  appeal: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { createAppeal, evaluateAppealCooldown, listAppeals } from '@/lib/public-api/appeal';

type TestTransaction = {
  $queryRaw: typeof database.$queryRaw;
  bot: typeof database.bot;
  user: typeof database.user;
  userIdentity: typeof database.userIdentity;
  appeal: typeof database.appeal;
};

interface AppealCreateArgs {
  data: {
    botId: string;
    reportId: string;
    botVersionId: string;
    userId: string;
    xHandle: string;
    contactEmail: string | null;
    ruleIds: string[];
    reason: string;
    attachments: string[];
    status: 'open';
    openedAt: Date;
    dueAt: Date;
  };
}

interface AppealFindFirstArgs {
  where: { botId: string; status: 'open' };
  orderBy?: [{ openedAt: 'desc' }, { id: 'desc' }];
}

interface AppealFindManyArgs {
  where: {
    userId: string;
    botVersionId?: string;
    status?: 'upheld';
    ruleIds?: { hasSome: string[] };
  };
  orderBy?: [{ openedAt: 'desc' }, { id: 'desc' }];
  skip?: number;
  take?: number;
}

const now = new Date('2026-11-25T12:00:00.000Z');

function reportRow(overrides: Partial<ReportRow> = {}): ReportRow {
  return {
    id: 'report-1',
    botId: 'bot-1',
    botVersionId: 'version-1',
    safetyLevel: 'yellow',
    ruleHits: [
      { rule_id: 'R-01', evidence_en: 'Rule one', evidence_zh: '规则一' },
      { ruleId: 'R-02', evidenceEn: 'Rule two', evidenceZh: null },
    ],
    status: 'published',
    isCurrent: true,
    rawStorageKey: 'raw/bot-1/version-1',
    ...overrides,
  };
}

function botRow(overrides: Partial<BotRow> = {}): BotRow {
  return {
    id: 'bot-1',
    slug: 'example-bot',
    authorHandle: 'authorhandle',
    status: 'active',
    reports: [reportRow()],
    rawStorageKey: 'raw/bot-1/version-1',
    privateConfig: 'private-configuration',
    ...overrides,
  };
}

function appealRow(id: string, overrides: Partial<AppealRow> = {}): AppealRow {
  return {
    id,
    botId: 'bot-1',
    reportId: 'report-1',
    botVersionId: 'version-1',
    userId: 'user-1',
    xHandle: 'authorhandle',
    contactEmail: null,
    ruleIds: ['R-01'],
    reason: 'Please review this rule.',
    attachments: [],
    status: 'open',
    supersededReason: null,
    resolutionEn: null,
    resolutionZh: null,
    openedAt: now,
    dueAt: new Date('2026-12-02T12:00:00.000Z'),
    resolvedAt: null,
    resolvedById: null,
    ...overrides,
  };
}

function seedBot(overrides: Partial<BotRow> = {}): void {
  const bot = botRow(overrides);
  store.bots.set(bot.id, bot);
}

function seedAppeal(appeal: AppealRow): void {
  store.appeals.set(appeal.id, appeal);
}

function assertBotLock(botId: string): void {
  if (!store.heldLocks.has(`appeal:${botId}`)) {
    throw new Error('appeal state was accessed before its Bot lock');
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  store.bots.clear();
  store.appeals.clear();
  store.identities.clear();
  store.lockQueues.clear();
  store.heldLocks.clear();
  store.events.length = 0;
  store.nextAppealId = 1;
  store.lastCreateId = null;
  store.createFailure = null;
  store.lockFailure = null;
  seedBot();
  store.identities.set('user-1', 'AuthorHandle');
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });

  database.bot.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    assertBotLock(where.id);
    store.events.push(`bot:read:${where.id}`);
    const bot = store.bots.get(where.id);
    if (!bot) return null;
    return {
      ...bot,
      reports: bot.reports.filter((report) => report.status === 'published' && report.isCurrent),
    };
  });

  database.userIdentity.findFirst.mockImplementation(async ({ where }: {
    where: { userId: string; provider: 'x' };
  }) => {
    assertBotLock('bot-1');
    store.events.push(`identity:read:${where.userId}`);
    const handle = store.identities.get(where.userId);
    return handle ? { handle } : null;
  });

  database.appeal.findFirst.mockImplementation(async (args: AppealFindFirstArgs) => {
    assertBotLock(args.where.botId);
    store.events.push(`appeal:open-read:${args.where.botId}`);
    return [...store.appeals.values()]
      .filter((appeal) => appeal.botId === args.where.botId && appeal.status === args.where.status)
      .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime() || b.id.localeCompare(a.id))[0]
      ?? null;
  });

  database.appeal.findMany.mockImplementation(async (args: AppealFindManyArgs) => {
    if (args.where.botVersionId) {
      assertBotLock('bot-1');
      store.events.push(`appeal:cooldown-read:${args.where.userId}`);
      return [...store.appeals.values()].filter((appeal) => (
        appeal.userId === args.where.userId
        && appeal.botVersionId === args.where.botVersionId
        && appeal.status === args.where.status
        && appeal.ruleIds.some((ruleId) => args.where.ruleIds?.hasSome.includes(ruleId))
      ));
    }

    store.events.push(`appeal:list-read:${args.where.userId}`);
    return [...store.appeals.values()]
      .filter((appeal) => appeal.userId === args.where.userId)
      .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime() || b.id.localeCompare(a.id))
      .slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? 50))
      .map((appeal) => ({
        ...appeal,
        bot: store.bots.get(appeal.botId) ? { slug: store.bots.get(appeal.botId)?.slug } : null,
      }));
  });

  database.appeal.count.mockImplementation(async ({ where }: { where: { userId: string } }) => {
    store.events.push(`appeal:list-count:${where.userId}`);
    return [...store.appeals.values()].filter((appeal) => appeal.userId === where.userId).length;
  });

  database.appeal.create.mockImplementation(async ({ data }: AppealCreateArgs) => {
    assertBotLock(data.botId);
    const id = `appeal-${store.nextAppealId++}`;
    store.lastCreateId = id;
    const appeal: AppealRow = {
      ...data,
      id,
      ruleIds: [...data.ruleIds],
      attachments: [...data.attachments],
      supersededReason: null,
      resolutionEn: null,
      resolutionZh: null,
      resolvedAt: null,
      resolvedById: null,
    };
    store.appeals.set(id, appeal);
    store.events.push(`appeal:create:${id}`);
    if (store.createFailure) throw store.createFailure;
    return { ...appeal };
  });

  database.$transaction.mockImplementation(async (operation: (tx: TestTransaction) => Promise<unknown>) => {
    const createdIds = new Set<string>();
    let releaseLock: (() => void) | undefined;
    let lockQueue: Promise<void> | undefined;
    let acquiredNamespace: string | null = null;
    const queryRaw = vi.fn(async (strings: TemplateStringsArray, value: string) => {
      if (strings.join('?').includes('SELECT id FROM users')) {
        store.events.push(`user-lock:${value}`);
        return [{ id: value }];
      }
      const namespace = value;
      store.events.push(`lock:${namespace}`);
      if (store.lockFailure) throw store.lockFailure;
      const previous = store.lockQueues.get(namespace) ?? Promise.resolve();
      lockQueue = new Promise<void>((resolve) => { releaseLock = resolve; });
      store.lockQueues.set(namespace, lockQueue);
      await previous;
      acquiredNamespace = namespace;
      store.heldLocks.add(namespace);
      return [];
    });
    const create = vi.fn(async (args: AppealCreateArgs) => {
      try {
        return await database.appeal.create(args);
      } catch (error) {
        if (store.lastCreateId) createdIds.add(store.lastCreateId);
        throw error;
      }
    });
    const tx: TestTransaction = {
      $queryRaw: queryRaw,
      bot: database.bot,
      user: database.user,
      userIdentity: database.userIdentity,
      appeal: {
        findFirst: database.appeal.findFirst,
        findMany: database.appeal.findMany,
        count: database.appeal.count,
        create,
      },
    };

    store.events.push('transaction:start');
    try {
      const result = await operation(tx);
      store.events.push('transaction:commit');
      return result;
    } catch (error) {
      for (const id of createdIds) store.appeals.delete(id);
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

describe('evaluateAppealCooldown', () => {
  it('applies cooldown only to upheld appeals for the current version and intersecting rule', () => {
    const result = evaluateAppealCooldown({
      appeals: [{
        status: 'upheld',
        botVersionId: 'version-1',
        ruleIds: ['R-01'],
        resolvedAt: new Date('2026-11-10T00:00:00Z'),
      }],
      botVersionId: 'version-1',
      ruleIds: ['R-01'],
      now: new Date('2026-11-25T00:00:00Z'),
    });

    expect(result).toBe('2026-12-10T00:00:00.000Z');
  });

  it('ignores revised, superseded, unresolved, other-version, and disjoint-rule appeals', () => {
    const result = evaluateAppealCooldown({
      appeals: [
        { status: 'revised', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt: now },
        { status: 'superseded', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt: now },
        { status: 'open', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt: now },
        { status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt: null },
        { status: 'upheld', botVersionId: 'version-2', ruleIds: ['R-01'], resolvedAt: now },
        { status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-02'], resolvedAt: now },
      ],
      botVersionId: 'version-1',
      ruleIds: ['R-01'],
      now,
    });

    expect(result).toBeNull();
  });

  it('uses the maximum resolvedAt plus thirty days among all related upheld appeals', () => {
    const result = evaluateAppealCooldown({
      appeals: [
        { status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt: new Date('2026-11-10T00:00:00Z') },
        { status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-02'], resolvedAt: new Date('2026-11-20T00:00:00Z') },
        { status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-03'], resolvedAt: new Date('2026-11-01T00:00:00Z') },
      ],
      botVersionId: 'version-1',
      ruleIds: ['R-02', 'R-01'],
      now,
    });

    expect(result).toBe('2026-12-20T00:00:00.000Z');
  });

  it.each([
    new Date('2026-10-26T12:00:00.000Z'),
    new Date('2026-10-01T12:00:00.000Z'),
  ])('returns null when the thirty-day cutoff has elapsed at %s', (resolvedAt) => {
    expect(evaluateAppealCooldown({
      appeals: [{ status: 'upheld', botVersionId: 'version-1', ruleIds: ['R-01'], resolvedAt }],
      botVersionId: 'version-1',
      ruleIds: ['R-01'],
      now,
    })).toBeNull();
  });
});

describe('createAppeal', () => {
  const payload = {
    botId: 'bot-1',
    ruleIds: ['R-02'],
    reason: 'Please review this audit rule.',
  };

  it('rejects a deleted user before acquiring the Bot lock or reading identity', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    await expect(createAppeal({ userId: 'user-1', payload, now }))
      .rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(store.events).toContain('user-lock:user-1');
    expect(store.events).not.toContain('lock:appeal:bot-1');
    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findMany).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
    expect(store.appeals.size).toBe(0);
    expect(store.heldLocks.size).toBe(0);
  });

  it('creates an open appeal with a seven-day due date after Bot-locked eligibility checks', async () => {
    const result = await createAppeal({
      userId: 'user-1',
      payload: { ...payload, contactEmail: '', attachments: ['https://example.test/evidence'] },
      now,
    });

    expect(result).toEqual({
      id: 'appeal-1',
      status: 'open',
      openedAt: '2026-11-25T12:00:00.000Z',
      dueAt: '2026-12-02T12:00:00.000Z',
    });
    expect(store.appeals.get('appeal-1')).toEqual({
      id: 'appeal-1',
      botId: 'bot-1',
      reportId: 'report-1',
      botVersionId: 'version-1',
      userId: 'user-1',
      xHandle: 'AuthorHandle',
      contactEmail: null,
      ruleIds: ['R-02'],
      reason: 'Please review this audit rule.',
      attachments: ['https://example.test/evidence'],
      status: 'open',
      supersededReason: null,
      resolutionEn: null,
      resolutionZh: null,
      openedAt: now,
      dueAt: new Date('2026-12-02T12:00:00.000Z'),
      resolvedAt: null,
      resolvedById: null,
    });
    expect(database.appeal.create).toHaveBeenCalledWith({
      data: {
        botId: 'bot-1',
        reportId: 'report-1',
        botVersionId: 'version-1',
        userId: 'user-1',
        xHandle: 'AuthorHandle',
        contactEmail: null,
        ruleIds: ['R-02'],
        reason: 'Please review this audit rule.',
        attachments: ['https://example.test/evidence'],
        status: 'open',
        openedAt: now,
        dueAt: new Date('2026-12-02T12:00:00.000Z'),
      },
      select: { id: true, status: true, openedAt: true, dueAt: true },
    });
    expect(store.events[0]).toBe('transaction:start');
    expect(store.events[1]).toBe('user-lock:user-1');
    expect(store.events[2]).toBe('lock:appeal:bot-1');
    expect(store.events.indexOf('user-lock:user-1')).toBeLessThan(
      store.events.indexOf('lock:appeal:bot-1'),
    );
    expect(store.events.indexOf('lock:appeal:bot-1')).toBeLessThan(store.events.indexOf('bot:read:bot-1'));
    expect(store.events.indexOf('identity:read:user-1')).toBeLessThan(store.events.indexOf('appeal:open-read:bot-1'));
    expect(store.events.indexOf('appeal:open-read:bot-1')).toBeLessThan(store.events.indexOf('appeal:cooldown-read:user-1'));
    expect(store.events).toContain('transaction:commit');
    expect(store.heldLocks.size).toBe(0);
  });

  it.each(['active', 'archived'] as const)('allows a public %s Bot', async (status) => {
    seedBot({ status });

    await expect(createAppeal({ userId: 'user-1', payload, now })).resolves.toMatchObject({
      id: 'appeal-1', status: 'open',
    });
  });

  it.each(['pending', 'rejected', 'taken_down'] as const)('returns 404 for a %s Bot before author checks', async (status) => {
    seedBot({ status });

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'not_found', status: 404,
    });

    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('returns 404 when the Bot does not exist', async () => {
    store.bots.clear();

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'not_found', status: 404,
    });

    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it.each([
    { reports: [] },
    { reports: [reportRow({ status: 'draft' })] },
    { reports: [reportRow({ isCurrent: false })] },
  ])('returns 404 when no current published report is available', async ({ reports }) => {
    seedBot({ reports });

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'not_found', status: 404,
    });

    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('rejects a green current report before identity or appeal reads', async () => {
    seedBot({ reports: [reportRow({ safetyLevel: 'green' })] });

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'not_appealable', status: 422,
    });

    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('rejects the whole request when any rule is absent from the current report', async () => {
    await expect(createAppeal({
      userId: 'user-1', payload: { ...payload, ruleIds: ['R-01', 'R-99'] }, now,
    })).rejects.toMatchObject({ code: 'invalid_rule', status: 422 });

    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'missing X identity', handle: null, authorHandle: 'authorhandle' },
    { label: 'mismatched X handle', handle: 'someone-else', authorHandle: 'authorhandle' },
    { label: 'missing Bot author handle', handle: 'AuthorHandle', authorHandle: null },
  ])('requires automatic author verification for a $label', async ({ handle, authorHandle }) => {
    store.identities.set('user-1', handle);
    seedBot({ authorHandle });

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'manual_verification_required', status: 422,
    });

    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('blocks a second open appeal for the same Bot with only its safe identifier', async () => {
    seedAppeal(appealRow('appeal-open', { userId: 'user-2' }));

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'conflict', status: 409, details: { appealId: 'appeal-open' },
    });

    expect(database.appeal.findMany).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('returns the maximum current-version intersecting-rule upheld cooldown', async () => {
    seedAppeal(appealRow('upheld-old', {
      status: 'upheld',
      ruleIds: ['R-01'],
      resolvedAt: new Date('2026-11-10T00:00:00Z'),
    }));
    seedAppeal(appealRow('upheld-new', {
      status: 'upheld',
      ruleIds: ['R-02'],
      resolvedAt: new Date('2026-11-20T00:00:00Z'),
    }));

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toMatchObject({
      code: 'conflict',
      status: 409,
      details: { cooldownUntil: '2026-12-20T00:00:00.000Z' },
    });

    expect(database.appeal.create).not.toHaveBeenCalled();
  });

  it('allows creation after cooldown and ignores other users, versions, and non-upheld outcomes', async () => {
    seedAppeal(appealRow('expired', {
      status: 'upheld', resolvedAt: new Date('2026-10-01T00:00:00Z'),
    }));
    seedAppeal(appealRow('other-user', {
      status: 'upheld', userId: 'user-2', resolvedAt: now,
    }));
    seedAppeal(appealRow('other-version', {
      status: 'upheld', botVersionId: 'version-2', resolvedAt: now,
    }));
    seedAppeal(appealRow('revised', {
      status: 'revised', resolvedAt: now,
    }));

    await expect(createAppeal({ userId: 'user-1', payload, now })).resolves.toMatchObject({
      id: 'appeal-1', status: 'open',
    });
  });

  it('does not read or mutate appeal state when advisory locking fails', async () => {
    const failure = new Error('lock unavailable');
    store.lockFailure = failure;

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toBe(failure);

    expect(database.bot.findUnique).not.toHaveBeenCalled();
    expect(database.userIdentity.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.findFirst).not.toHaveBeenCalled();
    expect(database.appeal.create).not.toHaveBeenCalled();
    expect(store.events).toContain('transaction:rollback');
  });

  it('rolls back a failed appeal creation and releases the Bot lock', async () => {
    const failure = new Error('appeal write failed');
    store.createFailure = failure;

    await expect(createAppeal({ userId: 'user-1', payload, now })).rejects.toBe(failure);

    expect(store.appeals.size).toBe(0);
    expect(store.events).toContain('transaction:rollback');
    expect(store.heldLocks.size).toBe(0);
    expect(store.lockQueues.size).toBe(0);
  });

  it('serializes concurrent appeals so only one open appeal can be created', async () => {
    const results = await Promise.allSettled([
      createAppeal({ userId: 'user-1', payload, now }),
      createAppeal({ userId: 'user-1', payload, now }),
    ]);

    expect(results[0]).toMatchObject({ status: 'fulfilled', value: { id: 'appeal-1' } });
    expect(results[1]).toMatchObject({
      status: 'rejected',
      reason: { code: 'conflict', status: 409, details: { appealId: 'appeal-1' } },
    });
    expect(store.appeals.size).toBe(1);
    expect(database.appeal.create).toHaveBeenCalledTimes(1);
    expect(store.heldLocks.size).toBe(0);
    expect(store.lockQueues.size).toBe(0);
  });
});

describe('listAppeals', () => {
  it('returns only the current user appeals ordered by openedAt then id descending', async () => {
    seedAppeal(appealRow('appeal-a', { openedAt: now }));
    seedAppeal(appealRow('appeal-z', { openedAt: now }));
    seedAppeal(appealRow('appeal-old', { openedAt: new Date('2026-11-24T12:00:00Z') }));
    seedAppeal(appealRow('appeal-other', {
      userId: 'user-2', openedAt: new Date('2026-11-26T12:00:00Z'),
    }));

    const firstPage = await listAppeals({ userId: 'user-1', locale: 'en', page: 1, pageSize: 2 });
    const secondPage = await listAppeals({ userId: 'user-1', locale: 'en', page: 2, pageSize: 2 });

    expect(firstPage.items.map((item) => item.id)).toEqual(['appeal-z', 'appeal-a']);
    expect(firstPage).toMatchObject({ total: 3, hasMore: true });
    expect(secondPage.items.map((item) => item.id)).toEqual(['appeal-old']);
    expect(secondPage).toMatchObject({ total: 3, hasMore: false });
    expect(database.appeal.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1' },
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 2,
    }));
    expect(database.appeal.count).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  });

  it('localizes resolutions with English fallback and preserves null open resolutions', async () => {
    seedAppeal(appealRow('zh', {
      status: 'revised',
      resolutionEn: 'English resolution',
      resolutionZh: '中文结案',
      resolvedAt: now,
      openedAt: new Date('2026-11-25T13:00:00Z'),
    }));
    seedAppeal(appealRow('fallback', {
      status: 'upheld',
      resolutionEn: 'English fallback',
      resolutionZh: '   ',
      resolvedAt: now,
      openedAt: new Date('2026-11-25T12:00:00Z'),
    }));
    seedAppeal(appealRow('open', { openedAt: new Date('2026-11-25T11:00:00Z') }));

    const result = await listAppeals({ userId: 'user-1', locale: 'zh', page: 1, pageSize: 10 });

    expect(result.items.map((item) => item.resolution)).toEqual([
      '中文结案', 'English fallback', null,
    ]);
    expect(result.items[2].resolvedAt).toBeNull();
  });

  it('maps only DTO fields and never selects or returns private appeal or raw storage data', async () => {
    seedAppeal(appealRow('appeal-1', {
      status: 'upheld',
      contactEmail: 'private@example.test',
      reason: 'private appeal reason',
      attachments: ['https://example.test/private'],
      resolutionEn: 'Public resolution',
      resolvedAt: now,
      resolvedById: 'reviewer-1',
    }));

    const result = await listAppeals({ userId: 'user-1', locale: 'en', page: 1, pageSize: 10 });

    expect(result.items).toEqual([{
      id: 'appeal-1',
      botId: 'bot-1',
      botSlug: 'example-bot',
      status: 'upheld',
      ruleIds: ['R-01'],
      openedAt: '2026-11-25T12:00:00.000Z',
      dueAt: '2026-12-02T12:00:00.000Z',
      resolvedAt: '2026-11-25T12:00:00.000Z',
      resolution: 'Public resolution',
    }]);
    expect(JSON.stringify(result)).not.toMatch(
      /xHandle|contactEmail|private@example|private appeal reason|attachments|reportId|botVersionId|userId|resolvedById|rawStorageKey|raw_storage_key|raw\/|privateConfig/,
    );
    expect(JSON.stringify(database.appeal.findMany.mock.calls)).not.toMatch(
      /xHandle|contactEmail|reason|attachments|reportId|botVersionId|resolvedById|rawStorageKey|raw_storage_key|privateConfig/,
    );
    expect(JSON.stringify(database.bot.findUnique.mock.calls)).not.toMatch(
      /rawStorageKey|raw_storage_key|privateConfig/,
    );
  });

  it('returns an empty page for a user with no appeals', async () => {
    seedAppeal(appealRow('other', { userId: 'user-2' }));

    await expect(listAppeals({ userId: 'user-1', locale: 'en', page: 1, pageSize: 50 })).resolves.toEqual({
      items: [], total: 0, hasMore: false,
    });
  });
});
