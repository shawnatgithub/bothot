import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@/generated/prisma/client';
import { lockActiveUser, lockUser } from '@/lib/public-api/user-lock';

function createTransaction() {
  return {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'user-1' }]),
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'user-1',
        role: 'user',
        deletedAt: null,
      }),
    },
  };
}

describe('user row locking', () => {
  it('locks the mapped user row and returns the current role and deletion state', async () => {
    const tx = createTransaction();

    await expect(lockUser(tx as unknown as Prisma.TransactionClient, 'user-1')).resolves.toEqual({
      id: 'user-1',
      role: 'user',
      deletedAt: null,
    });
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain(
      'SELECT id FROM users WHERE id = ',
    );
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('user-1');
    expect(tx.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, role: true, deletedAt: true },
    });
  });

  it.each([null, { id: 'user-1', role: 'user', deletedAt: new Date() }])(
    'rejects a missing or deleted user before an associated write',
    async (user) => {
      const tx = createTransaction();
      tx.user.findUnique.mockResolvedValue(user);

      await expect(
        lockActiveUser(tx as unknown as Prisma.TransactionClient, 'user-1'),
      ).rejects.toMatchObject({
        code: 'forbidden',
        status: 403,
      });
    },
  );

  it('allows any existing role through the shared lock for role-specific callers', async () => {
    const tx = createTransaction();
    tx.user.findUnique.mockResolvedValue({
      id: 'staff-1',
      role: 'admin',
      deletedAt: null,
    });

    await expect(
      lockActiveUser(tx as unknown as Prisma.TransactionClient, 'staff-1'),
    ).resolves.toBeUndefined();
  });
});
