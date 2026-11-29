import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLinkTicket,
  LINK_TICKET_COOKIE,
  LINK_TICKET_MAX_AGE_SECONDS,
  type LinkProvider,
  LinkTicketStoreUnavailableError,
  linkTicketCookieOptions,
  verifyLinkTicket,
} from '../../src/lib/auth/link-ticket';
import {
  GET as authGET,
  POST as authPOST,
} from '../../src/app/api/auth/[...nextauth]/route';
import { POST as linkPOST } from '../../src/app/api/auth/link/[provider]/route';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  signIn: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  getRedis: vi.fn(),
  redisSet: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: mocks.auth,
  signIn: mocks.signIn,
  handlers: { GET: mocks.get, POST: mocks.post },
}));

vi.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: mocks.findUser } },
}));

vi.mock('@/lib/redis', () => ({
  getRedis: mocks.getRedis,
}));

const now = new Date('2026-11-24T00:00:00.000Z');
const origin = 'http://localhost:3000';
const sessionId = '9d800b43-214f-4b91-9f51-c727f4a49a71';
const authorizationUrl = 'https://provider.example/oauth2/authorize?state=example';

function decodePayload(token: string): Record<string, unknown> {
  const [payload] = token.split('.');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
}

function ticketInput(provider: LinkProvider = 'github') {
  return {
    userId: 'user-1',
    provider,
    sessionId,
    authProvider: 'x' as const,
    github2faCheckedAt: null,
  };
}

function linkRequest(provider: string, requestOrigin: string | null = origin) {
  const headers = new Headers();
  if (requestOrigin !== null) headers.set('origin', requestOrigin);
  return new NextRequest(`${origin}/api/auth/link/${provider}?userId=caller-controlled`, {
    method: 'POST',
    headers,
  });
}

