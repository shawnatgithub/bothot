import type { Account, Profile } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DeletedUserError,
  IdentityAlreadyLinkedError,
  InvalidOAuthIdentityError,
  ProviderAlreadyLinkedError,
  getUserAccountWeight,
  resolveOAuthUser,
} from '../../src/lib/auth/identity';

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  userIdentity: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    aggregate: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: prismaMock }));

const DAY_MS = 86_400_000;
const createdAt = new Date('2026-01-01T00:00:00.000Z');
const linkedAt = new Date('2026-02-01T00:00:00.000Z');

function activeUser(id: string, role: 'user' | 'ops' | 'reviewer' | 'admin' = 'user') {
  return { id, role, locale: 'en', createdAt, deletedAt: null };
}

function identity(userId: string, provider: 'github' | 'x' = 'github') {
  return {
    id: `${provider}-identity`,
    userId,
    provider,
    providerUserId: `${provider}-user-1`,
    handle: `${provider}-user`,
    accountCreatedAt: createdAt,
    accountWeight: 0.6,
    linkedAt,
  };
}

function account(provider: 'github' | 'twitter', providerAccountId: string): Account {
  return { provider, providerAccountId, type: 'oauth' };
}

function githubProfile(email = 'same@example.com'): Profile {
  return {
    login: 'octocat',
    email,
    created_at: new Date(Date.now() - 400 * DAY_MS).toISOString(),
    public_repos: 1,
    public_gists: 0,
    two_factor_authentication: true,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(
    async (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock),
  );
  prismaMock.$queryRaw.mockResolvedValue(undefined);
});

