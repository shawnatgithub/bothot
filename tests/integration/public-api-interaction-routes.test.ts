import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  capturePublicApiError: vi.fn(),
  loadPublicApiConfig: vi.fn(),
  checkPublicRateLimit: vi.fn(),
  revalidateRankings: vi.fn(),
  setVote: vi.fn(),
  setBookmark: vi.fn(),
  listBookmarks: vi.fn(),
}));

const database = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
}));

vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/db', () => ({ prisma: database }));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));
vi.mock('@/lib/public-api/config', () => ({
  loadPublicApiConfig: boundary.loadPublicApiConfig,
}));
vi.mock('@/lib/public-api/rate-limit', () => ({
  checkPublicRateLimit: boundary.checkPublicRateLimit,
}));
vi.mock('@/lib/public-api/vote', () => ({ setVote: boundary.setVote }));
vi.mock('@/lib/public-api/bookmark', () => ({
  setBookmark: boundary.setBookmark,
  listBookmarks: boundary.listBookmarks,
}));
vi.mock('@/lib/ranking/cache', () => ({
  revalidateRankings: boundary.revalidateRankings,
}));

import { POST as POST_BOOKMARK } from '@/app/api/v1/bots/[slug]/bookmark/route';
import { POST as POST_VOTE } from '@/app/api/v1/bots/[slug]/vote/route';
import { GET as GET_BOOKMARKS } from '@/app/api/v1/bookmarks/route';
import { PublicApiError } from '@/lib/public-api/errors';

const allowedOrigin = 'https://bothot.test';
const now = new Date('2026-11-25T12:00:00.000Z');

type RouteHandler = (
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) => Promise<Response>;

interface PostOptions {
  slug?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  origin?: string | null;
}

function postRequest(path: string, options: PostOptions = {}): NextRequest {
  const headers = new Headers({ 'content-type': 'application/json', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? allowedOrigin);
  return new NextRequest(`${allowedOrigin}/api/v1/bots/${options.slug ?? 'example-bot'}/${path}`, {
    method: 'POST',
    headers,
    body: options.rawBody ?? JSON.stringify(options.body ?? { active: true }),
  });
}

function context(slug = 'example-bot') {
  return { params: Promise.resolve({ slug }) };
}

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store');
}

