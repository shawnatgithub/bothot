import { describe, expect, it } from 'vitest';
import {
  AppealListQuerySchema,
  BookmarkListQuerySchema,
  BookmarkRequestSchema,
  CreateAppealSchema,
  CreateSubmissionSchema,
  DeleteAccountSchema,
  DeveloperFollowRequestSchema,
  InstallationRequestSchema,
  LeaderboardQuerySchema,
  MeQuerySchema,
  MyBotsQuerySchema,
  MyBotsViewSchema,
  PublicApiErrorCodeSchema,
  PublicFiltersQuerySchema,
  SubmissionListQuerySchema,
  VoteRequestSchema,
} from '@/types/api-contract';

describe('LeaderboardQuerySchema', () => {
  it('parses false without the z.coerce.boolean bug', () => {
    const result = LeaderboardQuerySchema.parse({ onlyLowRisk: 'false' });
    expect(result.onlyLowRisk).toBe(false);
  });

  it.each(['true', '1'] as const)('parses %s as true for every boolean filter', (value) => {
    const result = LeaderboardQuerySchema.parse({
      onlyLowRisk: value,
      hideInsufficient: value,
      hasRoutine: value,
    });
    expect(result).toMatchObject({
      onlyLowRisk: true,
      hideInsufficient: true,
      hasRoutine: true,
    });
  });

  it.each(['false', '0'] as const)('parses %s as false for every boolean filter', (value) => {
    const result = LeaderboardQuerySchema.parse({
      onlyLowRisk: value,
      hideInsufficient: value,
      hasRoutine: value,
    });
    expect(result).toMatchObject({
      onlyLowRisk: false,
      hideInsufficient: false,
      hasRoutine: false,
    });
  });

  it.each(['yes', 'no', '', 2, null])('rejects the invalid boolean value %j', (value) => {
    expect(LeaderboardQuerySchema.safeParse({ hasRoutine: value }).success).toBe(false);
  });

  it('keeps native booleans and omitted filters valid', () => {
    expect(LeaderboardQuerySchema.parse({ onlyLowRisk: true }).onlyLowRisk).toBe(true);
    expect(LeaderboardQuerySchema.parse({}).onlyLowRisk).toBeUndefined();
  });

  it('trims q before enforcing its 100-character limit', () => {
    const q = 'a'.repeat(100);
    expect(LeaderboardQuerySchema.parse({ q: `  ${q}  ` }).q).toBe(q);
    expect(LeaderboardQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false);
  });

  it('enforces the 64-character category limit', () => {
    const category = 'c'.repeat(64);
    expect(LeaderboardQuerySchema.parse({ category }).category).toBe(category);
    expect(LeaderboardQuerySchema.safeParse({ category: 'c'.repeat(65) }).success).toBe(false);
  });

  it('enforces the 20-entry connector limit', () => {
    const connectors = Array.from({ length: 20 }, (_, index) => `connector-${index + 1}`);
    expect(LeaderboardQuerySchema.parse({ connectors }).connectors).toEqual(connectors);
    expect(LeaderboardQuerySchema.safeParse({
      connectors: [...connectors, 'connector-21'],
    }).success).toBe(false);
  });
});

describe('LeaderboardQuerySchema red pagination', () => {
  it('defaults redPage to one and coerces a valid page', () => {
    expect(LeaderboardQuerySchema.parse({}).redPage).toBe(1);
    expect(LeaderboardQuerySchema.parse({ redPage: '2' }).redPage).toBe(2);
  });

  it.each([{ redPage: '0' }, { redPage: '1.5' }, { redPage: 'many' }])(
    'rejects invalid redPage %j',
    (input) => {
      expect(LeaderboardQuerySchema.safeParse(input).success).toBe(false);
    },
  );
});

describe('PublicFiltersQuerySchema', () => {
  it('defaults to English and accepts Chinese', () => {
    expect(PublicFiltersQuerySchema.parse({})).toEqual({ locale: 'en' });
    expect(PublicFiltersQuerySchema.parse({ locale: 'zh' })).toEqual({ locale: 'zh' });
  });

  it('rejects unsupported locales', () => {
    expect(PublicFiltersQuerySchema.safeParse({ locale: 'fr' }).success).toBe(false);
  });
});

