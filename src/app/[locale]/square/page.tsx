import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import type { LeaderboardResponseDTO, Locale, PublicFiltersDTO } from '@/types/api-contract';
import { getLeaderboard } from '@/lib/public-api/leaderboard';
import { getPublicFilters } from '@/lib/public-api/filters';
import { PublicApiError } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import type { PublicClientErrorCode } from '@/lib/public-api/client';
import { getSiteUrl } from '@/components/public/seo-url';
import { SquareView } from '@/components/public/square/square-view';
import { buildSquareMetadata } from '@/components/public/square/square-metadata';
import {
  parseSquareQuery,
  serializeSquareQuery,
  shouldNoindexSquare,
  toSquareLeaderboardQuery,
  toSquareSearchParams,
} from '@/components/public/square/square-query';

export const revalidate = 300;

export interface SquarePageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params, searchParams }: SquarePageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'square' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });

  return {
    metadataBase: getSiteUrl(),
    ...buildSquareMetadata({
      locale: resolvedLocale,
      searchParams: toSquareSearchParams(await searchParams),
      title: t('metaTitle'),
      description: t('metaDescription'),
      imageAlt: og('defaultAlt'),
    }),
  };
}

export default async function SquarePage({ params, searchParams }: SquarePageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);

  const rawSearchParams = toSquareSearchParams(await searchParams);
  const parsed = parseSquareQuery(rawSearchParams);
  let initialFilters: PublicFiltersDTO = { connectors: [], categories: [] };
  let filtersUnavailable = false;
  try {
    initialFilters = await getPublicFilters(resolvedLocale);
  } catch {
    capturePublicApiError('square-filters');
    filtersUnavailable = true;
  }

  let initialData: LeaderboardResponseDTO | null = null;
  let initialError: PublicClientErrorCode | null = null;
  if (parsed.valid) {
    try {
      initialData = await getLeaderboard({
        query: toSquareLeaderboardQuery(parsed.query, resolvedLocale),
        userId: null,
      });
    } catch (error) {
      if (error instanceof PublicApiError) {
        initialError = error.code;
      } else {
        capturePublicApiError('square-page');
        initialError = 'internal_error';
      }
    }
  }

  return (
    <SquareView
      key={serializeSquareQuery(parsed.query)}
      locale={resolvedLocale}
      initialQuery={parsed.query}
      initialData={initialData}
      initialError={initialError}
      initialFilters={initialFilters}
      filtersUnavailable={filtersUnavailable}
      initialNoindex={shouldNoindexSquare(rawSearchParams)}
    />
  );
}
