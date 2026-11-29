import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const authBoundary = vi.hoisted(() => ({
  auth: vi.fn(),
  findUser: vi.fn(),
  headers: new Headers(),
  cookies: new Map<string, string>(),
  realAuth: undefined as undefined | typeof import('@/lib/auth')['auth'],
}));

vi.mock('next/headers', () => ({
  headers: async () => authBoundary.headers,
  cookies: async () => ({
    get: (name: string) => authBoundary.cookies.get(name),
    set: (name: string, value: string) => authBoundary.cookies.set(name, value),
  }),
}));

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  authBoundary.realAuth = actual.auth;
  return { ...actual, auth: authBoundary.auth };
});

vi.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: authBoundary.findUser } },
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => null }));

const origin = 'http://localhost:3000';
let authGET: (request: NextRequest) => Promise<Response>;
let authPOST: (request: NextRequest) => Promise<Response>;
let authHandlers: typeof import('@/lib/auth')['handlers'];
let linkPOST: (
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) => Promise<Response>;

beforeEach(() => {
  authBoundary.auth.mockReset();
  authBoundary.findUser.mockReset();
  authBoundary.headers = new Headers();
  authBoundary.cookies.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

beforeAll(async () => {
  vi.stubEnv('AUTH_URL', origin);
  vi.stubEnv('AUTH_SECRET', 'integration-test-secret-that-is-long-enough');
  vi.stubEnv('AUTH_GITHUB_ID', 'github-test-id');
  vi.stubEnv('AUTH_GITHUB_SECRET', 'github-test-secret');
  vi.stubEnv('AUTH_X_CLIENT_ID', 'x-test-id');
  vi.stubEnv('AUTH_X_CLIENT_SECRET', 'x-test-secret');
  const route = await import('../../src/app/api/auth/[...nextauth]/route');
  authGET = route.GET;
  authPOST = route.POST;
  authHandlers = (await import('@/lib/auth')).handlers;
  const linkRoute = await import('../../src/app/api/auth/link/[provider]/route');
  linkPOST = linkRoute.POST;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function csrfCredentials() {
  const response = await authGET(new NextRequest(`${origin}/api/auth/csrf`));
  expect(response.status).toBe(200);
  const body = (await response.json()) as { csrfToken: string };
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .join('; ');
  return { csrfToken: body.csrfToken, cookie };
}

function signInRequest(path: string, csrfToken?: string, cookie?: string) {
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded' });
  if (cookie) headers.set('cookie', cookie);
  const body = new URLSearchParams({ callbackUrl: '/en/' });
  if (csrfToken) body.set('csrfToken', csrfToken);
  return new NextRequest(`${origin}${path}`, { method: 'POST', headers, body });
}

describe('Auth.js route integration', () => {
  it.each([
    ['github', '/api/auth/signin/github', 'https://github.com', 'read:user', 'github-test-id'],
    ['twitter', '/api/auth/signin/twitter', 'https://x.com', 'users.read', 'x-test-id'],
    [
      'github',
      '/api/auth/signin/github/',
      'https://github.com',
      'read:user',
      'github-test-id',
    ],
    [
      'github',
      '/api/auth/signin//github',
      'https://github.com',
      'read:user',
      'github-test-id',
    ],
  ] as const)(
    'creates a CSRF-protected %s authorization URL at %s with the configured scope',
    async (provider, path, authorizationOrigin, scope, clientId) => {
      const { csrfToken, cookie } = await csrfCredentials();

      const response = await authPOST(signInRequest(path, csrfToken, cookie));

      expect(response.status).toBe(302);
      const location = response.headers.get('location');
      expect(location).not.toBeNull();
      const authorizationUrl = new URL(location!);
      expect(authorizationUrl.origin).toBe(authorizationOrigin);
      expect(authorizationUrl.searchParams.get('scope')).toBe(scope);
      expect(authorizationUrl.searchParams.get('client_id')).toBe(clientId);
      expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(
        `${origin}/api/auth/callback/${provider}`,
      );
      expect(authorizationUrl.searchParams.get('response_type')).toBe('code');
      if (provider === 'twitter') {
        expect(authorizationUrl.searchParams.get('state')).toBeTruthy();
        expect(authorizationUrl.searchParams.get('code_challenge')).toBeTruthy();
        expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
      }
    },
  );

  it.each([
    '/api/auth/signin/github?scope=write:repo',
    '/api/auth/signin/github?%73cope=write:repo',
    '/api/auth/signin/github?scope=read:user&scope=write:repo',
    '/api/auth/signin/twitter?scope=users.read%20tweet.write%20offline.access',
  ])('rejects authorization overrides even with valid CSRF at %s', async (path) => {
    const { csrfToken, cookie } = await csrfCredentials();

    const response = await authPOST(signInRequest(path, csrfToken, cookie));

    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    await expect(response.json()).resolves.toEqual({
      error: 'Unsupported authorization parameters',
    });
  });

  it.each([
    ['missing', undefined, undefined],
    ['invalid', 'invalid-csrf-token', 'valid-cookie'],
  ] as const)('rejects %s CSRF before starting OAuth', async (_case, token, cookieMode) => {
    const credentials = cookieMode === 'valid-cookie' ? await csrfCredentials() : undefined;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await authPOST(
        signInRequest('/api/auth/signin/github', token, credentials?.cookie),
      );

      expect(response.status).toBe(302);
      const location = response.headers.get('location');
      expect(location).not.toBeNull();
      const redirectUrl = new URL(location!);
      expect(redirectUrl.pathname).toBe('/api/auth/signin');
      expect(redirectUrl.searchParams.get('error')).toBe('MissingCSRF');
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('deleted-account session invalidation', () => {
  function renewedSessionResponse() {
    return new Response(JSON.stringify({ user: { id: 'user-1' } }), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'authjs.session-token=renewed; Path=/; HttpOnly; SameSite=Lax',
      },
    });
  }

  it('does not invoke the JWT-renewing handler and clears both cookies after deletion', async () => {
    const upstream = renewedSessionResponse();
    const handlerSpy = vi.spyOn(authHandlers, 'GET').mockResolvedValue(upstream);
    authBoundary.auth.mockResolvedValue({ user: { id: 'user-1' } });
    authBoundary.findUser.mockResolvedValue({ deletedAt: new Date('2026-11-26T12:00:00.000Z') });

    const response = await authGET(new NextRequest(`${origin}/api/auth/session`, {
      headers: { cookie: 'authjs.session-token=old-session' },
    }));

    expect(handlerSpy).not.toHaveBeenCalled();
    expect(authBoundary.findUser).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { deletedAt: true },
    });
    await expect(response.json()).resolves.toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    const cookies = response.headers.getSetCookie().join('; ');
    expect(cookies).toContain('authjs.session-token=;');
    expect(cookies).toContain('__Secure-authjs.session-token=;');
    expect(cookies).not.toContain('renewed');
  });

  it('returns a non-cached null session for anonymous requests without a user lookup', async () => {
    const handlerSpy = vi.spyOn(authHandlers, 'GET').mockResolvedValue(renewedSessionResponse());
    authBoundary.auth.mockResolvedValue(null);

    const response = await authGET(new NextRequest(`${origin}/api/auth/session`));

    expect(handlerSpy).not.toHaveBeenCalled();
    expect(authBoundary.findUser).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(response.json()).resolves.toBeNull();
  });

  it('does not forward renewal cookies from a real Auth.js JWT session action', async () => {
    const secret = process.env.AUTH_SECRET;
    const realAuth = authBoundary.realAuth;
    if (!secret || !realAuth) throw new Error('Real Auth.js test boundary is unavailable');
    const sessionId = '9d800b43-214f-4b91-9f51-c727f4a49a71';
    const token = await encode({
      token: {
        sub: 'user-1',
        id: 'user-1',
        sessionId,
        role: 'user',
        authProvider: 'x',
        github2fa: false,
        github2faCheckedAt: null,
        exp: Math.floor(Date.now() / 1000) + 3_600,
      },
      secret,
      salt: 'authjs.session-token',
    });
    authBoundary.headers = new Headers({ cookie: `authjs.session-token=${token}` });
    authBoundary.auth.mockImplementation(() => realAuth());
    authBoundary.findUser.mockResolvedValue({ deletedAt: null });
    const handlerSpy = vi.spyOn(authHandlers, 'GET').mockResolvedValue(renewedSessionResponse());

    const response = await authGET(new NextRequest(`${origin}/api/auth/session`));

    expect(handlerSpy).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(response.json()).resolves.toMatchObject({
      user: { id: 'user-1', sessionId, role: 'user', authProvider: 'x' },
    });
  });

  it('returns an active session without renewing or replacing its JWT cookie', async () => {
    const upstream = renewedSessionResponse();
    const handlerSpy = vi.spyOn(authHandlers, 'GET').mockResolvedValue(upstream);
    const session = {
      user: { id: 'user-1', role: 'user' },
      expires: '2099-01-01T00:00:00.000Z',
    };
    authBoundary.auth.mockResolvedValue(session);
    authBoundary.findUser.mockResolvedValue({ deletedAt: null });

    const response = await authGET(new NextRequest(`${origin}/api/auth/session`));

    expect(handlerSpy).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual(session);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe('account-link Auth.js integration', () => {
  it.each([
    ['github', 'https://github.com', 'read:user'],
    ['twitter', 'https://x.com', 'users.read'],
  ] as const)(
    'starts a real %s authorization flow after same-origin and session checks',
    async (provider, authorizationOrigin, scope) => {
      authBoundary.auth.mockResolvedValue({
        user: {
          id: 'user-1',
          sessionId: '9d800b43-214f-4b91-9f51-c727f4a49a71',
          role: 'user',
          authProvider: 'x',
          github2fa: false,
          github2faCheckedAt: null,
        },
      });
      authBoundary.headers = new Headers({ origin, referer: `${origin}/en/` });

      const response = await linkPOST(
        new NextRequest(`${origin}/api/auth/link/${provider}`, {
          method: 'POST',
          headers: { origin },
        }),
        { params: Promise.resolve({ provider }) },
      );

      expect(response.status).toBe(303);
      const location = response.headers.get('location');
      expect(location).not.toBeNull();
      const authorizationUrl = new URL(location!);
      expect(authorizationUrl.origin).toBe(authorizationOrigin);
      expect(authorizationUrl.searchParams.get('scope')).toBe(scope);
      expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(
        `${origin}/api/auth/callback/${provider}`,
      );
      expect(authorizationUrl.searchParams.get('code_challenge')).toBeTruthy();
      expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
      expect(authBoundary.cookies.has('authjs.pkce.code_verifier')).toBe(true);
      if (provider === 'twitter') {
        expect(authorizationUrl.searchParams.get('state')).toBeTruthy();
        expect(authBoundary.cookies.has('authjs.state')).toBe(true);
      }
      expect(response.headers.get('set-cookie')).toContain('bothot.auth.link=');
    },
  );
});