function routeContext(provider: string) {
  return { params: Promise.resolve({ provider }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('AUTH_SECRET', 'test-only-secret-that-is-long-enough-for-hmac');
  mocks.redisSet.mockResolvedValue('OK');
  mocks.getRedis.mockReturnValue({ set: mocks.redisSet });
  mocks.signIn.mockResolvedValue(authorizationUrl);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('account-link tickets', () => {
  it('round-trips a session-bound signed ticket and atomically marks it as consumed', async () => {
    const token = createLinkTicket(ticketInput(), now);

    expect(decodePayload(token)).toEqual({
      userId: 'user-1',
      provider: 'github',
      sessionId,
      authProvider: 'x',
      github2faCheckedAt: null,
      nonce: expect.any(String),
      exp: now.getTime() + LINK_TICKET_MAX_AGE_SECONDS * 1000,
    });
    await expect(verifyLinkTicket(token, 'github', sessionId, now)).resolves.toEqual({
      userId: 'user-1',
      sessionId,
      authProvider: 'x',
      github2faCheckedAt: null,
    });
    expect(mocks.redisSet).toHaveBeenCalledWith(
      expect.stringMatching(/^bothot:auth:link:used:/),
      '1',
      { nx: true, px: LINK_TICKET_MAX_AGE_SECONDS * 1000 },
    );
  });

  it('rejects a ticket for a different provider', async () => {
    const token = createLinkTicket(ticketInput('twitter'), now);

    await expect(verifyLinkTicket(token, 'github', sessionId, now)).resolves.toBeNull();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it('rejects a ticket when the current stable session identifier changed', async () => {
    const token = createLinkTicket(ticketInput(), now);

    await expect(
      verifyLinkTicket(token, 'github', 'replacement-session-id', now),
    ).resolves.toBeNull();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it('rejects a ticket when the session identifier is missing', async () => {
    const token = createLinkTicket(ticketInput(), now);

    await expect(verifyLinkTicket(token, 'github', '', now)).resolves.toBeNull();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it('rejects a tampered payload', async () => {
    const token = createLinkTicket(ticketInput(), now);
    const [payload, signature] = token.split('.');
    const altered = Buffer.from(
      JSON.stringify({ ...decodePayload(token), userId: 'attacker-controlled' }),
      'utf8',
    ).toString('base64url');

    await expect(
      verifyLinkTicket(`${altered}.${signature}`, 'github', sessionId, now),
    ).resolves.toBeNull();
    expect(payload).not.toBe(altered);
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it('rejects a tampered signature', async () => {
    const token = createLinkTicket(ticketInput(), now);
    const [payload, signature] = token.split('.');
    const alteredSignature = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;

    await expect(
      verifyLinkTicket(`${payload}.${alteredSignature}`, 'github', sessionId, now),
    ).resolves.toBeNull();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it.each(['=', '==', '.', '!'])(
    'rejects noncanonical base64url signature decoration %s',
    async (decoration) => {
      const token = createLinkTicket(ticketInput(), now);
      const [payload, signature] = token.split('.');

      await expect(
        verifyLinkTicket(`${payload}.${signature}${decoration}`, 'github', sessionId, now),
      ).resolves.toBeNull();
      expect(mocks.redisSet).not.toHaveBeenCalled();
    },
  );

  it('rejects an expired ticket without consuming it', async () => {
    const token = createLinkTicket(ticketInput(), now);
    const expiredAt = new Date(now.getTime() + LINK_TICKET_MAX_AGE_SECONDS * 1000 + 1);

    await expect(
      verifyLinkTicket(token, 'github', sessionId, expiredAt),
    ).resolves.toBeNull();
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it.each(['not-a-ticket', '!!!.???', 'e30.invalid'])(
    'rejects malformed ticket %s',
    async (token) => {
      await expect(verifyLinkTicket(token, 'github', sessionId, now)).resolves.toBeNull();
      expect(mocks.redisSet).not.toHaveBeenCalled();
    },
  );

  it('rejects a replay when the atomic Redis claim fails', async () => {
    const token = createLinkTicket(ticketInput(), now);
    mocks.redisSet.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);

    await expect(verifyLinkTicket(token, 'github', sessionId, now)).resolves.toEqual({
      userId: 'user-1',
      sessionId,
      authProvider: 'x',
      github2faCheckedAt: null,
    });
    await expect(verifyLinkTicket(token, 'github', sessionId, now)).resolves.toBeNull();
  });

  it('fails closed when Redis is unavailable', async () => {
    const token = createLinkTicket(ticketInput(), now);
    mocks.getRedis.mockReturnValueOnce(null);

    await expect(verifyLinkTicket(token, 'github', sessionId, now)).rejects.toBeInstanceOf(
      LinkTicketStoreUnavailableError,
    );
  });

  it('propagates Redis failures instead of permitting replay', async () => {
    const token = createLinkTicket(ticketInput(), now);
    const failure = new Error('redis unavailable');
    mocks.redisSet.mockRejectedValueOnce(failure);

    await expect(verifyLinkTicket(token, 'github', sessionId, now)).rejects.toBe(failure);
  });

  it('uses a short-lived HttpOnly SameSite=Lax cookie scoped to Auth.js', () => {
    expect(LINK_TICKET_COOKIE).toBe('bothot.auth.link');
    expect(linkTicketCookieOptions(false)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 600,
      secure: false,
    });
    expect(linkTicketCookieOptions(true)).toMatchObject({ secure: true });
  });
});

describe('account-link initiation route', () => {
  it('rejects unauthenticated requests', async () => {
    mocks.auth.mockResolvedValueOnce(null);

    const response = await linkPOST(linkRequest('github'), routeContext('github'));

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it('rejects an authenticated session without a stable session identifier', async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: 'session-user-1' } });

    const response = await linkPOST(linkRequest('github'), routeContext('github'));

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it('rejects unsupported providers before authenticating', async () => {
    const response = await linkPOST(linkRequest('google'), routeContext('google'));

    expect(response.status).toBe(404);
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it('rejects cross-origin requests before authenticating', async () => {
    const response = await linkPOST(
      linkRequest('github', 'https://attacker.example'),
      routeContext('github'),
    );

    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it('rejects requests without an Origin header', async () => {
    const response = await linkPOST(linkRequest('github', null), routeContext('github'));

    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
  });

  it('starts the server-side Auth.js flow after same-origin and session checks', async () => {
    mocks.auth.mockResolvedValueOnce({
      user: {
        id: 'session-user-1',
        sessionId,
        role: 'user',
        authProvider: 'x',
        github2fa: false,
        github2faCheckedAt: null,
      },
    });

    const response = await linkPOST(linkRequest('github'), routeContext('github'));

    expect(mocks.signIn).toHaveBeenCalledWith('github', { redirect: false });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(authorizationUrl);
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toContain(`${LINK_TICKET_COOKIE}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toContain('Path=/api/auth');
    expect(setCookie).toContain('Max-Age=600');
    expect(setCookie).not.toContain('Secure');

    const token = setCookie?.split(';')[0].split('=')[1];
    expect(token).toBeDefined();
    expect(decodePayload(token!)).toMatchObject({
      userId: 'session-user-1',
      sessionId,
      provider: 'github',
      authProvider: 'x',
      github2faCheckedAt: null,
    });
    await expect(verifyLinkTicket(token!, 'github', sessionId, new Date())).resolves.toEqual({
      userId: 'session-user-1',
      sessionId,
      authProvider: 'x',
      github2faCheckedAt: null,
    });
  });

  it('sets a Secure link cookie when the request uses HTTPS', async () => {
    mocks.auth.mockResolvedValueOnce({
      user: {
        id: 'session-user-1',
        sessionId,
        role: 'reviewer',
        authProvider: 'github',
        github2fa: true,
        github2faCheckedAt: now.getTime(),
      },
    });
    const request = new NextRequest('https://bothot.example/api/auth/link/twitter', {
      method: 'POST',
      headers: { origin: 'https://bothot.example' },
    });

    const response = await linkPOST(request, routeContext('twitter'));

    expect(response.status).toBe(303);
    expect(response.headers.get('set-cookie')).toContain('Secure');
    const token = response.headers.get('set-cookie')?.split(';')[0].split('=')[1];
    await expect(verifyLinkTicket(token!, 'twitter', sessionId, new Date())).resolves.toEqual({
      userId: 'session-user-1',
      sessionId,
      authProvider: 'github',
      github2faCheckedAt: now.getTime(),
    });
  });
});

describe('Auth.js sign-in route', () => {
  it.each([
    '/api/auth/signin/github?scope=write:repo',
    '/api/auth/signin/github/?scope=write:repo',
    '/api/auth/signin//github?scope=write:repo',
    '/api/auth/signin/github?scope=read:user&scope=write:repo',
    '/api/auth/signin/twitter?scope=users.read%20tweet.write%20offline.access',
    '/api/auth/signin/github?redirect_uri=https%3A%2F%2Fattacker.example',
    '/api/auth/signin/github?client_id=attacker-controlled',
    '/api/auth/signin/github?response_type=token',
  ])('rejects caller authorization parameters at %s', async (path) => {
    mocks.post.mockResolvedValueOnce(new Response('authorization-started', { status: 302 }));
    const request = new NextRequest(`${origin}${path}`, { method: 'POST' });

    const response = await authPOST(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Unsupported authorization parameters',
    });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('preserves the callback URL without forwarding authorization overrides', async () => {
    mocks.post.mockImplementationOnce(async (request: NextRequest) => new Response(request.url));
    const request = new NextRequest(
      `${origin}/api/auth/signin/github?callbackUrl=%2Fen%2F`,
      { method: 'POST' },
    );

    const response = await authPOST(request);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(
      'http://localhost:3000/api/auth/signin/github?callbackUrl=%2Fen%2F',
    );
  });
});

describe('Auth.js callback route', () => {
  it.each([
    ['GET', authGET, mocks.get],
    ['POST', authPOST, mocks.post],
  ] as const)('clears the link ticket after %s callback handling', async (_method, handler, mock) => {
    mock.mockResolvedValueOnce(
      new Response('callback-body', {
        status: 302,
        headers: { location: '/', 'set-cookie': 'authjs.session-token=session-value; Path=/' },
      }),
    );
    const request = new NextRequest(`${origin}/api/auth/callback/github?code=example`);

    const response = await handler(request);
    const body = await response.text();

    expect(response.status).toBe(302);
    expect(body).toBe('callback-body');
    expect(response.headers.get('location')).toBe('/');
    expect(response.headers.getSetCookie()).toEqual([
      'authjs.session-token=session-value; Path=/',
      expect.stringContaining(`${LINK_TICKET_COOKIE}=;`),
    ]);
    expect(response.headers.getSetCookie()[1]).toContain('Max-Age=0');
    expect(response.headers.getSetCookie()[1]).toContain('HttpOnly');
    expect(response.headers.getSetCookie()[1]).toContain('SameSite=Lax');
    expect(response.headers.getSetCookie()[1]).toContain('Path=/api/auth');
  });

  it.each([
    '/api/auth/callback/github/',
    '/api/auth/callback//github',
  ])('clears the link ticket for normalized callback path %s', async (path) => {
    mocks.get.mockResolvedValueOnce(new Response('callback-body', { status: 302 }));
    const request = new NextRequest(`${origin}${path}?code=example`);

    const response = await authGET(request);

    expect(response.headers.getSetCookie()).toEqual([
      expect.stringContaining(`${LINK_TICKET_COOKIE}=;`),
    ]);
  });

  it('does not clear a pending ticket on non-callback Auth.js requests', async () => {
    mocks.get.mockResolvedValueOnce(new Response('providers', { status: 200 }));
    const request = new NextRequest(`${origin}/api/auth/providers`);

    const response = await authGET(request);

    expect(response.headers.get('set-cookie')).toBeNull();
    await expect(response.text()).resolves.toBe('providers');
  });
});
