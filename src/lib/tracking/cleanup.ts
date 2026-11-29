import { prisma } from '@/lib/db';
import { getRawStorage } from '@/lib/storage';
import type { EventCleanupSummary, RawCleanupSummary } from './types';

const RAW_LOCK = 0x434c4550n;
const EVENT_LOCK = 0x434c4556n;
const RAW_BATCH_SIZE = 100;
const EVENT_BATCH_SIZE = 1000;
const DAY_MS = 86_400_000;

export function subtractUtcCalendarMonths(value: Date, months: number): Date {
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(value.getUTCDate(), lastDay),
      value.getUTCHours(),
      value.getUTCMinutes(),
      value.getUTCSeconds(),
      value.getUTCMilliseconds(),
    ),
  );
}

export async function cleanupRawObjects(
  options: { now?: Date } = {},
): Promise<RawCleanupSummary> {
  const now = options.now ?? new Date();
  const hardCutoff = new Date(now.getTime() - 180 * DAY_MS);
  const storage = getRawStorage();

  return prisma.$transaction(async (client) => {
    await client.$queryRaw`SELECT pg_advisory_xact_lock(${RAW_LOCK})`;
    const candidates = await client.botVersion.findMany({
      where: {
        rawStorageKey: { not: null },
        rawDeletedAt: null,
        OR: [{ rawExpiresAt: { lte: now } }, { fetchedAt: { lte: hardCutoff } }],
      },
      orderBy: { fetchedAt: 'asc' },
      take: RAW_BATCH_SIZE,
      select: {
        id: true,
        rawStorageKey: true,
        fetchedAt: true,
        appeals: { where: { status: 'open' }, select: { id: true }, take: 1 },
      },
    });

    const summary: RawCleanupSummary = {
      scanned: candidates.length,
      deleted: 0,
      skipped: 0,
      failed: 0,
    };

    for (const candidate of candidates) {
      if (!candidate.rawStorageKey) continue;
      const hardExpired = candidate.fetchedAt <= hardCutoff;
      if (!hardExpired && candidate.appeals.length > 0) {
        summary.skipped += 1;
        continue;
      }

      try {
        await storage.delete(candidate.rawStorageKey);
        if (await storage.get(candidate.rawStorageKey) !== null) {
          summary.failed += 1;
          continue;
        }
      } catch {
        summary.failed += 1;
        continue;
      }

      const result = await client.botVersion.updateMany({
        where: {
          id: candidate.id,
          rawStorageKey: candidate.rawStorageKey,
          rawDeletedAt: null,
        },
        data: { rawDeletedAt: now, rawStorageKey: null },
      });
      if (result.count === 1) summary.deleted += 1;
    }

    return summary;
  });
}

export async function cleanupOutboundEvents(
  options: { now?: Date } = {},
): Promise<EventCleanupSummary> {
  const now = options.now ?? new Date();
  const cutoff = subtractUtcCalendarMonths(now, 6);

  return prisma.$transaction(async (client) => {
    await client.$queryRaw`SELECT pg_advisory_xact_lock(${EVENT_LOCK})`;
    const rows = await client.outboundClickEvent.findMany({
      where: { createdAt: { lte: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: EVENT_BATCH_SIZE,
      select: { id: true },
    });
    if (rows.length === 0) return { scanned: 0, deleted: 0 };

    const result = await client.outboundClickEvent.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return { scanned: rows.length, deleted: result.count };
  });
}
