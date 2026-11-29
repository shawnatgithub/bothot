import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PublicFiltersDTO } from '@/types/api-contract';

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  const [{ default: en }, { default: zh }] = await Promise.all([
    import('../../../messages/en.json'),
    import('../../../messages/zh.json'),
  ]);

  return {
    getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) => (
      createTranslator({ locale, messages: locale === 'zh' ? zh : en, namespace })
    ),
  };
});

import { BoardHero, type BoardHeroProps } from '@/components/public/leaderboard/board-hero';

type HeroData = NonNullable<BoardHeroProps['data']>;

const completeZeroData: HeroData = {
  snapshotDate: '2026-11-25',
  revision: 2,
  trendingMode: 'simple',
  total: 0,
  collapsedRedTotal: 0,
  levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
};

const completeDistributionData: HeroData = {
  snapshotDate: '2026-11-25',
  revision: 2,
  trendingMode: 'simple',
  total: 9,
  collapsedRedTotal: 1,
  levelTotals: { green: 4, yellow: 3, gray: 2, red: 1 },
};

async function renderHero(
  data: HeroData | null,
  filters: PublicFiltersDTO,
  locale: 'en' | 'zh' = 'en',
): Promise<string> {
  return renderToStaticMarkup(await BoardHero({
    locale,
    board: 'all_time',
    category: null,
    data,
    filters,
  }));
}

describe('BoardHero counts', () => {
  it.each([
    {
      locale: 'en' as const,
      labels: [
        '🟢 BotHot Audit · Low Risk',
        '🟡 BotHot Audit · Medium Risk',
        '⚪ BotHot Audit · Insufficient Info',
        '🔴 BotHot Audit · High Risk',
      ],
    },
    {
      locale: 'zh' as const,
      labels: [
        '🟢 BotHot 审计 · 低风险',
        '🟡 BotHot 审计 · 中风险',
        '⚪ BotHot 审计 · 信息不足',
        '🔴 BotHot 审计 · 高风险',
      ],
    },
  ])('renders complete badge labels and real distribution values in $locale', async ({ locale, labels }) => {
    const markup = await renderHero(completeDistributionData, {
      connectors: [],
      categories: [{ key: 'office', name: 'Office', count: 10 }],
    }, locale);

    for (const label of labels) expect(markup).toContain(label);
    for (const percent of ['40%', '30%', '20%', '10%']) expect(markup).toContain(percent);
    expect(markup).toContain('role="img"');
    expect(markup).not.toContain('NaN');
  });

  it('keeps missing legacy total fields unavailable instead of rendering NaN', async () => {
    const legacyData = {
      snapshotDate: '2026-11-25',
      revision: 2,
      trendingMode: 'simple',
      levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
    } as unknown as HeroData;

    const markup = await renderHero(legacyData, {
      connectors: [],
      categories: [{ key: 'office', name: 'Office', count: 0 }],
    });

    expect(markup).not.toContain('NaN');
    expect(markup).not.toContain('undefined');
    expect(markup).not.toContain('Grok Bots listed on this snapshot');
    expect(markup).toContain('Bot count unavailable');
  });

  it.each([
    { locale: 'en' as const, unavailable: 'Bot count unavailable' },
    { locale: 'zh' as const, unavailable: 'Bot 数量暂不可用' },
  ])('does not synthesize missing risk or category counts as zero in $locale', async ({
    locale,
    unavailable,
  }) => {
    const dataWithoutLevelTotals = {
      snapshotDate: '2026-11-25',
      revision: 2,
      trendingMode: 'simple',
      total: 0,
      collapsedRedTotal: 0,
    } as unknown as HeroData;
    const legacyFilters = {
      connectors: [],
      categories: [{ key: 'office', name: 'Office' }],
    } as unknown as PublicFiltersDTO;

    const markup = await renderHero(dataWithoutLevelTotals, legacyFilters, locale);

    expect(markup).not.toContain('role="img"');
    expect(markup).not.toContain('NaN');
    expect(markup).toContain(unavailable);
    expect(markup).toContain(locale === 'zh' ? '本快照共收录 0 个 Grok Bot' : '0 Grok Bots listed on this snapshot');
  });

  it('renders genuine zero counts and a zero distribution from a complete DTO', async () => {
    const markup = await renderHero(completeZeroData, {
      connectors: [],
      categories: [{ key: 'office', name: 'Office', count: 0 }],
    });

    expect(markup).toContain('0 Grok Bots listed on this snapshot');
    expect(markup).toContain('role="img"');
    expect(markup).toContain('>0<');
    expect(markup).not.toContain('Bot count unavailable');
    expect(markup).not.toContain('NaN');
  });
});
