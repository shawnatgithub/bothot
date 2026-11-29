import type { Prisma } from '@/generated/prisma/client';

export async function acquireAdvisoryLock(
  client: Prisma.TransactionClient,
  namespace: string,
): Promise<void> {
  await client.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${namespace}, 0))`;
}
