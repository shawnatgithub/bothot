import type { Account, User } from 'next-auth';
import type { NextAuthConfig } from 'next-auth';
import type { JWT } from 'next-auth/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authConfig } from '../../src/lib/auth/config';
import {
  DeletedUserError,
  IdentityAlreadyLinkedError,
  InvalidOAuthIdentityError,
  ProviderAlreadyLinkedError,
} from '../../src/lib/auth/identity';

const authMocks = vi.hoisted(() => ({
  auth: vi.fn(),
  resolveOAuthUser: vi.fn(),
  verifyLinkTicket: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: authMocks.auth }));

vi.mock('@/lib/auth/link-ticket', () => ({
  LINK_TICKET_COOKIE: 'bothot.auth.link',
  verifyLinkTicket: authMocks.verifyLinkTicket,
}));

vi.mock('@/lib/auth/identity', () => ({
  resolveOAuthUser: authMocks.resolveOAuthUser,
  IdentityAlreadyLinkedError: class IdentityAlreadyLinkedError extends Error {},
  DeletedUserError: class DeletedUserError extends Error {},
  InvalidOAuthIdentityError: class InvalidOAuthIdentityError extends Error {},
  ProviderAlreadyLinkedError: class ProviderAlreadyLinkedError extends Error {},
}));

vi.mock('node:crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:crypto')>()),
  randomUUID: () => '9d800b43-214f-4b91-9f51-c727f4a49a71',
}));

vi.mock('next/headers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers')>()),
  cookies: authMocks.cookies,
}));

type Callbacks = NonNullable<NextAuthConfig['callbacks']>;
type SignInParams = Parameters<NonNullable<Callbacks['signIn']>>[0];
type JwtParams = Parameters<NonNullable<Callbacks['jwt']>>[0];
type SessionParams = Parameters<NonNullable<Callbacks['session']>>[0];

const NOW = Date.parse('2026-11-24T00:00:00.000Z');
const sessionId = '9d800b43-214f-4b91-9f51-c727f4a49a71';

function account(provider: 'github' | 'twitter'): Account {
  return {
    provider,
    providerAccountId: `${provider}-user-1`,
    type: 'oauth',
    access_token: 'do-not-persist',
    refresh_token: 'do-not-persist',
  };
}

function providerUser(): User {
  return {
    id: 'provider-profile-id',
    name: 'Example User',
    email: 'user@example.com',
    image: 'https://example.com/avatar.png',
  };
}

async function signIn(params: SignInParams) {
  return authConfig.callbacks?.signIn?.(params);
}

async function jwt(params: JwtParams) {
  return authConfig.callbacks?.jwt?.(params);
}

