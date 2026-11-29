import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  capturePublicApiError: vi.fn(),
  createSubmission: vi.fn(),
  listSubmissions: vi.fn(),
  createAppeal: vi.fn(),
  listAppeals: vi.fn(),
  revalidateRankings: vi.fn(),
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
vi.mock('@/lib/public-api/submission', () => ({
  createSubmission: boundary.createSubmission,
  listSubmissions: boundary.listSubmissions,
}));
vi.mock('@/lib/public-api/appeal', () => ({
  createAppeal: boundary.createAppeal,
  listAppeals: boundary.listAppeals,
}));
vi.mock('@/lib/ranking/cache', () => ({
  revalidateRankings: boundary.revalidateRankings,
}));

import { GET as GET_APPEALS, POST as POST_APPEALS } from '@/app/api/v1/appeals/route';
import { GET as GET_SUBMISSIONS, POST as POST_SUBMISSIONS } from '@/app/api/v1/submissions/route';
import { PublicApiError } from '@/lib/public-api/errors';

const allowedOrigin = 'https://bothot.test';
const now = new Date('2026-11-25T12:00:00.000Z');

type PostHandler = (request: NextRequest) => Promise<Response>;
type GetHandler = (request: NextRequest) => Promise<Response>;

interface PostOptions {
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  origin?: string | null;
}

function postRequest(path: string, options: PostOptions = {}): NextRequest {
  const headers = new Headers({ 'content-type': 'application/json', ...options.headers });
  if (options.origin !== null) headers.set('origin', options.origin ?? allowedOrigin);
  return new NextRequest(`${allowedOrigin}/api/v1/${path}`, {
    method: 'POST',
    headers,
    body: options.rawBody ?? JSON.stringify(options.body ?? {}),
  });
}

