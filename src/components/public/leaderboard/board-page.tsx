import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { LeaderboardResponseDTO, Locale, PublicFiltersDTO } from '@/types/api-contract';
import { LeaderboardQuerySchema } from '@/types/api-contract';
import { PublicApiError } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { getLeaderboard } from '@/lib/public-api/leaderboard';
import { getPublicFilters } from '@/lib/public-api/filters';
import { routing } from '@/i18n/routing';
import type { BoardErrorCode } from './board-state';
import { BoardView } from './board-view';
import { BoardHero } from './board-hero';
import { buildBoardMetadata } from './board-metadata';
import {
  parseBoardQuery,
  serializeBoardQuery,
  shouldNoindexBoard,
  toSearchParams,
  type BoardRoute,
} from './board-query';

export interface BoardPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateBoardMetadata({
  board,
  params,
  searchParams,
}: BoardPageProps & { board: BoardRoute }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const resolvedLocale = locale as Locale;
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'boards' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });
  const titleKey = board === 'all_time'
    ? 'allTimeTitle'
    : board === 'new'
      ? 'newTitle'
      : 'trendingTitle';
  const descriptionKey = board === 'all_time'
    ? 'allTimeDescription'
    : board === 'new'
      ? 'newDescription'
      : 'trendingDescription';

  return buildBoardMetadata({
    locale: resolvedLocale,
    board,
    searchParams: toSearchParams(await searchParams),
    title: `${t(titleKey)} | BotHot`,
    description: t(descriptionKey),
    imageAlt: og('defaultAlt'),
  });
}

export async function LeaderboardPage({
  board,
  params,
  searchParams,
}: BoardPageProps & { board: BoardRoute }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);

  const rawSearchParams = toSearchParams(await searchParams);
  const parsed = parseBoardQuery(rawSearchParams, resolvedLocale, board);
  const cleanInitialRequest = parsed.valid && !shouldNoindexBoard(rawSearchParams, board);
  let initialFilters: PublicFiltersDTO = { connectors: [], categories: [] };
  let filtersUnavailable = false;
  try {
    initialFilters = await getPublicFilters(resolvedLocale);
  } catch {
    capturePublicApiError('leaderboard-filters');
    filtersUnavailable = true;
  }
  let initialData: LeaderboardResponseDTO | null = null;
  let initialError: BoardErrorCode | null = null;

  if (cleanInitialRequest) {
    try {
      initialData = await getLeaderboard({
        query: LeaderboardQuerySchema.parse({
          board,
          locale: resolvedLocale,
          page: 1,
          redPage: 1,
          pageSize: 50,
        }),
        userId: null,
      });
    } catch (error) {
      if (error instanceof PublicApiError) {
        initialError = error.code;
      } else {
        capturePublicApiError('leaderboard-page');
        initialError = 'internal_error';
      }
    }
  }

  // T-09：总榜独立路由与 /new、/trending 共用此入口；T-13 Hero 在服务端渲染，失败时只保留标题与分类入口。
  const hero = await BoardHero({
    locale: resolvedLocale,
    board,
    category: parsed.query.category ?? null,
    data: initialData
      ? {
          snapshotDate: initialData.snapshotDate,
          revision: initialData.revision,
          levelTotals: initialData.levelTotals,
          total: initialData.total,
          collapsedRedTotal: initialData.collapsedRedTotal,
          trendingMode: initialData.trendingMode,
        }
      : null,
    filters: initialFilters,
  });

  return (
    <BoardView
      key={serializeBoardQuery(parsed.query)}
      locale={resolvedLocale}
      board={board}
      hero={hero}
      initialData={initialData}
      initialError={initialError}
      initialQuery={parsed.query}
      initialFilters={initialFilters}
      filtersUnavailable={filtersUnavailable}
    />
  );
}
