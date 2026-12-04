import type { Session } from 'next-auth';
import type { UserRole } from '@/generated/prisma/enums';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_2FA_MAX_AGE_MS,
  AuthenticationRequiredError,
  hasPermission,
  PermissionDeniedError,
  type Permission,
  requirePermission,
  ROLE_PERMISSIONS,
} from '../../src/lib/rbac';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: mocks.findUnique } },
}));

const roles: UserRole[] = ['user', 'ops', 'reviewer', 'admin'];
const NOW = Date.parse('2026-11-24T00:00:00.000Z');

function session(
  role: UserRole = 'user',
  authProvider: 'github' | 'x' = 'github',
  github2fa = true,
  github2faCheckedAt: number | null = NOW,
): Session {
  return {
    expires: '2026-12-24T00:00:00.000Z',
    user: {
      id: 'user-1',
      sessionId: '9d800b43-214f-4b91-9f51-c727f4a49a71',
      role,
      authProvider,
      github2fa,
      github2faCheckedAt,
    },
  };
}

function databaseUser(role: UserRole = 'user', deletedAt: Date | null = null) {
  return { id: 'user-1', role, deletedAt };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.resetAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('role permission matrix', () => {
  const cases: Array<[Permission, UserRole[]]> = [
    ['vote', roles],
    ['bookmark', roles],
    ['submission.create', roles],
    ['appeal.create', roles],
    ['account.delete', roles],
    ['my-bots.read', roles],
    ['bot.install', roles],
    ['developer.follow', roles],
    ['import.batch', ['ops', 'admin']],
    ['submission.review', ['ops', 'admin']],
    ['citation.create', ['ops', 'admin']],
    ['bot.archive', ['ops', 'admin']],
    ['report.export', ['ops', 'admin']],
    ['badge.generate', ['ops', 'admin']],
    ['news.manage', ['ops', 'admin']],
    ['review.workspace', ['reviewer', 'admin']],
    ['rule.maintain', ['reviewer', 'admin']],
    ['raw.view', ['reviewer', 'admin']],
    ['appeal.review', ['reviewer', 'admin']],
    ['bot.takedown', ['admin']],
    ['bot.restore', ['admin']],
    ['config.update', ['admin']],
  ];

  it.each(cases)('%s is allowed only for %s', (permission, allowedRoles) => {
    for (const role of roles) {
      expect(hasPermission(role, permission)).toBe(allowedRoles.includes(role));
    }
  });

  it('rejects unknown roles and permissions', () => {
    expect(hasPermission('owner', 'config.update')).toBe(false);
    expect(hasPermission('admin', 'unknown.permission' as Permission)).toBe(false);
  });

  it('gives admin every declared permission without duplicate entries', () => {
    const allPermissions = new Set(cases.map(([permission]) => permission));
    expect(new Set(ROLE_PERMISSIONS.admin)).toEqual(allPermissions);
    expect(ROLE_PERMISSIONS.admin).toHaveLength(allPermissions.size);
  });
});

describe('requirePermission', () => {
  it('requires an authenticated session', async () => {
    mocks.auth.mockResolvedValueOnce(null);

    await expect(requirePermission('vote')).rejects.toBeInstanceOf(AuthenticationRequiredError);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it('reloads the user and treats the database role as authoritative', async () => {
    mocks.auth.mockResolvedValueOnce(session('user'));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('ops'));

    await expect(requirePermission('import.batch')).resolves.toEqual({
      userId: 'user-1',
      role: 'ops',
    });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, role: true, deletedAt: true },
    });
  });

  it('does not trust an elevated JWT role when the database role is user', async () => {
    mocks.auth.mockResolvedValue(session('admin'));
    mocks.findUnique.mockResolvedValue(databaseUser('user'));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(requirePermission('vote')).resolves.toEqual({ userId: 'user-1', role: 'user' });
  });

  it.each([null, databaseUser('reviewer', new Date('2026-11-01T00:00:00.000Z'))])(
    'denies missing or deleted users',
    async (user) => {
      mocks.auth.mockResolvedValueOnce(session('reviewer'));
      mocks.findUnique.mockResolvedValueOnce(user);

      await expect(requirePermission('raw.view')).rejects.toBeInstanceOf(PermissionDeniedError);
    },
  );

  it('denies unknown database roles', async () => {
    mocks.auth.mockResolvedValueOnce(session('admin'));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('owner' as UserRole));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it('denies privileged permissions for X-authenticated sessions', async () => {
    mocks.auth.mockResolvedValue(session('reviewer', 'x'));
    mocks.findUnique.mockResolvedValue(databaseUser('reviewer'));

    await expect(requirePermission('raw.view')).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(requirePermission('vote')).resolves.toEqual({ userId: 'user-1', role: 'reviewer' });
  });

  it('denies privileged permissions for unknown session providers', async () => {
    mocks.auth.mockResolvedValueOnce({
      ...session('ops'),
      user: { ...session('ops').user, authProvider: 'unknown' as 'github' },
    });
    mocks.findUnique.mockResolvedValueOnce(databaseUser('ops'));

    await expect(requirePermission('import.batch')).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it('requires GitHub two-factor authentication for admin backend permissions', async () => {
    mocks.auth.mockResolvedValue(session('admin', 'github', false));
    mocks.findUnique.mockResolvedValue(databaseUser('admin'));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(requirePermission('vote')).resolves.toEqual({ userId: 'user-1', role: 'admin' });
  });

  it('allows GitHub admin permissions when two-factor authentication is present', async () => {
    mocks.auth.mockResolvedValueOnce(session('admin', 'github', true));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('admin'));

    await expect(requirePermission('config.update')).resolves.toEqual({
      userId: 'user-1',
      role: 'admin',
    });
  });

  it('denies admin permissions when the GitHub 2FA attestation is stale', async () => {
    mocks.auth.mockResolvedValue(
      session('admin', 'github', true, NOW - ADMIN_2FA_MAX_AGE_MS - 1),
    );
    mocks.findUnique.mockResolvedValue(databaseUser('admin'));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    await expect(requirePermission('vote')).resolves.toEqual({ userId: 'user-1', role: 'admin' });
  });

  it('denies admin permissions when the GitHub 2FA attestation time is missing or invalid', async () => {
    mocks.auth.mockResolvedValueOnce(session('admin', 'github', true, null));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('admin'));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );

    mocks.auth.mockResolvedValueOnce(session('admin', 'github', true, NOW + 60_000));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('admin'));

    await expect(requirePermission('config.update')).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it('does not impose the admin two-factor requirement on ops or reviewer roles', async () => {
    mocks.auth.mockResolvedValueOnce(session('ops', 'github', false));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('ops'));
    await expect(requirePermission('import.batch')).resolves.toEqual({ userId: 'user-1', role: 'ops' });

    mocks.auth.mockResolvedValueOnce(session('reviewer', 'github', false));
    mocks.findUnique.mockResolvedValueOnce(databaseUser('reviewer'));
    await expect(requirePermission('raw.view')).resolves.toEqual({
      userId: 'user-1',
      role: 'reviewer',
    });
  });

  it.each(['my-bots.read', 'bot.install', 'developer.follow'] as const)(
    'treats %s as an ordinary permission without privileged 2FA',
    async (permission) => {
      mocks.auth.mockResolvedValue(session('admin', 'x', false, null));
      mocks.findUnique.mockResolvedValue(databaseUser('admin'));

      await expect(requirePermission(permission)).resolves.toEqual({
        userId: 'user-1',
        role: 'admin',
      });
    },
  );

  it('propagates database failures instead of authorizing the request', async () => {
    mocks.auth.mockResolvedValueOnce(session('admin'));
    const failure = new Error('database unavailable');
    mocks.findUnique.mockRejectedValueOnce(failure);

    await expect(requirePermission('config.update')).rejects.toBe(failure);
  });
});
