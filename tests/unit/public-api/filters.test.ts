import { beforeEach, describe, expect, it, vi } from 'vitest';

const cache = vi.hoisted(() => ({
  keys: [] as unknown[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cache.options = options;
    return (...args: unknown[]) => {
      cache.keys.push([...keyParts, ...args]);
      return operation(...args);
    };
  },
}));

const database = vi.hoisted(() => ({
  connector: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
  botConnector: { groupBy: vi.fn() },
  botCategory: { groupBy: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { getPublicFilters } from '@/lib/public-api/filters';

beforeEach(() => {
  vi.resetAllMocks();
  cache.keys.length = 0;
  database.connector.findMany.mockResolvedValue([
    { id: 'conn-gmail', key: 'gmail', name: 'Gmail', icon: 'gmail' },
    { id: 'conn-slack', key: 'slack', name: 'Slack', icon: 'slack' },
  ]);
  database.category.findMany.mockResolvedValue([
    { id: 'cat-creator', key: 'creator', nameEn: 'Content Creation', nameZh: '' },
    { id: 'cat-dev', key: 'dev', nameEn: 'Development', nameZh: '研发' },
    { id: 'cat-office', key: 'office', nameEn: 'Office Assistant', nameZh: '办公幕僚' },
  ]);
  database.botConnector.groupBy.mockResolvedValue([
    { connectorId: 'conn-gmail', _count: { _all: 2 } },
  ]);
  database.botCategory.groupBy.mockResolvedValue([
    { categoryId: 'cat-dev', _count: { _all: 3 } },
    { categoryId: 'cat-office', _count: { _all: 5 } },
  ]);
});

describe('getPublicFilters', () => {
  it('sorts keys, localizes categories, falls back to English, and excludes private fields', async () => {
    const result = await getPublicFilters('zh');

    expect(result).toEqual({
      connectors: [
        { key: 'gmail', name: 'Gmail', icon: 'gmail', count: 2 },
        { key: 'slack', name: 'Slack', icon: 'slack', count: 0 },
      ],
      categories: [
        { key: 'creator', name: 'Content Creation', count: 0 },
        { key: 'dev', name: '研发', count: 3 },
        { key: 'office', name: '办公幕僚', count: 5 },
      ],
    });
    expect(database.botConnector.groupBy).toHaveBeenCalledWith({
      by: ['connectorId'],
      where: { bot: { status: 'active' } },
      _count: { _all: true },
    });
    expect(database.botCategory.groupBy).toHaveBeenCalledWith({
      by: ['categoryId'],
      where: { bot: { status: 'active' } },
      _count: { _all: true },
    });
    expect(database.connector.findMany).toHaveBeenCalledWith({
      select: { id: true, key: true, name: true, icon: true },
      orderBy: { key: 'asc' },
    });
    expect(database.category.findMany).toHaveBeenCalledWith({
      select: { id: true, key: true, nameEn: true, nameZh: true },
      orderBy: { key: 'asc' },
    });
    expect(JSON.stringify(result)).not.toContain('riskRule');
  });

  it('keeps locale in the cache key and uses the shared rankings cache policy', async () => {
    await getPublicFilters('en');
    await getPublicFilters('zh');

    expect(cache.keys).toEqual([
      ['public-filters', 'en'],
      ['public-filters', 'zh'],
    ]);
    expect(cache.options).toEqual({ revalidate: 300, tags: ['rankings'] });
  });
});
