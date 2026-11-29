import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db';
import type { Locale, PublicFiltersDTO } from '@/types/api-contract';
import { publicCacheOptions } from './cache';

/**
 * T-13：counts 统计 active（含高风险）Bot，与榜单 where 的 bot.status='active' 一致；
 * 供分类 chips 计数与连接器“0 结果置灰”使用。
 */
async function readPublicFilters(locale: Locale): Promise<PublicFiltersDTO> {
  const [connectors, categories, connectorCounts, categoryCounts] = await Promise.all([
    prisma.connector.findMany({
      select: { id: true, key: true, name: true, icon: true },
      orderBy: { key: 'asc' },
    }),
    prisma.category.findMany({
      select: { id: true, key: true, nameEn: true, nameZh: true },
      orderBy: { key: 'asc' },
    }),
    prisma.botConnector.groupBy({
      by: ['connectorId'],
      where: { bot: { status: 'active' } },
      _count: { _all: true },
    }),
    prisma.botCategory.groupBy({
      by: ['categoryId'],
      where: { bot: { status: 'active' } },
      _count: { _all: true },
    }),
  ]);

  const connectorCountById = new Map(
    connectorCounts.map((group) => [group.connectorId, group._count._all]),
  );
  const categoryCountById = new Map(
    categoryCounts.map((group) => [group.categoryId, group._count._all]),
  );

  return {
    connectors: connectors.map((connector) => ({
      key: connector.key,
      name: connector.name,
      icon: connector.icon,
      count: connectorCountById.get(connector.id) ?? 0,
    })),
    categories: categories.map((category) => ({
      key: category.key,
      name: locale === 'zh' && category.nameZh.trim().length > 0
        ? category.nameZh
        : category.nameEn,
      count: categoryCountById.get(category.id) ?? 0,
    })),
  };
}

const getCachedPublicFilters = unstable_cache(
  readPublicFilters,
  ['public-filters'],
  publicCacheOptions(),
);

export function getPublicFilters(locale: Locale): Promise<PublicFiltersDTO> {
  return getCachedPublicFilters(locale);
}