describe('public API error contract', () => {
  it('accepts the documented error codes', () => {
    const codes = [
      'invalid_request',
      'unauthenticated',
      'forbidden',
      'not_found',
      'conflict',
      'not_appealable',
      'invalid_rule',
      'manual_verification_required',
      'rate_limited',
      'snapshot_unavailable',
      'service_unavailable',
      'internal_error',
    ];
    expect(codes.map((code) => PublicApiErrorCodeSchema.parse(code))).toEqual(codes);
    expect(PublicApiErrorCodeSchema.safeParse('database_error').success).toBe(false);
  });
});

describe('interaction request contracts', () => {
  it('accepts an idempotent vote target and navigation source', () => {
    expect(VoteRequestSchema.parse({ active: false, navSource: 'detail' })).toEqual({
      active: false,
      navSource: 'detail',
    });
  });

  it.each([{}, { active: 'false' }, { active: true, navSource: 'profile' }])(
    'rejects malformed vote input %j',
    (input) => {
      expect(VoteRequestSchema.safeParse(input).success).toBe(false);
    },
  );

  it('accepts an idempotent bookmark target', () => {
    expect(BookmarkRequestSchema.parse({ active: true })).toEqual({ active: true });
    expect(BookmarkRequestSchema.safeParse({ active: 1 }).success).toBe(false);
  });
});

