import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { AUDIT_RULE_IDS, botDetailFixture } from '../../fixtures/bot-detail';
import {
  anonymousAppeals,
  archivedUtcAgeDays,
  buildDetailOutboundPayload,
  formatUtcDate,
  isDirectXaiBotUrl,
  isExternalHttpUrl,
  mergePersonalDetail,
  queueOutboundBeacon,
  shareUrl,
  shouldNoIndexArchivedBot,
} from '@/components/public/bot-detail/format';
import {
  OutboundTrackSchema,
  type OutboundTrackPayload,
} from '@/types/api-contract';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('detail fixtures and metadata', () => {
  it('defaults to a proofread summary and allows an explicit machine-translation override', () => {
    expect(botDetailFixture().isSummaryMachineTranslated).toBe(false);
    expect(botDetailFixture({ isSummaryMachineTranslated: true }).isSummaryMachineTranslated).toBe(true);
  });

  it('defines the same 15 unique public rules with only name and description', () => {
    expect(AUDIT_RULE_IDS).toHaveLength(15);
    expect(new Set(AUDIT_RULE_IDS).size).toBe(15);
    expect(Object.keys(en.auditRules)).toStrictEqual([...AUDIT_RULE_IDS]);
    expect(Object.keys(zh.auditRules)).toStrictEqual([...AUDIT_RULE_IDS]);

    for (const ruleId of AUDIT_RULE_IDS) {
      expect(Object.keys(en.auditRules[ruleId]).sort()).toStrictEqual(['description', 'name']);
      expect(Object.keys(zh.auditRules[ruleId]).sort()).toStrictEqual(['description', 'name']);
      expect(en.auditRules[ruleId].name.length).toBeGreaterThan(0);
      expect(en.auditRules[ruleId].description.length).toBeGreaterThan(0);
      expect(zh.auditRules[ruleId].name.length).toBeGreaterThan(0);
      expect(zh.auditRules[ruleId].description.length).toBeGreaterThan(0);
    }
  });
});

describe('detail presentation policy', () => {
  it('merges only personal fields and never adopts personalized public content', () => {
    const publicDetail = botDetailFixture();
    const personalized = botDetailFixture({
      id: 'personalized-bot',
      slug: 'personalized-bot',
      name: 'Personalized Bot',
      officialUrl: 'https://x.ai/bot/personalized',
      status: 'archived',
      archivedAt: '2026-11-20T00:00:00.000Z',
      authorHandle: null,
      categories: [{ key: 'other', name: 'Other' }],
      rankings: { allTime: 99, new: 99, trending: 99, bestHistoricalRank: 1 },
      summary: 'Must not replace the public summary',
      isSummaryMachineTranslated: true,
      rawUpvotes: 999,
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
      safetyCard: { ...publicDetail.safetyCard, safetyLevel: 'red' },
      citations: {
        ...publicDetail.citations,
        githubCount: 99,
        items: [],
      },
      appeals: {
        authorVerification: 'verified',
        canAppeal: true,
        cooldownUntil: null,
        activeAppeal: null,
        publicHistory: publicDetail.appeals.publicHistory,
      },
    });

    const merged = mergePersonalDetail(publicDetail, personalized);

    expect(merged).toStrictEqual({
      ...publicDetail,
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
      appeals: personalized.appeals,
    });
    expect(merged.rankings).toBe(publicDetail.rankings);
    expect(merged.safetyCard).toBe(publicDetail.safetyCard);
    expect(merged.citations).toBe(publicDetail.citations);
  });

  it('resets personal sign-out state without losing public appeal state', () => {
    const activeAppeal = {
      id: 'appeal-open',
      openedAt: '2026-11-24T12:00:00.000Z',
      dueAt: '2026-12-01T12:00:00.000Z',
    };
    const history = [{
      id: 'appeal-old',
      status: 'upheld' as const,
      resolution: 'Public resolution',
      resolvedAt: '2026-11-20T12:00:00.000Z',
    }];
    const appeals = {
      authorVerification: 'verified' as const,
      canAppeal: true,
      cooldownUntil: '2026-12-20T12:00:00.000Z',
      activeAppeal,
      publicHistory: history,
    };

    const reset = anonymousAppeals(appeals);

    expect(reset).toStrictEqual({
      authorVerification: 'unauthenticated',
      canAppeal: false,
      cooldownUntil: null,
      activeAppeal,
      publicHistory: history,
    });
    expect(reset.activeAppeal).toBe(activeAppeal);
    expect(reset.publicHistory).toBe(history);
  });

  it('uses UTC calendar date keys and noindexes only after more than 30 days', () => {
    const now = new Date('2026-11-25T23:59:59.000Z');

    expect(archivedUtcAgeDays('2026-10-26T23:59:59.000Z', now)).toBe(30);
    expect(archivedUtcAgeDays('2026-10-26T00:00:00.000Z', now)).toBe(30);
    expect(archivedUtcAgeDays('2026-10-25T23:59:59.000Z', now)).toBe(31);
    expect(archivedUtcAgeDays('2026-10-26T23:30:00-02:00', now)).toBe(29);
    expect(shouldNoIndexArchivedBot(botDetailFixture({
      status: 'archived', archivedAt: '2026-10-26T23:59:59.000Z',
    }), now)).toBe(false);
    expect(shouldNoIndexArchivedBot(botDetailFixture({
      status: 'archived', archivedAt: '2026-10-25T00:00:00.000Z',
    }), now)).toBe(true);
    expect(shouldNoIndexArchivedBot(botDetailFixture(), now)).toBe(false);
  });

  it('returns no archive age for missing or invalid dates and keeps invalid archives indexable', () => {
    const now = new Date('2026-11-25T23:59:59.000Z');

    expect(archivedUtcAgeDays(null, now)).toBeNull();
    expect(archivedUtcAgeDays('', now)).toBeNull();
    expect(archivedUtcAgeDays('not-a-date', now)).toBeNull();
    expect(archivedUtcAgeDays('2026-10-26T00:00:00.000Z', new Date('invalid'))).toBeNull();
    expect(shouldNoIndexArchivedBot({ status: 'archived', archivedAt: null }, now)).toBe(false);
    expect(shouldNoIndexArchivedBot({ status: 'archived', archivedAt: 'invalid' }, now)).toBe(false);
    expect(shouldNoIndexArchivedBot({
      status: 'active', archivedAt: '2026-01-01T00:00:00.000Z',
    }, now)).toBe(false);
  });
});

