import type { Prisma } from '@/generated/prisma/client';
import { PublicApiError } from './errors';

type LockedUser = Prisma.UserGetPayload<{
  select: { id: true; role: true; deletedAt: true };
}>;

export async function lockUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<LockedUser> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, deletedAt: true },
  });
  if (!user) throw new PublicApiError('forbidden', 403);
  return user;
}

export async function lockActiveUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await lockUser(tx, userId);
  if (user.deletedAt) throw new PublicApiError('forbidden', 403);
}
