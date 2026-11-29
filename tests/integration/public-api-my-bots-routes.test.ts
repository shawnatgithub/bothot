import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  capturePublicApiError: vi.fn(),
  loadPublicApiConfig: vi.fn(),
  checkPublicRateLimit: vi.fn(),
  revalidateRankings: vi.fn(),
  setInstallation: vi.fn(),
  setDeveloperFollow: vi.fn(),
  listMyBots: vi.fn(),
}));

const database = vi.hoisted(() => ({ user: { findUnique: vi.fn() } }));

vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/db', () => ({ prisma: database }));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));
vi.mock('@/lib/public-api/config', () => ({ loadPublicApiConfig: boundary.loadPublicApiConfig }));
vi.mock('@/lib/public-api/rate-limit', () => ({ checkPublicRateLimit: boundary.checkPublicRateLimit }));
vi.mock('@/lib/public-api/my-bots', () => ({
  setInstallation: boundary.setInstallation,
  setDeveloperFollow: boundary.setDeveloperFollow,
  listMyBots: boundary.listMyBots,
}));
vi.mock('@/lib/ranking/cache', () => ({ revalidateRankings: boundary.revalidateRankings }));

import { POST as POST_INSTALLATION } from '@/app/api/v1/bots/[slug]/installation/route';
import { POST as POST_DEVELOPER_FOLLOW } from '@/app/api/v1/developer-follows/route';
import { GET as GET_MY_BOTS } from '@/app/api/v1/my-bots/route';
import { PublicApiError } from '@/lib/public-api/errors';

const allowedOrigin = 'https://bothot.test';
const now = new Date('2026-11-25T12:00:00.000Z');

interface WriteOptions {
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  origin?: string | null;
}