async function session(params: SessionParams) {
  return authConfig.callbacks?.session?.(params);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.resetAllMocks();
  authMocks.cookies.mockReturnValue({ get: vi.fn().mockReturnValue(null) });
  authMocks.auth.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Auth.js signIn policy', () => {
  it('replaces the provider user ID with the internal user ID and role', async () => {
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'internal-user-1', role: 'reviewer' });
    const user = providerUser();

    await expect(
      signIn({ user, account: account('github'), profile: { two_factor_authentication: true } }),
    ).resolves.toBe(true);
    expect(user).toMatchObject({ id: 'internal-user-1', role: 'reviewer' });
  });

  it('allows regular users to sign in with X', async () => {
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'internal-user-1', role: 'user' });

    await expect(
      signIn({
        user: providerUser(),
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
      }),
    ).resolves.toBe(true);
  });

  it('denies privileged roles that sign in through X', async () => {
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'internal-user-1', role: 'ops' });

    await expect(
      signIn({
        user: providerUser(),
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
      }),
    ).resolves.toBe(false);
  });

  it('denies admin GitHub sign-in without two-factor authentication', async () => {
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'internal-user-1', role: 'admin' });

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { two_factor_authentication: false },
      }),
    ).resolves.toBe(false);
  });

  it('allows admin GitHub sign-in with two-factor authentication', async () => {
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'internal-user-1', role: 'admin' });

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { two_factor_authentication: true },
      }),
    ).resolves.toBe(true);
  });

  it.each([
    IdentityAlreadyLinkedError,
    ProviderAlreadyLinkedError,
    DeletedUserError,
    InvalidOAuthIdentityError,
  ])('denies expected identity failures without leaking provider tokens', async (ErrorType) => {
    authMocks.resolveOAuthUser.mockRejectedValue(new ErrorType());

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).resolves.toBe(false);
  });

  it('propagates unexpected persistence failures', async () => {
    const failure = new Error('database unavailable');
    authMocks.resolveOAuthUser.mockRejectedValue(failure);

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).rejects.toBe(failure);
  });

  it('rejects callback input without an OAuth account and profile', async () => {
    await expect(signIn({ user: providerUser() })).resolves.toBe(false);
    expect(authMocks.resolveOAuthUser).not.toHaveBeenCalled();
  });

  it('passes the user from a valid session-bound link ticket to identity resolution', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'signed-link-ticket' }),
    });
    authMocks.auth.mockResolvedValue({
      user: { id: 'session-user-1', sessionId, role: 'user', authProvider: 'x' },
    });
    authMocks.verifyLinkTicket.mockResolvedValue({
      userId: 'session-user-1',
      sessionId,
      authProvider: 'x',
      github2faCheckedAt: null,
    });
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'session-user-1', role: 'user' });

    await expect(
      signIn({
        user: providerUser(),
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
      }),
    ).resolves.toBe(true);
    expect(authMocks.verifyLinkTicket).toHaveBeenCalledWith(
      'signed-link-ticket',
      'twitter',
      sessionId,
    );
    expect(authMocks.resolveOAuthUser).toHaveBeenCalledWith({
      account: account('twitter'),
      profile: { data: { username: 'x_user' } },
      linkUserId: 'session-user-1',
    });
  });

  it('allows a privileged GitHub user to link X while preserving GitHub authentication', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'signed-link-ticket' }),
    });
    authMocks.auth.mockResolvedValue({
      user: { id: 'session-user-1', sessionId, role: 'reviewer', authProvider: 'github' },
    });
    authMocks.verifyLinkTicket.mockResolvedValue({
      userId: 'session-user-1',
      sessionId,
      authProvider: 'github',
      github2faCheckedAt: NOW,
    });
    authMocks.resolveOAuthUser.mockResolvedValue({ id: 'session-user-1', role: 'reviewer' });
    const user = providerUser();

    await expect(
      signIn({
        user,
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
      }),
    ).resolves.toBe(true);
    expect(user).toMatchObject({
      id: 'session-user-1',
      role: 'reviewer',
      identityLinked: true,
      linkSessionId: sessionId,
      linkAuthProvider: 'github',
      linkGithub2fa: true,
      linkGithub2faCheckedAt: NOW,
    });
  });

  it('rejects a link callback when the initiating session is gone', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'signed-link-ticket' }),
    });
    authMocks.auth.mockResolvedValue(null);

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).resolves.toBe(false);
    expect(authMocks.verifyLinkTicket).not.toHaveBeenCalled();
    expect(authMocks.resolveOAuthUser).not.toHaveBeenCalled();
  });

  it('rejects a link callback when the current session user or identifier changed', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'signed-link-ticket' }),
    });
    authMocks.auth.mockResolvedValue({
      user: { id: 'different-user', sessionId: 'different-session', role: 'user' },
    });
    authMocks.verifyLinkTicket.mockResolvedValue({
      userId: 'session-user-1',
      sessionId,
      authProvider: 'github',
      github2faCheckedAt: NOW,
    });

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).resolves.toBe(false);
    expect(authMocks.resolveOAuthUser).not.toHaveBeenCalled();
  });

  it('rejects an invalid, expired, replayed, provider-mismatched, or session-mismatched ticket', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'invalid-link-ticket' }),
    });
    authMocks.verifyLinkTicket.mockResolvedValue(null);

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).resolves.toBe(false);
    expect(authMocks.resolveOAuthUser).not.toHaveBeenCalled();
  });

  it('does not fall back to standalone login when the replay store fails', async () => {
    authMocks.cookies.mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'signed-link-ticket' }),
    });
    authMocks.auth.mockResolvedValue({
      user: { id: 'session-user-1', sessionId, role: 'user', authProvider: 'x' },
    });
    const failure = new Error('redis unavailable');
    authMocks.verifyLinkTicket.mockRejectedValue(failure);

    await expect(
      signIn({
        user: providerUser(),
        account: account('github'),
        profile: { login: 'octocat' },
      }),
    ).rejects.toBe(failure);
    expect(authMocks.resolveOAuthUser).not.toHaveBeenCalled();
  });
});

