import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  loadTrackingConfig: vi.fn(),
  checkRateLimit: vi.fn(),
  claimDedup: vi.fn(),
  releaseDedup: vi.fn(),
}));
const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  outboundClickEvent: { create: vi.fn() },
  $queryRaw: vi.fn(),
  inSiteMetricsDaily: { upsert: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/tracking/config', () => ({ loadTrackingConfig: boundary.loadTrackingConfig }));
vi.mock('@/lib/tracking/redis', () => ({
  checkRateLimit: boundary.checkRateLimit,
  claimDedup: boundary.claimDedup,
  releaseDedup: boundary.releaseDedup,
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { BotNotActiveError, trackOutbound } from '../../../src/lib/tracking/outbound';
import { hashDedup, hashRateLimitIp } from '../../../src/lib/tracking/privacy';

const payload = {
  botId: 'bot-1',
  sourcePage: 'detail',
  navSource: 'board',
  locale: 'en',
  sessionId: ' session-1 ',
  referrer: 'https://user:pass@example.com/path?q=private#hash',
} as const;
const context = {
  ip: '203.0.113.7',
  userAgent: 'Mozilla/5.0',
  cookieHeader: null,
  userId: null,
  userRole: null,
  now: new Date('2026-11-25T12:00:00Z'),
} as const;
const secret = 'unit-test-secret-that-is-at-least-32-chars';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('TRACKING_HASH_SECRET', secret);
  boundary.loadTrackingConfig.mockResolvedValue({
    rateLimitPerMinute: 30,
    internalIps: [],
  });
  boundary.checkRateLimit.mockResolvedValue('allowed');
  boundary.claimDedup.mockResolvedValue({ status: 'claimed', token: 'claim-token' });
  boundary.releaseDedup.mockResolvedValue(undefined);
  database.bot.findUnique.mockResolvedValue({ id: 'bot-1', status: 'active' });
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
  database.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
  database.outboundClickEvent.create.mockResolvedValue({ id: 'event-1' });
  database.inSiteMetricsDaily.upsert.mockResolvedValue({});
  database.$transaction.mockImplementation(async (operation) => operation(database));
});

afterEach(() => vi.unstubAllEnvs());

describe('trackOutbound', () => {
  it('writes a valid organic event and daily metric in one transaction', async () => {
    await expect(trackOutbound({ payload, context })).resolves.toEqual({
      recorded: true,
      entryType: 'organic',
      isDuplicate: false,
      isExcluded: false,
      excludeReason: null,
    });

    expect(boundary.checkRateLimit).toHaveBeenCalledWith(
      hashRateLimitIp(context.ip, secret),
      30,
    );
    expect(boundary.claimDedup).toHaveBeenCalledWith(
      payload.botId,
      hashDedup(context.ip, payload.sessionId, secret),
    );
    expect(database.outboundClickEvent.create).toHaveBeenCalledWith({
      data: {
        botId: 'bot-1',
        userId: null,
        sessionId: 'session-1',
        ipHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        entryType: 'organic',
        sourcePage: 'detail',
        boardType: null,
        rankPosition: null,
        locale: 'en',
        referrer: 'https://example.com/path',
        isDuplicate: false,
        isExcluded: false,
        excludeReason: null,
      },
    });
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledWith({
      where: {
        botId_date: { botId: 'bot-1', date: new Date('2026-11-25T00:00:00.000Z') },
      },
      create: {
        botId: 'bot-1',
        date: new Date('2026-11-25T00:00:00.000Z'),
        organicOutboundClicks: 1,
        directOutboundClicks: 0,
      },
      update: { organicOutboundClicks: { increment: 1 } },
    });
    expect(database.outboundClickEvent.create.mock.invocationCallOrder[0]).toBeLessThan(
      database.inSiteMetricsDaily.upsert.mock.invocationCallOrder[0],
    );
    expect(boundary.releaseDedup).not.toHaveBeenCalled();
    expect(database.$queryRaw).not.toHaveBeenCalled();
  });

  it('rejects a deleted authenticated user before writing and releases the dedup claim', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: context.now });

    await expect(trackOutbound({
      payload,
      context: { ...context, userId: 'user-1', userRole: 'user' },
    })).rejects.toMatchObject({ code: 'forbidden', status: 403 });

    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(database.outboundClickEvent.create).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    expect(boundary.releaseDedup).toHaveBeenCalledWith(
      payload.botId,
      hashDedup(context.ip, payload.sessionId, secret),
      'claim-token',
    );
  });

  it('increments direct metrics and preserves authenticated user and board metadata', async () => {
    await trackOutbound({
      payload: {
        ...payload,
        sourcePage: 'detail',
        navSource: 'external',
        boardType: 'trending',
        rankPosition: 4,
      },
      context: { ...context, userId: 'user-1', userRole: 'user' },
    });

    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ organicOutboundClicks: 0, directOutboundClicks: 1 }),
        update: { directOutboundClicks: { increment: 1 } },
      }),
    );
    expect(database.outboundClickEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        boardType: 'trending',
        rankPosition: 4,
        entryType: 'direct',
      }),
    });
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.outboundClickEvent.create.mock.invocationCallOrder[0],
    );
  });

  it('records duplicates without incrementing metrics', async () => {
    boundary.claimDedup.mockResolvedValue({ status: 'duplicate' });

    const result = await trackOutbound({ payload, context });

    expect(result).toMatchObject({ isDuplicate: true, isExcluded: false, excludeReason: null });
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('records Redis outages conservatively without incrementing metrics', async () => {
    boundary.checkRateLimit.mockResolvedValue('unavailable');

    const result = await trackOutbound({ payload, context });

    expect(result).toMatchObject({ isExcluded: true, excludeReason: 'redis_unavailable' });
    expect(boundary.claimDedup).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('applies rate limiting before all other exclusions', async () => {
    boundary.checkRateLimit.mockResolvedValue('limited');

    const result = await trackOutbound({
      payload,
      context: { ...context, userAgent: 'Googlebot', userRole: 'admin' },
    });

    expect(result.excludeReason).toBe('rate_limited');
    expect(boundary.claimDedup).not.toHaveBeenCalled();
  });

  it.each([
    ['redis_unavailable', 'unavailable', 'HeadlessChrome Googlebot', 'bothot_internal=1', 'reviewer'],
    ['headless_browser', 'allowed', 'HeadlessChrome Googlebot', 'bothot_internal=1', 'reviewer'],
    ['bot_user_agent', 'allowed', 'Googlebot', 'bothot_internal=1', 'reviewer'],
    ['internal_cookie', 'allowed', 'Mozilla/5.0', 'bothot_internal=1', 'reviewer'],
    ['team_user', 'allowed', 'Mozilla/5.0', null, 'reviewer'],
  ] as const)(
    'prioritizes %s over every lower-priority exclusion',
    async (expected, rateDecision, userAgent, cookieHeader, userRole) => {
      boundary.checkRateLimit.mockResolvedValue(rateDecision);
      boundary.loadTrackingConfig.mockResolvedValue({
        rateLimitPerMinute: 30,
        internalIps: [context.ip],
      });

      const result = await trackOutbound({
        payload,
        context: { ...context, userAgent, cookieHeader, userRole },
      });

      expect(result.excludeReason).toBe(expected);
      expect(boundary.claimDedup).not.toHaveBeenCalled();
      expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['headless_browser', { userAgent: 'Mozilla/5.0 HeadlessChrome/120' }],
    ['bot_user_agent', { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }],
    ['internal_cookie', { cookieHeader: 'bothot_internal=1' }],
    ['team_user', { userRole: 'reviewer' }],
  ] as const)('records %s exclusions without dedup or metrics', async (excludeReason, overrides) => {
    const result = await trackOutbound({ payload, context: { ...context, ...overrides } });

    expect(result).toMatchObject({ isExcluded: true, excludeReason });
    expect(boundary.claimDedup).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('excludes normalized internal IPs after team checks', async () => {
    boundary.loadTrackingConfig.mockResolvedValue({
      rateLimitPerMinute: 30,
      internalIps: ['203.0.113.7'],
    });

    const result = await trackOutbound({ payload, context });

    expect(result.excludeReason).toBe('internal_ip');
    expect(boundary.claimDedup).not.toHaveBeenCalled();
  });

  it('marks a dedup Redis failure as unavailable', async () => {
    boundary.claimDedup.mockResolvedValue({ status: 'unavailable' });

    const result = await trackOutbound({ payload, context });

    expect(result).toMatchObject({ isExcluded: true, excludeReason: 'redis_unavailable' });
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'bot-1', status: 'archived' }])(
    'rejects missing or inactive bots before writing',
    async (bot) => {
      database.bot.findUnique.mockResolvedValue(bot);

      await expect(trackOutbound({ payload, context })).rejects.toBeInstanceOf(BotNotActiveError);
      expect(database.$transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects a missing hash secret before loading configuration', async () => {
    vi.stubEnv('TRACKING_HASH_SECRET', 'short');

    await expect(trackOutbound({ payload, context })).rejects.toThrow('TRACKING_HASH_SECRET');
    expect(boundary.loadTrackingConfig).not.toHaveBeenCalled();
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('propagates metric failure so the transaction can roll back the event', async () => {
    database.inSiteMetricsDaily.upsert.mockRejectedValue(new Error('private database detail'));

    await expect(trackOutbound({ payload, context })).rejects.toThrow('private database detail');
    expect(database.outboundClickEvent.create).toHaveBeenCalledTimes(1);
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledTimes(1);
    expect(boundary.releaseDedup).toHaveBeenCalledWith(
      payload.botId,
      hashDedup(context.ip, payload.sessionId, secret),
      'claim-token',
    );
  });

  it.each([
    ['rate_limited', 'limited', null],
    ['duplicate', 'allowed', 'duplicate'],
    ['dedup_unavailable', 'allowed', 'unavailable'],
  ] as const)('does not compensate a %s request without an owned claim', async (_name, rateDecision, dedupStatus) => {
    boundary.checkRateLimit.mockResolvedValue(rateDecision);
    if (dedupStatus) boundary.claimDedup.mockResolvedValue({ status: dedupStatus });
    database.$transaction.mockRejectedValue(new Error('rollback'));

    await expect(trackOutbound({ payload, context })).rejects.toThrow('rollback');
    expect(boundary.releaseDedup).not.toHaveBeenCalled();
  });

  it('retains the claim when the transaction outcome is indeterminate after callback completion', async () => {
    database.$transaction.mockImplementation(async (operation) => {
      await operation(database);
      throw new Error('commit acknowledgement lost');
    });

    await expect(trackOutbound({ payload, context })).rejects.toThrow(
      'commit acknowledgement lost',
    );
    expect(boundary.releaseDedup).not.toHaveBeenCalled();

    boundary.claimDedup.mockResolvedValue({ status: 'duplicate' });
    database.$transaction.mockImplementation(async (operation) => operation(database));
    await expect(trackOutbound({ payload, context })).resolves.toMatchObject({
      isDuplicate: true,
      isExcluded: false,
    });
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledTimes(1);
  });

  it('releases the owned claim after rollback so a retry is counted exactly once', async () => {
    const dedupKeys = new Map<string, string>();
    const committedEvents: unknown[] = [];
    let nextToken = 0;
    let organicClicks = 0;
    let failMetric = true;

    boundary.claimDedup.mockImplementation(async (botId, digest) => {
      const key = `${botId}:${digest}`;
      if (dedupKeys.has(key)) return { status: 'duplicate' };
      const token = `claim-${++nextToken}`;
      dedupKeys.set(key, token);
      return { status: 'claimed', token };
    });
    boundary.releaseDedup.mockImplementation(async (botId, digest, token) => {
      const key = `${botId}:${digest}`;
      if (dedupKeys.get(key) === token) dedupKeys.delete(key);
    });
    database.$transaction.mockImplementation(async (operation) => {
      const stagedEvents: unknown[] = [];
      let stagedOrganicClicks = organicClicks;
      const transaction = {
        outboundClickEvent: {
          create: vi.fn(async ({ data }) => {
            stagedEvents.push(data);
            return { id: 'event-1' };
          }),
        },
        inSiteMetricsDaily: {
          upsert: vi.fn(async ({ update }) => {
            if (failMetric) throw new Error('rollback');
            stagedOrganicClicks += update.organicOutboundClicks.increment;
            return {};
          }),
        },
      };

      await operation(transaction);
      committedEvents.push(...stagedEvents);
      organicClicks = stagedOrganicClicks;
    });

    await expect(trackOutbound({ payload, context })).rejects.toThrow('rollback');
    expect(dedupKeys.size).toBe(0);
    expect(committedEvents).toHaveLength(0);
    expect(organicClicks).toBe(0);

    failMetric = false;
    await expect(trackOutbound({ payload, context })).resolves.toMatchObject({
      isDuplicate: false,
      isExcluded: false,
    });
    expect(boundary.claimDedup).toHaveBeenCalledTimes(2);
    expect(boundary.releaseDedup).toHaveBeenCalledTimes(1);
    expect(committedEvents).toHaveLength(1);
    expect(organicClicks).toBe(1);
    expect(dedupKeys.size).toBe(1);
  });
});