function installationRequest(options: WriteOptions = {}, slug = 'example-bot'): NextRequest {
  const headers = new Headers({ 'content-type': 'application/json', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? allowedOrigin);
  return new NextRequest(`${allowedOrigin}/api/v1/bots/${slug}/installation`, {
    method: 'POST',
    headers,
    body: options.rawBody ?? JSON.stringify(options.body ?? { active: true }),
  });
}

function followRequest(options: WriteOptions = {}): NextRequest {
  const headers = new Headers({ 'content-type': 'application/json', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? allowedOrigin);
  return new NextRequest(`${allowedOrigin}/api/v1/developer-follows`, {
    method: 'POST',
    headers,
    body: options.rawBody ?? JSON.stringify(options.body ?? {
      provider: 'x', handle: 'Developer', active: true,
    }),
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
  boundary.auth.mockResolvedValue({ user: { id: 'user-1', role: 'user', authProvider: 'x' } });
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
  boundary.loadPublicApiConfig.mockResolvedValue({
    searchRatePerMinute: 60,
    voteRatePerMinute: 7,
    submissionDailyLimit: 10,
    personalizationRatePerMinute: 31,
  });
  boundary.checkPublicRateLimit.mockResolvedValue('allowed');
  boundary.setInstallation.mockResolvedValue({ botId: 'bot-1', active: true });
  boundary.setDeveloperFollow.mockResolvedValue({ provider: 'x', handle: 'developer', active: true });
  boundary.listMyBots.mockResolvedValue({ items: [], total: 0, hasMore: false });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const writeRoutes: Array<{
  name: string;
  handler: (request: NextRequest) => Promise<Response>;
  request: (options?: WriteOptions) => NextRequest;
  payload: Record<string, unknown>;
  service: typeof boundary.setInstallation;
  job: string;
  key: string;
}> = [
  {
    name: 'installation',
    handler: (request) => POST_INSTALLATION(request, context()),
    request: installationRequest,
    payload: { active: true },
    service: boundary.setInstallation,
    job: 'public-installation',
    key: 'public:install:user-1',
  },
  {
    name: 'developer follow',
    handler: async (request) => POST_DEVELOPER_FOLLOW(request),
    request: followRequest,
    payload: { provider: 'x', handle: 'developer', active: true },
    service: boundary.setDeveloperFollow,
    job: 'public-developer-follow',
    key: 'public:developer-follow:user-1',
  },
];

describe.each(writeRoutes)('$name write boundaries', ({ request: makeRequest, handler, payload, service, job, key }) => {
  const request = (options: WriteOptions = {}) => handler(makeRequest(options));
  it('rejects a missing Origin before authentication, configuration, or writes', async () => {
    const response = await request({ origin: null });
    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.loadPublicApiConfig).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('rejects a mismatched Origin', async () => {
    const response = await request({ origin: 'https://other.test' });
    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('rejects cross-site requests even with a matching Origin', async () => {
    const response = await request({ headers: { 'sec-fetch-site': 'cross-site' } });
    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('returns 401 for unauthenticated requests before configuration or writes', async () => {
    boundary.auth.mockResolvedValue(null);
    const response = await request();
    await expectError(response, 401, 'unauthenticated');
    expect(boundary.loadPublicApiConfig).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('returns 403 for deleted or missing accounts', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });
    const response = await request();
    await expectError(response, 403, 'forbidden');
    expect(service).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON before authorization', async () => {
    const response = await request({ rawBody: '{' });
    await expectError(response, 400, 'invalid_request');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('returns 400 for schema-invalid payloads before authorization', async () => {
    const response = await request({ body: { active: 'true' } });
    await expectError(response, 400, 'invalid_request');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('uses the configured per-user personalization limit and 60-second window', async () => {
    const response = await request();
    expectNoStore(response);
    expect(response.status).toBe(200);
    expect(boundary.checkPublicRateLimit).toHaveBeenCalledWith(key, 31, 60);
    expect(boundary.checkPublicRateLimit.mock.invocationCallOrder[0]).toBeLessThan(
      service.mock.invocationCallOrder[0],
    );
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it.each([
    { decision: 'limited', status: 429, code: 'rate_limited' },
    { decision: 'unavailable', status: 503, code: 'service_unavailable' },
  ])('returns $status before any write when the limiter is $decision', async ({ decision, status, code }) => {
    boundary.checkPublicRateLimit.mockResolvedValue(decision);
    const response = await request();
    await expectError(response, status, code);
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 503 without telemetry when configuration is unavailable', async () => {
    boundary.loadPublicApiConfig.mockRejectedValue(new PublicApiError('service_unavailable', 503));
    const response = await request();
    await expectError(response, 503, 'service_unavailable');
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('maps a known service error without telemetry or ranking invalidation', async () => {
    service.mockRejectedValue(new PublicApiError('not_found', 404));
    const response = await request();
    await expectError(response, 404, 'not_found');
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it('sanitizes unknown failures and captures only the fixed job label', async () => {
    service.mockRejectedValue(new Error(
      'secret-body raw/bot-1/version-1 DATABASE_URL=private-host user-1',
    ));
    const response = await request({
      body: { ...payload, userId: 'user-2', role: 'admin', secret: 'secret-body' },
    });
    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith(job);
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /secret-body|raw\/|private-host|user-1|example-bot/,
    );
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/bots/[slug]/installation', () => {
  it.each(['Bad_Slug', 'bad%20slug', 'example-'])('rejects invalid slug %s before authorization', async (slug) => {
    const response = await POST_INSTALLATION(installationRequest({}, slug), context(slug));
    await expectError(response, 400, 'invalid_request');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.setInstallation).not.toHaveBeenCalled();
  });

  it('forwards only the validated slug, authorized user, and active flag', async () => {
    boundary.setInstallation.mockResolvedValue({ botId: 'bot-1', active: false });
    const response = await POST_INSTALLATION(installationRequest({
      body: { active: false, userId: 'user-2', role: 'admin', identityId: 'private' },
    }), context());

    expectNoStore(response);
    await expect(response.json()).resolves.toEqual({ botId: 'bot-1', active: false });
    expect(boundary.setInstallation).toHaveBeenCalledWith({
      slug: 'example-bot', userId: 'user-1', active: false,
    });
  });

  it('uses node runtime and force-dynamic rendering', async () => {
    const route = await import('@/app/api/v1/bots/[slug]/installation/route');
    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
  });
});

describe('POST /api/v1/developer-follows', () => {
  it.each([
    { provider: 'google', handle: 'developer', active: true },
    { provider: 'x', handle: '   ', active: true },
    { provider: 'x', handle: 'a'.repeat(65), active: true },
    { provider: 'x', handle: 'developer', active: 'true' },
    { provider: 'github', handle: 'bad--handle', active: true },
    { provider: 'x', handle: 'bad-handle', active: true },
  ])('rejects invalid follow payload %# before authorization', async (body) => {
    const response = await POST_DEVELOPER_FOLLOW(followRequest({ body }));
    await expectError(response, 400, 'invalid_request');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
    expect(boundary.setDeveloperFollow).not.toHaveBeenCalled();
  });

  it('normalizes the handle and ignores identity and role overrides', async () => {
    boundary.setDeveloperFollow.mockResolvedValue({ provider: 'github', handle: 'mixed-user', active: true });
    const response = await POST_DEVELOPER_FOLLOW(followRequest({
      body: {
        provider: 'github', handle: ' @Mixed-User ', active: true,
        userId: 'user-2', role: 'admin', identityId: 'private',
      },
    }));

    expectNoStore(response);
    await expect(response.json()).resolves.toEqual({
      provider: 'github', handle: 'mixed-user', active: true,
    });
    expect(boundary.setDeveloperFollow).toHaveBeenCalledWith({
      userId: 'user-1', provider: 'github', handle: 'mixed-user', active: true,
    });
  });

  it('uses node runtime and force-dynamic rendering', async () => {
    const route = await import('@/app/api/v1/developer-follows/route');
    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
  });
});

describe('GET /api/v1/my-bots', () => {
  it('rejects cross-site personal reads before authorization', async () => {
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    }));
    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.listMyBots).not.toHaveBeenCalled();
  });

  it('does not require Origin and forwards only validated query plus the authorized user', async () => {
    boundary.listMyBots.mockResolvedValue({
      items: [{ provider: 'x', handle: 'developer', followedAt: now.toISOString(), botCount: 2 }],
      total: 1,
      hasMore: false,
    });
    const response = await GET_MY_BOTS(new NextRequest(
      `${allowedOrigin}/api/v1/my-bots?view=developers&locale=zh&page=2&pageSize=5&userId=user-2&role=admin`,
    ));

    expectNoStore(response);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      items: [{ provider: 'x', handle: 'developer', followedAt: now.toISOString(), botCount: 2 }],
      total: 1,
      hasMore: false,
    });
    expect(boundary.listMyBots).toHaveBeenCalledWith({
      userId: 'user-1', view: 'developers', locale: 'zh', page: 2, pageSize: 5,
    });
    expect(boundary.loadPublicApiConfig).not.toHaveBeenCalled();
    expect(boundary.checkPublicRateLimit).not.toHaveBeenCalled();
  });

  it('applies installed/en/first-page defaults', async () => {
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots`));
    expect(response.status).toBe(200);
    expect(boundary.listMyBots).toHaveBeenCalledWith({
      userId: 'user-1', view: 'installed', locale: 'en', page: 1, pageSize: 50,
    });
  });

  it.each(['view=unknown', 'locale=fr', 'page=0', 'page=1.5', 'pageSize=51'])(
    'rejects invalid query %s before authorization',
    async (query) => {
      const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots?${query}`));
      await expectError(response, 400, 'invalid_request');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.listMyBots).not.toHaveBeenCalled();
    },
  );

  it('returns 401 for unauthenticated reads', async () => {
    boundary.auth.mockResolvedValue(null);
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots`));
    await expectError(response, 401, 'unauthenticated');
    expect(boundary.listMyBots).not.toHaveBeenCalled();
  });

  it('returns 403 when my-bots.read is unavailable', async () => {
    database.user.findUnique.mockResolvedValue(null);
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots`));
    await expectError(response, 403, 'forbidden');
    expect(boundary.listMyBots).not.toHaveBeenCalled();
  });

  it('maps known service errors without telemetry', async () => {
    boundary.listMyBots.mockRejectedValue(new PublicApiError('service_unavailable', 503));
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots`));
    await expectError(response, 503, 'service_unavailable');
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('captures only the fixed job label for unknown failures', async () => {
    boundary.listMyBots.mockRejectedValue(new Error('private-host raw/bot-1/version-1 user-1'));
    const response = await GET_MY_BOTS(new NextRequest(`${allowedOrigin}/api/v1/my-bots?view=created`));
    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-my-bots');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private-host|raw\/|user-1|example-bot/,
    );
  });

  it('uses node runtime and force-dynamic rendering', async () => {
    const route = await import('@/app/api/v1/my-bots/route');
    expect(route.runtime).toBe('nodejs');
    expect(route.dynamic).toBe('force-dynamic');
  });
});