describe('Auth.js JWT projection', () => {
  it('stores only internal identity claims and strips provider profile fields and tokens', async () => {
    const token: JWT = {
      sub: 'provider-profile-id',
      name: 'Example User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
      access_token: 'do-not-persist',
      refresh_token: 'do-not-persist',
    };
    const user = { ...providerUser(), id: 'internal-user-1', role: 'reviewer' as const };

    await expect(
      jwt({
        token,
        user,
        account: account('github'),
        profile: { two_factor_authentication: true },
        trigger: 'signIn',
      }),
    ).resolves.toEqual({
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'reviewer',
      authProvider: 'github',
      github2fa: true,
      github2faCheckedAt: NOW,
    });
  });

  it('does not mark an X login as GitHub two-factor authenticated', async () => {
    const user = { ...providerUser(), id: 'internal-user-1', role: 'user' as const };

    await expect(
      jwt({
        token: { sub: 'provider-profile-id' },
        user,
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
        trigger: 'signIn',
      }),
    ).resolves.toEqual({
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'user',
      authProvider: 'x',
      github2fa: false,
      github2faCheckedAt: null,
    });
  });

  it('keeps GitHub and its 2FA attestation when Auth.js supplies a fresh token for an X link', async () => {
    const token: JWT = {
      sub: 'provider-profile-id',
      name: 'Example User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
    };
    const user = {
      ...providerUser(),
      id: 'internal-user-1',
      role: 'reviewer' as const,
      identityLinked: true,
      linkSessionId: sessionId,
      linkAuthProvider: 'github' as const,
      linkGithub2fa: true,
      linkGithub2faCheckedAt: NOW,
    };

    await expect(
      jwt({
        token,
        user,
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
        trigger: 'signIn',
      }),
    ).resolves.toEqual({
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'reviewer',
      authProvider: 'github',
      github2fa: true,
      github2faCheckedAt: NOW,
    });
  });

  it('fails closed when a linked sign-in has no preserved authentication context', async () => {
    const user = {
      ...providerUser(),
      id: 'internal-user-1',
      role: 'reviewer' as const,
      identityLinked: true,
    };

    await expect(
      jwt({
        token: { sub: 'provider-profile-id' },
        user,
        account: account('twitter'),
        profile: { data: { username: 'x_user' } },
        trigger: 'signIn',
      }),
    ).resolves.toBeNull();
  });

  it('removes unexpected token claims on subsequent session reads', async () => {
    const token: JWT = {
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'user',
      authProvider: 'x',
      github2fa: false,
      github2faCheckedAt: null,
      access_token: 'do-not-persist',
      email: 'user@example.com',
    };

    await expect(jwt({ token } as JwtParams)).resolves.toEqual({
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'user',
      authProvider: 'x',
      github2fa: false,
      github2faCheckedAt: null,
    });
  });
});

describe('Auth.js session projection', () => {
  it('returns a fresh minimal session DTO', async () => {
    const inputSession = {
      expires: '2026-12-24T00:00:00.000Z',
      user: {
        name: 'Example User',
        email: 'user@example.com',
        image: 'https://example.com/avatar.png',
      },
    };
    const token: JWT = {
      sub: 'internal-user-1',
      id: 'internal-user-1',
      sessionId,
      role: 'admin',
      authProvider: 'github',
      github2fa: true,
      github2faCheckedAt: NOW,
      access_token: 'do-not-persist',
      rawProfile: { private: true },
    };

    await expect(
      session({ session: inputSession, token, newSession: {} } as SessionParams),
    ).resolves.toEqual({
      expires: '2026-12-24T00:00:00.000Z',
      user: {
        id: 'internal-user-1',
        sessionId,
        role: 'admin',
        authProvider: 'github',
        github2fa: true,
        github2faCheckedAt: NOW,
      },
    });
  });

  it('does not expose a user when the token has no stable session identifier', async () => {
    await expect(
      session({
        session: { expires: '2026-12-24T00:00:00.000Z' },
        token: { id: 'internal-user-1', role: 'user', authProvider: 'x' },
        newSession: {},
      } as SessionParams),
    ).resolves.toEqual({ expires: '2026-12-24T00:00:00.000Z' });
  });

  it('does not fabricate a user when the token has no internal ID', async () => {
    await expect(
      session({
        session: { expires: '2026-12-24T00:00:00.000Z' },
        token: {},
        newSession: {},
      } as SessionParams),
    ).resolves.toEqual({ expires: '2026-12-24T00:00:00.000Z' });
  });
});
