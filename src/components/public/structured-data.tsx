import type { BotDetailDTO, Locale } from '@/types/api-contract';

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

export function BotDetailJsonLd({ detail, locale, siteUrl }: {
  detail: BotDetailDTO;
  locale: Locale;
  siteUrl: URL | string;
}) {
  const data = buildDetailJsonLd(detail, locale, siteUrl);
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