function getRequest(path: string, query = '', headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${allowedOrigin}/api/v1/${path}${query ? `?${query}` : ''}`, { headers });
}

function expectNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store');
}

const errorMessages: Record<string, string> = {
  invalid_request: 'Invalid request',
  unauthenticated: 'Authentication required',
  forbidden: 'Forbidden',
  not_found: 'Not found',
  conflict: 'Conflict',
  not_appealable: 'Appeal not allowed',
  invalid_rule: 'Invalid rule',
  manual_verification_required: 'Manual verification required',
  rate_limited: 'Rate limit exceeded',
  service_unavailable: 'Service unavailable',
  internal_error: 'Internal server error',
};

async function expectError(
  response: Response,
  status: number,
  code: string,
  details?: { appealId?: string; cooldownUntil?: string },
): Promise<void> {
  expectNoStore(response);
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toEqual({
    error: {
      code,
      message: errorMessages[code],
      ...(details ? { details } : {}),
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
  boundary.createSubmission.mockResolvedValue({
    result: 'accepted',
    submissionId: 'submission-1',
    message: 'Submission accepted for review.',
  });
  boundary.createAppeal.mockResolvedValue({
    id: 'appeal-1',
    status: 'open',
    openedAt: '2026-11-25T12:00:00.000Z',
    dueAt: '2026-12-02T12:00:00.000Z',
  });
  boundary.listSubmissions.mockResolvedValue({
    items: [{
      id: 'submission-1',
      submittedUrl: 'https://x.ai/bot/example',
      status: 'pending',
      createdAt: '2026-11-25T12:00:00.000Z',
      reviewedAt: null,
      botSlug: null,
    }],
    total: 1,
    hasMore: false,
  });
  boundary.listAppeals.mockResolvedValue({
    items: [{
      id: 'appeal-1',
      botId: 'bot-1',
      botSlug: 'example-bot',
      status: 'open',
      ruleIds: ['R-01'],
      openedAt: '2026-11-25T12:00:00.000Z',
      dueAt: '2026-12-02T12:00:00.000Z',
      resolvedAt: null,
      resolution: null,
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
  handler: PostHandler;
  service: typeof boundary.createSubmission;
  job: string;
  validBody: unknown;
  invalidBody: unknown;
}> = [
  {
    name: 'submission',
    path: 'submissions',
    handler: POST_SUBMISSIONS,
    service: boundary.createSubmission,
    job: 'public-submission',
    validBody: { url: 'https://x.ai/bot/example' },
    invalidBody: { url: 'https://x.ai/bot/example/nested' },
  },
  {
    name: 'appeal',
    path: 'appeals',
    handler: POST_APPEALS,
    service: boundary.createAppeal,
    job: 'public-appeal',
    validBody: {
      botId: 'bot-1',
      ruleIds: ['R-01'],
      reason: 'Please review this audit rule.',
    },
    invalidBody: { botId: 'bot-1', ruleIds: [], reason: 'short' },
  },
];

describe.each(writeRoutes)('POST /api/v1/$name', ({ path, handler, service, job, validBody, invalidBody }) => {
  it('rejects a missing Origin before authentication or service work', async () => {
    const response = await handler(postRequest(path, { body: validBody, origin: null }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each(['https://other.test', 'https://bothot.test/'])('rejects the non-exact Origin %s', async (origin) => {
    const response = await handler(postRequest(path, { body: validBody, origin }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it('rejects a cross-site request before authentication even with a matching Origin', async () => {
    const response = await handler(postRequest(path, {
      body: validBody,
      headers: { 'sec-fetch-site': 'cross-site' },
    }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it('returns 401 for an unauthenticated write', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await handler(postRequest(path, { body: validBody }));

    await expectError(response, 401, 'unauthenticated');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 403 when RBAC rejects a deleted account', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: now });

    const response = await handler(postRequest(path, { body: validBody }));

    await expectError(response, 403, 'forbidden');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON without telemetry', async () => {
    const response = await handler(postRequest(path, { rawBody: '{' }));

    await expectError(response, 400, 'invalid_request');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 400 when the JSON does not match the request schema', async () => {
    const response = await handler(postRequest(path, { body: invalidBody }));

    await expectError(response, 400, 'invalid_request');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps a known service error without telemetry or revalidation', async () => {
    service.mockRejectedValue(new PublicApiError('not_found', 404));

    const response = await handler(postRequest(path, { body: validBody }));

    await expectError(response, 404, 'not_found');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('captures only a fixed job label for an unknown failure and returns a sanitized 500', async () => {
    service.mockRejectedValue(new Error(
      'secret-body raw/bot-1/version-1 DATABASE_URL=private-host user-1',
    ));

    const response = await handler(postRequest(path, {
      body: { ...validBody as Record<string, unknown>, secret: 'secret-body' },
    }));

    await expectError(response, 500, 'internal_error');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).toHaveBeenCalledTimes(1);
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith(job);
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /secret-body|raw\/|private-host|user-1|example-bot|bot-1/,
    );
  });
});

describe('POST /api/v1/submissions boundaries', () => {
  it('returns the accepted DTO with no-store and does not invalidate rankings', async () => {
    const response = await POST_SUBMISSIONS(postRequest('submissions', {
      body: {
        url: 'https://www.x.ai/bot/example/',
        reason: 'Missing from the board',
        citationUrls: ['https://example.test/citation'],
      },
      headers: { 'sec-fetch-site': 'same-origin' },
    }));

    expectNoStore(response);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      result: 'accepted',
      submissionId: 'submission-1',
      message: 'Submission accepted for review.',
    });
    expect(boundary.createSubmission).toHaveBeenCalledWith({
      userId: 'user-1',
      role: 'user',
      payload: {
        url: 'https://www.x.ai/bot/example/',
        reason: 'Missing from the board',
        citationUrls: ['https://example.test/citation'],
      },
    });
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('forwards the RBAC role used for team-member derivation', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'ops', deletedAt: null });

    const response = await POST_SUBMISSIONS(postRequest('submissions', {
      body: { url: 'https://x.ai/bot/example' },
    }));

    expect(response.status).toBe(200);
    expect(boundary.createSubmission).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1', role: 'ops',
    }));
  });

  it('returns a duplicate DTO without creating a submission or revalidating rankings', async () => {
    boundary.createSubmission.mockResolvedValue({
      result: 'duplicate',
      existingBotSlug: 'existing-bot',
      message: 'Bot is already listed.',
    });

    const response = await POST_SUBMISSIONS(postRequest('submissions', {
      body: { url: 'https://x.ai/bot/existing' },
    }));

    expectNoStore(response);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      result: 'duplicate',
      existingBotSlug: 'existing-bot',
      message: 'Bot is already listed.',
    });
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });

  it.each([
    'http://x.ai/bot/example',
    'https://x.ai/bot/example?utm_source=test',
    'https://x.ai/bot/example#reviews',
  ])('keeps the public schema HTTPS-only and query/hash-free for %s', async (url) => {
    const response = await POST_SUBMISSIONS(postRequest('submissions', { body: { url } }));

    await expectError(response, 400, 'invalid_request');
    expect(boundary.createSubmission).not.toHaveBeenCalled();
  });

  it('maps the daily-limit service error to a no-store 429', async () => {
    boundary.createSubmission.mockRejectedValue(new PublicApiError('rate_limited', 429));

    const response = await POST_SUBMISSIONS(postRequest('submissions', {
      body: { url: 'https://x.ai/bot/example' },
    }));

    await expectError(response, 429, 'rate_limited');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/appeals boundaries', () => {
  const validBody = {
    botId: 'bot-1',
    ruleIds: ['R-01'],
    reason: 'Please review this audit rule.',
  };

  it('revalidates rankings only after a successful appeal service commit', async () => {
    const response = await POST_APPEALS(postRequest('appeals', {
      body: { ...validBody, contactEmail: '', attachments: ['https://example.test/evidence'] },
    }));

    expectNoStore(response);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      id: 'appeal-1',
      status: 'open',
      openedAt: '2026-11-25T12:00:00.000Z',
      dueAt: '2026-12-02T12:00:00.000Z',
    });
    expect(boundary.createAppeal).toHaveBeenCalledWith({
      userId: 'user-1',
      payload: { ...validBody, contactEmail: '', attachments: ['https://example.test/evidence'] },
    });
    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(1);
    expect(boundary.createAppeal.mock.invocationCallOrder[0]).toBeLessThan(
      boundary.revalidateRankings.mock.invocationCallOrder[0],
    );
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps author mismatch to 422 manual_verification_required', async () => {
    boundary.createAppeal.mockRejectedValue(new PublicApiError('manual_verification_required', 422));

    const response = await POST_APPEALS(postRequest('appeals', { body: validBody }));

    await expectError(response, 422, 'manual_verification_required');
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each([
    { code: 'not_appealable', status: 422 },
    { code: 'invalid_rule', status: 422 },
  ] as const)('maps the known eligibility error $code', async ({ code, status }) => {
    boundary.createAppeal.mockRejectedValue(new PublicApiError(code, status));

    const response = await POST_APPEALS(postRequest('appeals', { body: validBody }));

    await expectError(response, status, code);
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each([
    { appealId: 'appeal-open' },
    { cooldownUntil: '2026-12-10T00:00:00.000Z' },
  ])('returns a 409 with only the safe conflict details %j', async (details) => {
    boundary.createAppeal.mockRejectedValue(new PublicApiError('conflict', 409, details));

    const response = await POST_APPEALS(postRequest('appeals', { body: validBody }));

    await expectError(response, 409, 'conflict', details);
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/appeals query boundaries', () => {
  it('returns 400 for an unsupported locale before authorization', async () => {
    const response = await GET_APPEALS(getRequest('appeals', 'locale=fr'));

    await expectError(response, 400, 'invalid_request');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.listAppeals).not.toHaveBeenCalled();
  });
});

const listRoutes: Array<{
  name: string;
  path: string;
  handler: GetHandler;
  service: typeof boundary.listSubmissions;
  job: string;
  expectedInput: Record<string, string | number>;
}> = [
  {
    name: 'submissions',
    path: 'submissions',
    handler: GET_SUBMISSIONS,
    service: boundary.listSubmissions,
    job: 'public-submissions',
    expectedInput: { userId: 'user-1', page: 2, pageSize: 5 },
  },
  {
    name: 'appeals',
    path: 'appeals',
    handler: GET_APPEALS,
    service: boundary.listAppeals,
    job: 'public-appeals',
    expectedInput: { userId: 'user-1', locale: 'zh', page: 2, pageSize: 5 },
  },
];

describe.each(listRoutes)('GET /api/v1/$name', ({ path, handler, service, job, expectedInput }) => {
  it('rejects cross-site personal reads before authorization without requiring Origin', async () => {
    const response = await handler(getRequest(path, '', {
      origin: allowedOrigin,
      'sec-fetch-site': 'cross-site',
    }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('does not require Origin and scopes the list to the authenticated user', async () => {
    const response = await handler(getRequest(
      path,
      'locale=zh&page=2&pageSize=5&userId=user-2',
    ));

    expectNoStore(response);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ total: 1, hasMore: false });
    expect(JSON.stringify(body)).not.toMatch(
      /rawStorageKey|raw_storage_key|raw\/|privateConfig|contactEmail|xHandle|submitterUserId/,
    );
    expect(service).toHaveBeenCalledWith(expectedInput);
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('applies schema defaults for pagination and appeal locale', async () => {
    const response = await handler(getRequest(path));

    expect(response.status).toBe(200);
    expect(service).toHaveBeenCalledWith({
      userId: 'user-1',
      ...(path === 'appeals' ? { locale: 'en' } : {}),
      page: 1,
      pageSize: 50,
    });
  });

  it.each(['page=0', 'page=1.5', 'pageSize=51'])(
    'returns 400 for invalid query %s before authorization or service work',
    async (query) => {
      const response = await handler(getRequest(path, query));

      await expectError(response, 400, 'invalid_request');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(service).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('returns 401 for an unauthenticated personal list', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await handler(getRequest(path));

    await expectError(response, 401, 'unauthenticated');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 403 when RBAC rejects the account', async () => {
    database.user.findUnique.mockResolvedValue(null);

    const response = await handler(getRequest(path));

    await expectError(response, 403, 'forbidden');
    expect(service).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps a known list error without telemetry', async () => {
    service.mockRejectedValue(new PublicApiError('service_unavailable', 503));

    const response = await handler(getRequest(path));

    await expectError(response, 503, 'service_unavailable');
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('captures only a fixed job label for an unknown list failure', async () => {
    service.mockRejectedValue(new Error(
      'private-host raw/bot-1/version-1 userId=user-1 locale=zh',
    ));

    const response = await handler(getRequest(path, 'locale=zh&page=2'));

    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledTimes(1);
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith(job);
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private-host|raw\/|user-1|locale=zh|example-bot/,
    );
  });
});
