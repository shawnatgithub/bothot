import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(),
  capturePublicApiError: vi.fn(),
  getMe: vi.fn(),
  deleteAccount: vi.fn(),
}));

const database = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
}));

vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/db', () => ({ prisma: database }));
vi.mock('@/lib/public-api/account', () => ({
  getMe: boundary.getMe,
  deleteAccount: boundary.deleteAccount,
}));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));

import { GET } from '@/app/api/v1/me/route';
import { DELETE } from '@/app/api/v1/me/account/route';
import { PublicApiError } from '@/lib/public-api/errors';

const allowedOrigin = 'https://bothot.test';
const sessionId = '3a3e4e96-72f4-4a35-b5f5-e4bd0b5799f2';
const now = new Date('2026-11-25T12:00:00.000Z');
const meDTO = {
  user: {
    id: 'user-1',
    role: 'user',
    locale: 'en',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  identities: [],
  upvotes: { items: [], total: 0, hasMore: false },
};
const deletionDTO = { deletedAt: now.toISOString(), signedOut: true };

const errorMessages: Record<string, string> = {
  invalid_request: 'Invalid request',
  unauthenticated: 'Authentication required',
  forbidden: 'Forbidden',
  conflict: 'Conflict',
  service_unavailable: 'Service unavailable',
  internal_error: 'Internal server error',
};

interface DeleteOptions {
  body?: unknown;
  rawBody?: string;
  origin?: string | null;
  headers?: Record<string, string>;
}

function getRequest(query = '', headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${allowedOrigin}/api/v1/me${query ? `?${query}` : ''}`, { headers });
}

function deleteRequest(options: DeleteOptions = {}): NextRequest {
  const headers = new Headers({
    'content-type': 'application/json',
    ...options.headers,
  });
  if (options.origin !== null) headers.set('origin', options.origin ?? allowedOrigin);
  const body = options.body === undefined
    ? { confirmation: 'DELETE', sessionId }
    : options.body;
  return new NextRequest(`${allowedOrigin}/api/v1/me/account`, {
    method: 'DELETE',
    headers,
    body: options.rawBody ?? JSON.stringify(body),
  });
}

async function expectError(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  await expect(response.json()).resolves.toEqual({
    error: { code, message: errorMessages[code] },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', allowedOrigin);
  boundary.auth.mockResolvedValue({
    user: { id: 'user-1', role: 'user', sessionId },
  });
  database.user.findUnique.mockResolvedValue({
    id: 'user-1',
    role: 'user',
    deletedAt: null,
  });
  boundary.getMe.mockResolvedValue(meDTO);
  boundary.deleteAccount.mockResolvedValue(deletionDTO);
});

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/v1/me', () => {
  it('scopes the response to the Session user and forwards only validated query fields', async () => {
    const response = await GET(getRequest(
      'locale=zh&page=2&pageSize=5&userId=user-2&role=admin',
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(meDTO);
    expect(boundary.getMe).toHaveBeenCalledWith({
      userId: 'user-1',
      query: { locale: 'zh', page: 2, pageSize: 5 },
    });
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('applies the public query defaults without accepting an identity override', async () => {
    const response = await GET(getRequest('userId=user-2'));

    expect(response.status).toBe(200);
    expect(boundary.getMe).toHaveBeenCalledWith({
      userId: 'user-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
  });

  it.each(['locale=fr', 'page=0', 'page=1.5', 'pageSize=51'])(
    'returns 400 before authorization for %s',
    async (query) => {
      const response = await GET(getRequest(query));

      await expectError(response, 400, 'invalid_request');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.getMe).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-site personal reads before authorization', async () => {
    const response = await GET(getRequest('', { 'sec-fetch-site': 'cross-site' }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.getMe).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 401 without a Session', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await GET(getRequest());

    await expectError(response, 401, 'unauthenticated');
    expect(boundary.getMe).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'user-1', role: 'user', deletedAt: now }])(
    'returns 403 when the RBAC user is missing or deleted',
    async (user) => {
      database.user.findUnique.mockResolvedValue(user);

      const response = await GET(getRequest());

      await expectError(response, 403, 'forbidden');
      expect(boundary.getMe).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('allows an active staff profile through the shared user permission', async () => {
    database.user.findUnique.mockResolvedValue({
      id: 'staff-1',
      role: 'reviewer',
      deletedAt: null,
    });
    boundary.auth.mockResolvedValue({ user: { id: 'staff-1', role: 'reviewer' } });
    boundary.getMe.mockResolvedValue({
      ...meDTO,
      user: { ...meDTO.user, id: 'staff-1', role: 'reviewer' },
    });

    const response = await GET(getRequest());

    expect(response.status).toBe(200);
    expect(boundary.getMe).toHaveBeenCalledWith({
      userId: 'staff-1',
      query: { locale: 'en', page: 1, pageSize: 50 },
    });
  });

  it('maps a known service error without telemetry', async () => {
    boundary.getMe.mockRejectedValue(new PublicApiError('forbidden', 403));

    const response = await GET(getRequest());

    await expectError(response, 403, 'forbidden');
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('sanitizes unknown failures with only the fixed job label', async () => {
    boundary.getMe.mockRejectedValue(new Error('private@example.test raw/bot-1/version-1'));

    const response = await GET(getRequest());

    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-me');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private@example|raw\/|user-1/,
    );
  });
});

describe('DELETE /api/v1/me/account', () => {
  it.each([null, 'https://other.test', 'https://bothot.test/'])(
    'rejects non-exact Origin %s before authentication',
    async (origin) => {
      const response = await DELETE(deleteRequest({ origin }));

      await expectError(response, 403, 'forbidden');
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.deleteAccount).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-site metadata even with a matching Origin', async () => {
    const response = await DELETE(deleteRequest({
      headers: { 'sec-fetch-site': 'cross-site' },
    }));

    await expectError(response, 403, 'forbidden');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(boundary.deleteAccount).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('returns 401 without a Session', async () => {
    boundary.auth.mockResolvedValue(null);

    const response = await DELETE(deleteRequest());

    await expectError(response, 401, 'unauthenticated');
    expect(boundary.deleteAccount).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'user-1', role: 'user', deletedAt: now }])(
    'returns 403 when the RBAC user is missing or deleted',
    async (user) => {
      database.user.findUnique.mockResolvedValue(user);

      const response = await DELETE(deleteRequest());

      await expectError(response, 403, 'forbidden');
      expect(boundary.deleteAccount).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('returns 400 for malformed JSON without telemetry', async () => {
    const response = await DELETE(deleteRequest({ rawBody: '{' }));

    await expectError(response, 400, 'invalid_request');
    expect(boundary.deleteAccount).not.toHaveBeenCalled();
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { confirmation: 'DELETE' },
    { confirmation: 'DELETE', sessionId: 'not-a-uuid' },
    { confirmation: 'delete', sessionId },
    { confirmation: true, sessionId },
    null,
  ])(
    'returns 400 for malformed confirmation or session binding %j',
    async (body) => {
      const response = await DELETE(deleteRequest({ body }));

      await expectError(response, 400, 'invalid_request');
      expect(boundary.deleteAccount).not.toHaveBeenCalled();
      expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
    },
  );

  it('returns the exact no-store deletion DTO, clears the session cookie, and ignores identity overrides', async () => {
    const response = await DELETE(deleteRequest({
      body: {
        confirmation: 'DELETE',
        sessionId,
        userId: 'user-2',
        role: 'admin',
      },
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(deletionDTO);
    expect(boundary.deleteAccount).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(response.cookies.get('authjs.session-token')).toMatchObject({
      value: '',
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 0,
    });
    expect(response.cookies.get('__Secure-authjs.session-token')).toMatchObject({
      value: '',
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: 0,
    });
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('rejects deletion when the request belongs to an earlier session', async () => {
    const response = await DELETE(deleteRequest({
      body: {
        confirmation: 'DELETE',
        sessionId: 'b52a1dc1-c6af-4be6-a6f5-a44f421f32e3',
      },
    }));

    await expectError(response, 409, 'conflict');
    expect(boundary.deleteAccount).not.toHaveBeenCalled();
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('maps the ordinary-user service guard to 403 without telemetry', async () => {
    database.user.findUnique.mockResolvedValue({
      id: 'staff-1',
      role: 'admin',
      deletedAt: null,
    });
    boundary.auth.mockResolvedValue({
      user: { id: 'staff-1', role: 'admin', sessionId },
    });
    boundary.deleteAccount.mockRejectedValue(new PublicApiError('forbidden', 403));

    const response = await DELETE(deleteRequest());

    await expectError(response, 403, 'forbidden');
    expect(boundary.deleteAccount).toHaveBeenCalledWith({ userId: 'staff-1' });
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('sanitizes unknown failures with only the fixed job label', async () => {
    boundary.deleteAccount.mockRejectedValue(new Error(
      'private@example.test raw/bot-1/version-1 user-1',
    ));

    const response = await DELETE(deleteRequest());

    await expectError(response, 500, 'internal_error');
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-account-delete');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private@example|raw\/|user-1/,
    );
  });
});
