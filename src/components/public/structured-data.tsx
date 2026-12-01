import type { BotDetailDTO, LeaderboardItemDTO, Locale } from '@/types/api-contract';

export function buildDetailJsonLd(
  detail: BotDetailDTO,
  locale: Locale,
  siteUrl: URL | string,
): Record<string, unknown>[] {
  const base = new URL(siteUrl);
  const home = new URL(locale === 'zh' ? '/zh/' : '/en/', base).toString();
  const page = new URL(`/${locale}/bots/${encodeURIComponent(detail.slug)}`, base).toString();
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: detail.name,
      url: detail.officialUrl,
      description: detail.summary,
      applicationCategory: detail.categories.length > 0
        ? detail.categories.map((category) => category.name).join(', ')
        : 'OtherApplication',
      operatingSystem: 'Web',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BotHot', item: home },
        { '@type': 'ListItem', position: 2, name: detail.name, item: page },
      ],
    },
  ];
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * 首页三块结构化数据：只做事实描述，不含任何评级担保；🔴 折叠 Bot 不进入 ItemList，
 * 因为公开名次与站点排序规则不一致。
 */
export function buildHomeJsonLd(input: {
  locale: Locale;
  siteUrl: URL | string;
  items: LeaderboardItemDTO[];
  total: number;
}): Record<string, unknown>[] {
  const base = new URL(input.siteUrl);
  const home = new URL(`/${input.locale}/`, base).toString();
  const ranked = input.items.filter((item) => item.safetyLevel !== 'red' && item.rank !== null);

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'BotHot',
      url: home,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'BotHot',
      url: home,
      inLanguage: ['en', 'zh'],
      potentialAction: {
        '@type': 'SearchAction',
        target: new URL(`/${input.locale}/leaderboard?q={search_term_string}`, base).toString(),
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: input.total,
      itemListElement: ranked.map((item) => ({
        '@type': 'ListItem',
        position: item.rank,
        name: item.name,
        url: new URL(
          `/${input.locale}/bots/${encodeURIComponent(item.slug)}`,
          base,
        ).toString(),
      })),
    },
  ];
}

export function HomeJsonLd({ locale, siteUrl, items, total }: {
  locale: Locale;
  siteUrl: URL | string;
  items: LeaderboardItemDTO[];
  total: number;
}) {
  const data = buildHomeJsonLd({ locale, siteUrl, items, total });
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}

export function BotDetailJsonLd({ detail, locale, siteUrl }: {
  detail: BotDetailDTO;
  locale: Locale;
  siteUrl: URL | string;
}) {
  const data = buildDetailJsonLd(detail, locale, siteUrl);
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