describe('resolveOAuthUser', () => {
  it('resolves an existing identity and refreshes its provider metadata', async () => {
    prismaMock.userIdentity.findUnique.mockResolvedValue(identity('user-1'));
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-1'));
    prismaMock.userIdentity.update.mockResolvedValue(identity('user-1'));

    await expect(
      resolveOAuthUser({ account: account('github', 'github-user-1'), profile: githubProfile() }),
    ).resolves.toEqual({ id: 'user-1', role: 'user' });

    expect(prismaMock.userIdentity.findUnique).toHaveBeenCalledWith({
      where: {
        provider_providerUserId: { provider: 'github', providerUserId: 'github-user-1' },
      },
    });
    expect(prismaMock.userIdentity.update).toHaveBeenCalledWith({
      where: { id: 'github-identity' },
      data: expect.objectContaining({ handle: 'octocat', accountWeight: 1.0 }),
    });
  });

  it('creates a default user and nested identity for a new provider account', async () => {
    prismaMock.userIdentity.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue(activeUser('new-user'));

    await expect(
      resolveOAuthUser({ account: account('github', 'github-user-2'), profile: githubProfile() }),
    ).resolves.toEqual({ id: 'new-user', role: 'user' });

    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: {
        identities: {
          create: expect.objectContaining({
            provider: 'github',
            providerUserId: 'github-user-2',
            handle: 'octocat',
            accountWeight: 1.0,
          }),
        },
      },
      include: { identities: true },
    });
  });

  it('links a second provider only to the authenticated target user', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    prismaMock.userIdentity.findUnique.mockResolvedValue(null);
    prismaMock.userIdentity.create.mockResolvedValue(identity('user-2', 'x'));

    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user', created_at: createdAt.toISOString() } },
        linkUserId: 'user-2',
      }),
    ).resolves.toEqual({ id: 'user-2', role: 'user' });

    expect(prismaMock.userIdentity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-2',
        provider: 'x',
        providerUserId: 'x-user-1',
        handle: 'x_user',
      }),
    });
  });

  it('rejects linking a second identity from the same provider to one user', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    prismaMock.userIdentity.findUnique.mockResolvedValue(null);
    prismaMock.userIdentity.findFirst.mockResolvedValue({
      id: 'existing-github-identity',
      userId: 'user-2',
      provider: 'github',
      providerUserId: 'different-github-user',
    });

    await expect(
      resolveOAuthUser({
        account: account('github', 'github-user-2'),
        profile: githubProfile(),
        linkUserId: 'user-2',
      }),
    ).rejects.toBeInstanceOf(ProviderAlreadyLinkedError);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prismaMock.userIdentity.create).not.toHaveBeenCalled();
  });

  it('refreshes an existing identity when it is already the target user provider identity', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    prismaMock.userIdentity.findUnique.mockResolvedValue(identity('user-2'));
    prismaMock.userIdentity.findFirst.mockResolvedValue(identity('user-2'));
    prismaMock.userIdentity.update.mockResolvedValue(identity('user-2'));

    await expect(
      resolveOAuthUser({
        account: account('github', 'github-user-1'),
        profile: githubProfile(),
        linkUserId: 'user-2',
      }),
    ).resolves.toEqual({ id: 'user-2', role: 'user' });
    expect(prismaMock.userIdentity.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.userIdentity.create).not.toHaveBeenCalled();
  });

  it('rejects an identity already linked to another user', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    prismaMock.userIdentity.findUnique.mockResolvedValue(identity('user-1', 'x'));

    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user' } },
        linkUserId: 'user-2',
      }),
    ).rejects.toBeInstanceOf(IdentityAlreadyLinkedError);
    expect(prismaMock.userIdentity.create).not.toHaveBeenCalled();
  });

  it('rejects a missing or deleted linking target', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ...activeUser('user-2'),
      deletedAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user' } },
        linkUserId: 'user-2',
      }),
    ).rejects.toBeInstanceOf(DeletedUserError);
    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user' } },
        linkUserId: 'user-2',
      }),
    ).rejects.toBeInstanceOf(DeletedUserError);
  });

  it('rejects sign-in when the identity owner has been deleted', async () => {
    prismaMock.userIdentity.findUnique.mockResolvedValue(identity('user-1'));
    prismaMock.user.findUnique.mockResolvedValue({
      ...activeUser('user-1'),
      deletedAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    await expect(
      resolveOAuthUser({ account: account('github', 'github-user-1'), profile: githubProfile() }),
    ).rejects.toBeInstanceOf(DeletedUserError);
  });

  it('never merges different provider accounts because their emails match', async () => {
    prismaMock.userIdentity.findUnique.mockResolvedValue(null);
    prismaMock.user.create
      .mockResolvedValueOnce(activeUser('github-user'))
      .mockResolvedValueOnce(activeUser('x-user'));

    const githubUser = await resolveOAuthUser({
      account: account('github', 'github-user-3'),
      profile: githubProfile('same@example.com'),
    });
    const xUser = await resolveOAuthUser({
      account: account('twitter', 'x-user-3'),
      profile: {
        data: { id: 'x-user-3', username: 'same_email_user' },
        email: 'same@example.com',
      },
    });

    expect(githubUser.id).toBe('github-user');
    expect(xUser.id).toBe('x-user');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.create).toHaveBeenCalledTimes(2);
    for (const [input] of prismaMock.user.create.mock.calls) {
      expect(input.data).not.toHaveProperty('email');
    }
  });

  it('rechecks identity ownership after locking the target user row', async () => {
    prismaMock.userIdentity.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(identity('user-1', 'x'));
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    prismaMock.userIdentity.findFirst.mockResolvedValue(null);

    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user' } },
        linkUserId: 'user-2',
      }),
    ).rejects.toBeInstanceOf(IdentityAlreadyLinkedError);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prismaMock.userIdentity.findUnique).toHaveBeenCalledTimes(2);
    expect(prismaMock.userIdentity.create).not.toHaveBeenCalled();
  });

  it('fails closed when a concurrent identity create conflicts', async () => {
    prismaMock.userIdentity.findUnique.mockResolvedValue(null);
    prismaMock.user.findUnique.mockResolvedValue(activeUser('user-2'));
    const conflict = new Error('unique constraint');
    prismaMock.userIdentity.create.mockRejectedValue(conflict);

    await expect(
      resolveOAuthUser({
        account: account('twitter', 'x-user-1'),
        profile: { data: { id: 'x-user-1', username: 'x_user' } },
        linkUserId: 'user-2',
      }),
    ).rejects.toBe(conflict);
  });

  it('rejects profiles that cannot be mapped to a stable identity', async () => {
    await expect(
      resolveOAuthUser({ account: account('github', 'github-user-1'), profile: {} }),
    ).rejects.toBeInstanceOf(InvalidOAuthIdentityError);
  });

  it('rejects an X profile missing its stable provider ID before creating a user', async () => {
    await expect(
      resolveOAuthUser({
        account: account('twitter', 'synthesized-random-id'),
        profile: { data: { username: 'x_user' } },
      }),
    ).rejects.toBeInstanceOf(InvalidOAuthIdentityError);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

describe('getUserAccountWeight', () => {
  it('returns the highest stored identity weight', async () => {
    prismaMock.userIdentity.aggregate.mockResolvedValue({ _max: { accountWeight: 0.6 } });

    await expect(getUserAccountWeight('user-1')).resolves.toBe(0.6);
    expect(prismaMock.userIdentity.aggregate).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      _max: { accountWeight: true },
    });
  });

  it('uses the conservative default when no identity weight exists', async () => {
    prismaMock.userIdentity.aggregate.mockResolvedValue({ _max: { accountWeight: null } });

    await expect(getUserAccountWeight('user-1')).resolves.toBe(0.2);
  });
});
