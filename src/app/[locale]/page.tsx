import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import type {
  BoardType,
  Locale,
  PublicFiltersDTO,
} from '@/types/api-contract';
import { LeaderboardQuerySchema } from '@/types/api-contract';
import { getSiteUrl, publicMetadata } from '@/components/public/seo-url';
import { HomeJsonLd } from '@/components/public/structured-data';
import { HomeDashboard } from '@/components/public/home/home-dashboard';
import { getPublicFilters } from '@/lib/public-api/filters';
import { capturePublicApiError } from '@/lib/public-api/http';
import {
  getLeaderboardPreview,
  type LeaderboardPreviewResult,
} from '@/lib/public-api/leaderboard-preview';
import { getOfficialNews } from '@/lib/news';
import type { OfficialNewsView } from '@/lib/news/contracts';

export const revalidate = 300;

const PREVIEW_PAGE_SIZE = 3;

export interface HomePageProps {
  params: Promise<{ locale: string }>;
}

async function loadPreview(
  locale: Locale,
  board: Extract<BoardType, 'all_time' | 'new'>,
): Promise<LeaderboardPreviewResult> {
  return getLeaderboardPreview(LeaderboardQuerySchema.parse({
    board,
    locale,
    page: 1,
    redPage: 1,
    pageSize: PREVIEW_PAGE_SIZE,
  }));
}

async function loadFilters(
  locale: Locale,
): Promise<{ data: PublicFiltersDTO; unavailable: boolean }> {
  try {
    return {
      data: await getPublicFilters(locale),
      unavailable: false,
    };
  } catch {
    capturePublicApiError('home-filters');
    return {
      data: { connectors: [], categories: [] },
      unavailable: true,
    };
  }
}

async function loadNews(): Promise<{ data: OfficialNewsView; unavailable: boolean }> {
  try {
    return {
      data: await getOfficialNews({ limit: 6 }),
      unavailable: false,
    };
  } catch {
    capturePublicApiError('home-news');
    return {
      data: { status: 'unavailable', items: [], refreshedAt: null, stale: false },
      unavailable: true,
    };
  }
}

export async function generateMetadata({ params }: HomePageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  setRequestLocale(locale);
  const resolvedLocale = locale as Locale;
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'home' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });

  return {
    metadataBase: getSiteUrl(),
    ...publicMetadata(
      resolvedLocale,
      '/',
      t('metaTitle'),
      t('metaDescription'),
      og('defaultAlt'),
    ),
  };
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);
  const [allTime, latest, filters, news] = await Promise.all([
    loadPreview(resolvedLocale, 'all_time'),
    loadPreview(resolvedLocale, 'new'),
    loadFilters(resolvedLocale),
    loadNews(),
  ]);

  return (
    <>
      <HomeJsonLd
        locale={resolvedLocale}
        siteUrl={getSiteUrl()}
        items={allTime.data?.items ?? []}
        total={allTime.data?.total ?? 0}
      />
      <HomeDashboard
        locale={resolvedLocale}
        allTime={allTime.data}
        latest={latest.data}
        filters={filters.data}
        news={news.data}
        allTimeUnavailable={allTime.unavailable}
        latestUnavailable={latest.unavailable}
        allTimeStale={allTime.stale}
        latestStale={latest.stale}
        filtersUnavailable={filters.unavailable}
      />
    </>
  );
}