describe('detail URL policy', () => {
  it('accepts only direct HTTPS x.ai Bot URLs', () => {
    expect(isDirectXaiBotUrl('https://x.ai/bot/example')).toBe(true);
    expect(isDirectXaiBotUrl('https://www.x.ai/bot/example/')).toBe(true);
    expect(isDirectXaiBotUrl('HTTPS://X.AI/bot/Example')).toBe(true);
  });

  it.each([
    'http://x.ai/bot/example',
    'ftp://x.ai/bot/example',
    '/api/outbound/example',
    '//x.ai/bot/example',
    'https://x.ai.evil.test/bot/example',
    'https://user@x.ai/bot/example',
    'https://@x.ai/bot/example',
    'https://x.ai:444/bot/example',
    'https://x.ai:443/bot/example',
    'https://x.ai/bot/example?ref=bothot',
    'https://x.ai/bot/example?',
    'https://x.ai/bot/example#section',
    'https://x.ai/bot/example#',
    'https://x.ai/bot/',
    'https://x.ai/bot/example/extra',
    'https://x.ai/bots/example',
    'https://',
  ])('rejects a non-direct or malformed install URL: %s', (value) => {
    expect(isDirectXaiBotUrl(value)).toBe(false);
  });

  it('accepts only absolute external HTTP(S) citation URLs', () => {
    expect(isExternalHttpUrl('http://example.com/post')).toBe(true);
    expect(isExternalHttpUrl('https://example.com/post?ref=bothot#citation')).toBe(true);
    expect(isExternalHttpUrl('https://example.com:8443/post')).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'mailto:author@example.com',
    'data:text/plain,hello',
    '/relative/path',
    '//example.com/path',
    'not a url',
    'https://',
    'https://example.com:99999/path',
    'https://user:password@example.com/path',
  ])('rejects an unsafe or malformed citation URL: %s', (value) => {
    expect(isExternalHttpUrl(value)).toBe(false);
  });
});

