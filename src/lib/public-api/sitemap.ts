import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db';
import { publicCacheOptions } from './cache';
import { sitemapArchiveCutoff } from './indexability';
import { utcDateKey } from './localization';

async function readPublicSitemapSlugs(snapshotDateKey: string): Promise<string[]> {
  const snapshotDate = new Date(`${snapshotDateKey}T00:00:00.000Z`);
  const rows = await prisma.bot.findMany({
    where: {
      status: { in: ['active', 'archived'] },
      reports: { some: { status: 'published', isCurrent: true } },
      OR: [
        { status: 'active' },
        { status: 'archived', archivedAt: { gte: sitemapArchiveCutoff(snapshotDate) } },
      ],
    },
    select: { slug: true },
    orderBy: { slug: 'asc' },
  });
  return [...new Set(rows.map((row) => row.slug))].sort();
}

export function getPublicSitemapSlugs(input: { now?: Date } = {}): Promise<string[]> {
  const dateKey = utcDateKey(input.now ?? new Date());
  return unstable_cache(
    readPublicSitemapSlugs,
    ['public-sitemap-slugs'],
    publicCacheOptions(),
  )(dateKey);
}
