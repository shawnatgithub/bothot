import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { MyBotsView } from '@/components/public/my-bots/my-bots-view';
import { parseMyBotsQuery } from '@/components/public/my-bots/my-bots-query';
import { routing } from '@/i18n/routing';

export const metadata: Metadata = {
  alternates: {
    canonical: null,
    languages: { en: null, 'zh-Hans': null, 'x-default': null },
  },
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function MyBotsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const { query } = parseMyBotsQuery(await searchParams);

  return <MyBotsView key={`${locale}:${serializeQuery(query)}`} locale={locale} initialQuery={query} />;
}

function serializeQuery(query: { view: string; page: number }): string {
  return `${query.view}:${query.page}`;
}