describe('detail outbound beacon', () => {
  it('builds the existing tracking contract for a detail-page install', () => {
    const payload = buildDetailOutboundPayload({
      botId: 'bot-1',
      locale: 'zh',
      rankPosition: 4,
      sessionId: 'session-1',
      isWebdriver: false,
    });

    expect(payload).toStrictEqual({
      botId: 'bot-1',
      sourcePage: 'detail',
      boardType: 'all_time',
      rankPosition: 4,
      navSource: 'external',
      locale: 'zh',
      sessionId: 'session-1',
      isWebdriver: false,
    });
    expect(OutboundTrackSchema.safeParse(payload).success).toBe(true);
  });

  it('omits optional keys unless supplied and preserves an explicit null session', () => {
    expect(buildDetailOutboundPayload({
      botId: 'bot-1', locale: 'en', rankPosition: null,
    })).toStrictEqual({
      botId: 'bot-1',
      sourcePage: 'detail',
      boardType: 'all_time',
      rankPosition: null,
      navSource: 'external',
      locale: 'en',
    });
    expect(buildDetailOutboundPayload({
      botId: 'bot-1', locale: 'en', rankPosition: null, sessionId: null,
    })).toStrictEqual({
      botId: 'bot-1',
      sourcePage: 'detail',
      boardType: 'all_time',
      rankPosition: null,
      navSource: 'external',
      locale: 'en',
      sessionId: null,
    });
  });

  it('queues a JSON Blob and contains unavailable or throwing beacon failures', async () => {
    const payload = buildDetailOutboundPayload({
      botId: 'bot-1', locale: 'en', rankPosition: null,
    });
    const sendBeacon = vi.fn((_url: string, data: Blob) => {
      expect(data.type).toBe('application/json');
      return true;
    });

    expect(queueOutboundBeacon(payload, sendBeacon)).toBe(true);
    expect(sendBeacon).toHaveBeenCalledWith('/api/v1/track/outbound', expect.any(Blob));
    await expect(sendBeacon.mock.calls[0][1].text()).resolves.toBe(JSON.stringify(payload));
    expect(queueOutboundBeacon(payload, () => false)).toBe(false);
    expect(queueOutboundBeacon(payload, () => { throw new Error('blocked'); })).toBe(false);

    const unserializable = { ...payload } as OutboundTrackPayload;
    Object.defineProperty(unserializable, 'botId', {
      enumerable: true,
      get() { throw new Error('cannot serialize'); },
    });
    expect(queueOutboundBeacon(unserializable, sendBeacon)).toBe(false);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it('uses navigator.sendBeacon when available and safely handles its absence', () => {
    const payload = buildDetailOutboundPayload({
      botId: 'bot-1', locale: 'en', rankPosition: 4,
    });
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });

    expect(queueOutboundBeacon(payload)).toBe(true);
    expect(sendBeacon).toHaveBeenCalledWith('/api/v1/track/outbound', expect.any(Blob));

    vi.stubGlobal('navigator', undefined);
    expect(queueOutboundBeacon(payload)).toBe(false);
  });
});

describe('UTC date formatting', () => {
  it('formats dates in UTC rather than runtime-local time', () => {
    expect(formatUtcDate('2026-11-25T23:30:00-02:00', 'en')).toBe('Nov 26, 2026');
    expect(formatUtcDate('2026-11-25T23:30:00-02:00', 'zh')).toBe('2026年11月26日');
    expect(formatUtcDate('2026-11-24', 'en')).toBe('Nov 24, 2026');
  });

  it('returns a stable placeholder for invalid dates', () => {
    expect(formatUtcDate('invalid', 'en')).toBe('—');
    expect(formatUtcDate('', 'zh')).toBe('—');
  });
});

describe('shareUrl', () => {
  const input = {
    origin: 'https://bothot.test',
    locale: 'en' as const,
    slug: 'example-bot',
    title: 'Example Bot',
  };

  it('builds a clean locale URL and uses Web Share when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(shareUrl({
      ...input,
      origin: 'https://bothot.test/ignored?query=yes#hash',
      locale: 'zh',
      slug: 'example bot/one',
      text: 'Public summary',
      share,
      writeText,
    })).resolves.toBe('shared');

    expect(share).toHaveBeenCalledWith({
      title: 'Example Bot',
      text: 'Public summary',
      url: 'https://bothot.test/zh/bots/example%20bot%2Fone',
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('omits absent share text and preserves AbortError as cancelled', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    await expect(shareUrl({ ...input, share })).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({
      title: 'Example Bot',
      url: 'https://bothot.test/en/bots/example-bot',
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    await expect(shareUrl({
      ...input,
      share: vi.fn().mockRejectedValue({ name: 'AbortError' }),
      writeText,
    })).resolves.toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to clipboard after a non-cancellation share failure', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(shareUrl({
      ...input,
      share: vi.fn().mockRejectedValue(new Error('share unavailable')),
      writeText,
    })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://bothot.test/en/bots/example-bot');
  });

  it('uses clipboard directly when sharing is unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(shareUrl({ ...input, writeText })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://bothot.test/en/bots/example-bot');
  });

  it('supports the synchronous copy fallback and contains copy failures', async () => {
    await expect(shareUrl({
      ...input,
      writeText: vi.fn().mockRejectedValue(new Error('clipboard denied')),
      copyFallback: () => true,
    })).resolves.toBe('copied');
    await expect(shareUrl({
      ...input,
      writeText: vi.fn().mockRejectedValue(new Error('clipboard denied')),
      copyFallback: () => false,
    })).resolves.toBe('failed');
    await expect(shareUrl({
      ...input,
      copyFallback: () => { throw new Error('copy blocked'); },
    })).resolves.toBe('failed');
  });

  it('uses browser share and clipboard APIs without requiring them in Node', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    await expect(shareUrl(input)).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({
      title: 'Example Bot',
      url: 'https://bothot.test/en/bots/example-bot',
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(shareUrl(input)).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://bothot.test/en/bots/example-bot');

    vi.stubGlobal('navigator', undefined);
    await expect(shareUrl(input)).resolves.toBe('failed');
  });

  it('returns failed for an invalid origin without invoking share', async () => {
    const share = vi.fn().mockResolvedValue(undefined);

    await expect(shareUrl({ ...input, origin: 'not a url', share })).resolves.toBe('failed');
    expect(share).not.toHaveBeenCalled();
  });
});
