import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import type { Locale } from '@/types/api-contract';
import { getOfficialNews } from '@/lib/news';
import type { OfficialNewsView } from '@/lib/news/contracts';
import { capturePublicApiError } from '@/lib/public-api/http';
import { getSiteUrl, publicMetadata } from '@/components/public/seo-url';
import { NewsList } from '@/components/public/news/news-list';

export const revalidate = 300;

const NEWSROOM_LIMIT = 24;

export interface NewsPageProps {
  params: Promise<{ locale: string }>;
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: NewsPageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'news' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });

  return {
    metadataBase: getSiteUrl(),
    ...publicMetadata(resolvedLocale, '/news', t('metaTitle'), t('metaDescription'), og('defaultAlt')),
  };
}

async function loadNews(): Promise<OfficialNewsView> {
  try {
    return await getOfficialNews({ limit: NEWSROOM_LIMIT });
  } catch {
    capturePublicApiError('newsroom');
    return { status: 'unavailable', items: [], refreshedAt: null, stale: false };
  }
}

export default async function NewsPage({ params }: NewsPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'news' });
  const view = await loadNews();

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-app-accent">
        {t('eyebrow')}
      </p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-app-ink sm:text-4xl">
        {t('title')}
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-7 text-ink-secondary">{t('lede')}</p>
      <NewsList locale={resolvedLocale} view={view} />
    </div>
  );
}
