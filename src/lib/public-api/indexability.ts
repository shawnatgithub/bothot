import { utcDateKey } from './localization';

export const SITEMAP_ARCHIVE_WINDOW_DAYS = 30;

export function sitemapArchiveCutoff(now: Date): Date {
  const utcMidnight = new Date(`${utcDateKey(now)}T00:00:00.000Z`);
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() - SITEMAP_ARCHIVE_WINDOW_DAYS);
  return utcMidnight;
}

export function isSitemapDetailIndexable(
  status: 'active' | 'archived',
  archivedAt: string | Date | null,
  now: Date,
): boolean {
  if (status === 'active') return true;
  if (archivedAt === null) return false;
  const timestamp = archivedAt instanceof Date ? archivedAt : new Date(archivedAt);
  return Number.isFinite(timestamp.getTime()) && timestamp >= sitemapArchiveCutoff(now);
}