describe('personal list query contracts', () => {
  it('applies locale and pagination defaults', () => {
    expect(BookmarkListQuerySchema.parse({})).toEqual({ locale: 'en', page: 1, pageSize: 50 });
    expect(AppealListQuerySchema.parse({})).toEqual({ locale: 'en', page: 1, pageSize: 50 });
    expect(SubmissionListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
  });

  it('coerces valid pagination values', () => {
    expect(BookmarkListQuerySchema.parse({ locale: 'zh', page: '2', pageSize: '20' })).toEqual({
      locale: 'zh',
      page: 2,
      pageSize: 20,
    });
  });

  it.each([{ page: 0 }, { page: 1.5 }, { pageSize: 51 }, { locale: 'fr' }])(
    'rejects invalid list query %j',
    (input) => {
      expect(BookmarkListQuerySchema.safeParse(input).success).toBe(false);
    },
  );
});

describe('CreateSubmissionSchema', () => {
  it.each([
    'https://x.ai/bot/example',
    'https://www.x.ai/bot/example/',
  ])('accepts an official HTTPS bot URL: %s', (url) => {
    expect(CreateSubmissionSchema.parse({ url }).url).toBe(url);
  });

  it.each([
    'not-a-url',
    'http://x.ai/bot/example',
    'https://x.ai/bot/',
    'https://x.ai/bot/example/nested',
    'https://x.ai/bot/example/nested/',
    'https://x.ai/bot/example//',
    'https://x.ai/bot//example',
    'https://x.ai.evil.test/bot/example',
    'https://x.ai/grok/example',
    'https://user:pass@x.ai/bot/example',
    'https://x.ai:444/bot/example',
    'ftp://x.ai/bot/example',
    'https://x.ai/bot/example?utm_source=test',
    'https://x.ai/bot/example?',
    'https://x.ai/bot/example#reviews',
    'https://x.ai/bot/example#',
  ])('rejects a non-canonical or unsafe submission URL: %s', (url) => {
    expect(CreateSubmissionSchema.safeParse({ url }).success).toBe(false);
  });
});

describe('CreateAppealSchema', () => {
  const valid = {
    botId: 'bot-1',
    ruleIds: ['R-01'],
    reason: 'Please review this audit rule.',
  };

  it('accepts a non-empty unique rule selection', () => {
    expect(CreateAppealSchema.parse(valid).ruleIds).toEqual(['R-01']);
  });

  it('accepts the maximum of twenty unique rules', () => {
    const ruleIds = Array.from({ length: 20 }, (_, index) => `R-${index + 1}`);
    expect(CreateAppealSchema.parse({ ...valid, ruleIds }).ruleIds).toEqual(ruleIds);
  });

  it.each([
    { ruleIds: [] },
    { ruleIds: ['R-01', 'R-01'] },
    { ruleIds: Array.from({ length: 21 }, (_, index) => `R-${index + 1}`) },
  ])('rejects empty, duplicate, or oversized rule selections', (overrides) => {
    expect(CreateAppealSchema.safeParse({ ...valid, ...overrides }).success).toBe(false);
  });
});

describe('MyBots personalization contracts', () => {
  it('accepts exactly the four views and applies query defaults', () => {
    expect(['created', 'installed', 'bookmarked', 'developers'].map(
      (view) => MyBotsViewSchema.parse(view),
    )).toEqual(['created', 'installed', 'bookmarked', 'developers']);
    expect(MyBotsViewSchema.safeParse('all').success).toBe(false);
    expect(MyBotsQuerySchema.parse({})).toEqual({
      view: 'installed',
      locale: 'en',
      page: 1,
      pageSize: 50,
    });
  });

  it('coerces bounded pagination and strips identity or role overrides', () => {
    expect(MyBotsQuerySchema.parse({
      view: 'developers',
      locale: 'zh',
      page: '2',
      pageSize: '20',
      userId: 'user-2',
      role: 'admin',
    })).toEqual({ view: 'developers', locale: 'zh', page: 2, pageSize: 20 });
  });

  it.each([
    { view: 'unknown' },
    { locale: 'fr' },
    { page: '0' },
    { page: '1.5' },
    { pageSize: '51' },
  ])('rejects an invalid MyBots query %j', (input) => {
    expect(MyBotsQuerySchema.safeParse(input).success).toBe(false);
  });

  it('accepts only boolean installation targets', () => {
    expect(InstallationRequestSchema.parse({ active: false })).toEqual({ active: false });
    expect(InstallationRequestSchema.safeParse({ active: 'false' }).success).toBe(false);
    expect(InstallationRequestSchema.safeParse({}).success).toBe(false);
  });

  it('trims developer follow handles and strips unrelated fields', () => {
    expect(DeveloperFollowRequestSchema.parse({
      provider: 'github',
      handle: '  Octocat  ',
      active: true,
      userId: 'user-2',
    })).toEqual({ provider: 'github', handle: 'Octocat', active: true });
  });

  it.each([
    {},
    { provider: 'google', handle: 'octocat', active: true },
    { provider: 'x', handle: '   ', active: true },
    { provider: 'x', handle: 'a'.repeat(65), active: true },
    { provider: 'x', handle: 'alice', active: 'true' },
  ])('rejects malformed developer follow input %j', (input) => {
    expect(DeveloperFollowRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe('MeQuerySchema', () => {
  it('applies the exact personal-page defaults', () => {
    expect(MeQuerySchema.parse({})).toEqual({ locale: 'en', page: 1, pageSize: 50 });
  });

  it('coerces locale and bounded pagination', () => {
    expect(MeQuerySchema.parse({ locale: 'zh', page: '2', pageSize: '20' })).toEqual({
      locale: 'zh',
      page: 2,
      pageSize: 20,
    });
  });

  it.each([{ page: 0 }, { page: 1.5 }, { pageSize: 51 }, { locale: 'fr' }])(
    'rejects invalid personal-page query %j',
    (input) => expect(MeQuerySchema.safeParse(input).success).toBe(false),
  );
});

describe('DeleteAccountSchema', () => {
  const sessionId = '3a3e4e96-72f4-4a35-b5f5-e4bd0b5799f2';

  it('accepts the exact confirmation bound to the current session', () => {
    expect(DeleteAccountSchema.parse({ confirmation: 'DELETE', sessionId })).toEqual({
      confirmation: 'DELETE',
      sessionId,
    });
  });

  it('strips unrelated request keys and retains only the confirmation and session', () => {
    expect(DeleteAccountSchema.parse({ confirmation: 'DELETE', sessionId, extra: 1 })).toEqual({
      confirmation: 'DELETE',
      sessionId,
    });
  });

  it.each([
    {},
    { confirmation: 'DELETE' },
    { confirmation: 'DELETE', sessionId: 'not-a-uuid' },
    { confirmation: 'delete', sessionId },
    { confirmation: true, sessionId },
  ])(
    'rejects malformed confirmation or session binding %j',
    (input) => expect(DeleteAccountSchema.safeParse(input).success).toBe(false),
  );
});