async function expectError(response: Response, status: number, code: string): Promise<void> {
  expectNoStore(response);
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toEqual({
    error: {
      code,
      message: {
        invalid_request: 'Invalid request',
        unauthenticated: 'Authentication required',
        forbidden: 'Forbidden',
        not_found: 'Not found',
        rate_limited: 'Rate limit exceeded',
        service_unavailable: 'Service unavailable',
        internal_error: 'Internal server error',
      }[code],
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', allowedOrigin);
  boundary.auth.mockResolvedValue({ user: { id: 'user-1', role: 'user' } });
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
  boundary.loadPublicApiConfig.mockResolvedValue({
    searchRatePerMinute: 60,
    voteRatePerMinute: 7,
    submissionDailyLimit: 10,
  });
  boundary.checkPublicRateLimit.mockResolvedValue('allowed');
  boundary.setVote.mockResolvedValue({ botId: 'bot-1', active: true, rawUpvotes: 4 });
  boundary.setBookmark.mockResolvedValue({ botId: 'bot-1', active: true });
  boundary.listBookmarks.mockResolvedValue({
    items: [{
      botId: 'bot-1',
      slug: 'example-bot',
      name: 'Example Bot',
      officialUrl: 'https://x.ai/bot/example',
      summary: 'English summary',
      safetyLevel: 'yellow',
      rank: 3,
      bookmarkedAt: '2026-11-25T12:00:00.000Z',
    }],
    total: 1,
    hasMore: false,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const writeRoutes: Array<{
  name: string;
  path: string;
  handler: RouteHandler;
  service: typeof boundary.setVote;
  job: string;
}> = [
  { name: 'vote', path: 'vote', handler: POST_VOTE, service: boundary.setVote, job: 'public-vote' },
  { name: 'bookmark', path: 'bookmark', handler: POST_BOOKMARK, service: boundary.setBookmark, job: 'public-bookmark' },
];

describe.each(writeRoutes)('POST /api/v1/bots/[slug]/$name', ({ path, handler, service, job }) => {
  it('rejects a missing Origin before authentication or service work', async () => {
    const response = await handler(postRequest(path, { origin: null }), context());

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('rejects a mismatched Origin', async () => {
    const response = await handler(
      postRequest(path, { origin: 'https://other.test' }),
      context(),
    );

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('rejects a cross-site request even with a matching Origin', async () => {
    const response = await handler(
      postRequest(path, { headers: { 'sec-fetch-site': 'cross-site' } }),
      context(),
    );

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it.each(['Bad_Slug', 'bad%20slug', 'example-'])(
    'rejects invalid slug %s before authentication',
    async (slug) => {
      const response = await handler(postRequest(path, { slug }), context(slug));

      await expectError(response, 400, 'invalid_request');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(service).not.toHaveBeenCalled();
    },
  );

  it('returns 401 for an unauthenticated request', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await handler(postRequest(path), context());

    await expectError(response, 401, 'unauthenticated');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 403 when the authenticated user lacks a usable account', async () => {
    database.user.findUnique.mockResolvedValue({
      id: 'user-1', role: 'user', deletedAt: now,
    });

    const response = await handler(postRequest(path), context());

    await expectError(response, 403, 'forbidden');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON', async () => {
    const response = await handler(postRequest(path, { rawBody: '{' }), context());

    await expectError(response, 400, 'invalid_request');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 400 when the JSON does not match the request schema', async () => {
    const response = await handler(postRequest(path, { body: { active: 'true' } }), context());

    await expectError(response, 400, 'invalid_request');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns the service DTO and revalidates rankings after a successful write', async () => {
    const response = await handler(postRequest(path, { body: { active: true } }), context());

    expectNoStore(response);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(path === 'vote'
      ? { botId: 'bot-1', active: true, rawUpvotes: 4 }
      : { botId: 'bot-1', active: true });
    expect(service).toHaveBeenCalledWith(expect.objectContaining({
      slug: 'example-bot', userId: 'user-1', active: true,
    }));
    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(1);
    expect(service.mock.invocationCallOrder[0]).toBeLessThan(
      boundary.revalidateRankings.mock.invocationCallOrder[0],
    );
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps a known service error without telemetry or revalidation', async () => {
    service.mockRejectedValue(new PublicApiError('not_found', 404));

    const response = await handler(postRequest(path), context());

    await expectError(response, 404, 'not_found');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('captures only a fixed job label for an unknown failure and returns a sanitized 500', async () => {
    service.mockRejectedValue(new Error(
      'secret-body raw/bot-1/version-1 DATABASE_URL=private-host user-1',
    ));

    const response = await handler(postRequest(path, { body: { active: true, secret: 'secret-body' } }), context());

    await expectError(response, 500, 'internal_error');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).toHaveBeenCalledTimes(1);
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith(job);
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /secret-body|raw\/|private-host|user-1|example-bot/,
    );
  });
});

describe('POST /api/v1/bots/[slug]/vote rate limiting', () => {
  it('uses the configured per-user vote limit and a 60-second window', async () => {
    const response = await POST_VOTE(postRequest('vote', {
      body: { active: true, navSource: 'search' },
    }), context());

    expectNoStore(response);
    expect(response.status).toBe(200);
    expect(boundary.loadPublicApiConfig).toHaveBeenCalledTimes(1);
    expect(boundary.checkPublicRateLimit).toHaveBeenCalledWith('public:vote:user-1', 7, 60);
    expect(boundary.setVote).toHaveBeenCalledWith({
      slug: 'example-bot',
      userId: 'user-1',
      active: true,
      navSource: 'search',
    });
  });

  it('rejects an invalid navSource before loading configuration', async () => {
    const response = await POST_VOTE(postRequest('vote', {
      body: { active: true, navSource: 'unknown' },
    }), context());

    await expectError(response, 400, 'invalid_request');
    expect(boundary.loadPublicApiConfig).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.setVote).not.toHaveBeenCalled();
  });

  it.each([
    { decision: 'limited', status: 429, code: 'rate_limited' },
    { decision: 'unavailable', status: 503, code: 'service_unavailable' },
  ])('returns $status when the vote limiter is $decision', async ({ decision, status, code }) => {
    boundary.checkPublicRateLimit.mockResolvedValue(decision);

    const response = await POST_VOTE(postRequest('vote'), context());

    await expectError(response, status, code);
    expect(boundary.setVote).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 503 without telemetry when vote configuration is unavailable', async () => {
    boundary.loadPublicApiConfig.mockRejectedValue(new PublicApiError('service_unavailable', 503));

    const response = await POST_VOTE(postRequest('vote'), context());

    await expectError(response, 503, 'service_unavailable');
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.setVote).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/bots/[slug]/bookmark boundaries', () => {
  it('does not load public API configuration or apply a vote rate limit', async () => {
    boundary.loadPublicApiConfig.mockRejectedValue(new Error('must not load config'));
    boundary.checkPublicRateLimit.mockRejectedValue(new Error('must not check Redis'));

    const response = await POST_BOOKMARK(postRequest('bookmark'), context());

    expectNoStore(response);
    expect(response.status).toBe(200);
    expect(boundary.loadPublicApiConfig).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.setBookmark).toHaveBeenCalledWith({
      slug: 'example-bot', userId: 'user-1', active: true,
    });
  });
});

describe('GET /api/v1/bookmarks', () => {
  it('rejects cross-site personal reads without requiring an Origin header', async () => {
    const response = await GET_BOOKMARKS(new NextRequest(
      `${allowedOrigin}/api/v1/bookmarks`,
      { headers: { 'sec-fetch-site': 'cross-site' } },
    ));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.listBookmarks).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('does not require Origin and forwards only authorized pagination and locale input', async () => {
    const response = await GET_BOOKMARKS(new NextRequest(
      `${allowedOrigin}/api/v1/bookmarks?locale=zh&page=2&pageSize=5&userId=user-2`,
    ));

    expectNoStore(response);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ total: 1, hasMore: false });
    expect(body.items[0]).toMatchObject({
      botId: 'bot-1', summary: 'English summary', safetyLevel: 'yellow', rank: 3,
    });
    expect(JSON.stringify(body)).not.toMatch(/rawStorageKey|raw_storage_key|raw\/|privateConfig/);
    expect(boundary.listBookmarks).toHaveBeenCalledWith({
      userId: 'user-1', locale: 'zh', page: 2, pageSize: 5,
    });
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('applies schema defaults for locale and pagination', async () => {
    const response = await GET_BOOKMARKS(new NextRequest(`${allowedOrigin}/api/v1/bookmarks`));

    expectNoStore(response);
    expect(response.status).toBe(200);
    expect(boundary.listBookmarks).toHaveBeenCalledWith({
      userId: 'user-1', locale: 'en', page: 1, pageSize: 50,
    });
  });

  it.each(['page=0', 'page=1.5', 'pageSize=51', 'locale=fr'])(
    'returns 400 for invalid query %s before authorization or service work',
    async (query) => {
      const response = await GET_BOOKMARKS(new NextRequest(`${allowedOrigin}/api/v1/bookmarks?${query}`));

      await expectError(response, 400, 'invalid_request');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.listBookmarks).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('returns 401 for an unauthenticated list request', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await GET_BOOKMARKS(new NextRequest(`${allowedOrigin}/api/v1/bookmarks`));

    await expectError(response, 401, 'unauthenticated');
    expect(boundary.listBookmarks).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 403 when bookmark permission is denied', async () => {
    database.user.findUnique.mockResolvedValue(null);

    const response = await GET_BOOKMARKS(new NextRequest(`${allowedOrigin}/api/v1/bookmarks`));

    await expectError(response, 403, 'forbidden');
    expect(boundary.listBookmarks).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps a known list error without telemetry', async () => {
    boundary.listBookmarks.mockRejectedValue(new PublicApiError('service_unavailable', 503));

    const response = await GET_BOOKMARKS(new NextRequest(`${allowedOrigin}/api/v1/bookmarks`));

    await expectError(response, 503, 'service_unavailable');
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('captures only a fixed job label for an unknown list failure', async () => {
    boundary.listBookmarks.mockRejectedValue(new Error(
      'private-host raw/bot-1/version-1 userId=user-1 locale=zh',
    ));

    const response = await GET_BOOKMARKS(new NextRequest(
      `${allowedOrigin}/api/v1/bookmarks?locale=zh&page=2`,
    ));

    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledTimes(1);
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-bookmarks');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private-host|raw\/|user-1|locale=zh|example-bot/,
    );
  });
});
