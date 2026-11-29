import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheBoundary = vi.hoisted(() => ({
  entries: new Map<string, Promise<unknown>>(),
  keys: [] as unknown[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cacheBoundary.options = options;
    return (...args: unknown[]) => {
      cacheBoundary.keys.push([...keyParts, ...args]);
      const key = JSON.stringify([keyParts, args]);
      const cached = cacheBoundary.entries.get(key);
      if (cached) return cached;
      const pending = operation(...args);
      cacheBoundary.entries.set(key, pending);
      return pending;
    };
  },
}));

const database = vi.hoisted(() => ({ bot: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { isSitemapDetailIndexable } from '@/lib/public-api/indexability';
import { getPublicSitemapSlugs } from '@/lib/public-api/sitemap';

const now = new Date('2026-11-25T12:00:00.000Z');

beforeEach(() => {
  vi.resetAllMocks();
  cacheBoundary.entries.clear();
  cacheBoundary.keys.length = 0;
  cacheBoundary.options = undefined;
});

describe('detail sitemap indexability', () => {
  it('always includes active details', () => {
    expect(isSitemapDetailIndexable('active', null, now)).toBe(true);
  });

  it('includes archived details through the 30th UTC calendar day', () => {
    expect(isSitemapDetailIndexable('archived', '2026-10-26T23:59:59.000Z', now)).toBe(true);
    expect(isSitemapDetailIndexable('archived', new Date('2026-10-26T00:00:00.000Z'), now)).toBe(true);
  });

  it('excludes archived details older than 30 UTC days and missing or invalid archive dates', () => {
    expect(isSitemapDetailIndexable('archived', '2026-10-25T23:59:59.000Z', now)).toBe(false);
    expect(isSitemapDetailIndexable('archived', null, now)).toBe(false);
    expect(isSitemapDetailIndexable('archived', 'not-a-date', now)).toBe(false);
  });
});

describe('public sitemap slug service', () => {
  it('queries only indexable slugs with a current published report and returns stable unique order', async () => {
    database.bot.findMany.mockResolvedValue([{ slug: 'zeta' }, { slug: 'alpha' }, { slug: 'alpha' }]);

    await expect(getPublicSitemapSlugs({ now })).resolves.toEqual(['alpha', 'zeta']);
    expect(database.bot.findMany).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
        OR: [
          { status: 'active' },
          { status: 'archived', archivedAt: { gte: new Date('2026-10-26T00:00:00.000Z') } },
        ],
      },
      select: { slug: true },
      orderBy: { slug: 'asc' },
    });
    expect(cacheBoundary.options).toEqual({
      revalidate: 300,
      tags: ['rankings'],
    });
    expect(cacheBoundary.keys).toContainEqual(['public-sitemap-slugs', '2026-11-25']);
  });

  it('uses the UTC date as the cache boundary', async () => {
    database.bot.findMany.mockResolvedValue([]);
    await getPublicSitemapSlugs({ now: new Date('2026-11-25T23:30:00-02:00') });
    expect(cacheBoundary.keys).toContainEqual(['public-sitemap-slugs', '2026-11-26']);
  });
});
