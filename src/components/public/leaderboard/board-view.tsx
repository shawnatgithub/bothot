'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type {
  LeaderboardQuery,
  LeaderboardResponseDTO,
  Locale,
  PublicFiltersDTO,
} from '@/types/api-contract';
import {
  boardHref,
  hasActiveBoardFilters,
  parseBoardQuery,
  serializeBoardQuery,
  shouldNoindexBoard,
  type BoardRoute,
} from './board-query';
import { BoardControls } from './board-controls';
import { BoardToolbar } from './board-toolbar';
import { BoardSkeleton } from './board-states';
import { BoardEmpty, BoardError, BoardNotice } from './board-states';
import { BotRow } from './bot-row';
import { RedGroup } from './red-group';
import { maskBoardDataForIdentity, type BoardErrorCode, type BoardLoadMode } from './board-state';
import { shouldFetchInitialBoardData } from './board-initial-fetch';
import { useBoardData } from './use-board-data';
import { TrendingModePanel } from '@/components/public/trending';

function replaceBoardUrl(href: string): void {
  window.history.replaceState(window.history.state, '', href);
}

export interface BoardViewProps {
  locale: Locale;
  board: BoardRoute;
  /** T-10：服务端渲染的浅色证据 Hero（面包屑/快照眉题/风险分布/分类 chips）。 */
  hero: React.ReactNode;
  initialData: LeaderboardResponseDTO | null;
  initialError: BoardErrorCode | null;
  initialQuery: LeaderboardQuery;
  initialFilters: PublicFiltersDTO;
  filtersUnavailable?: boolean;
}

export function BoardView(props: BoardViewProps) {
  const serverQueryRef = useRef(props.initialQuery);
  const [instanceKey, setInstanceKey] = useState(0);

  useEffect(() => {
    if (serverQueryRef.current === props.initialQuery) return;
    serverQueryRef.current = props.initialQuery;
    const timer = window.setTimeout(() => {
      setInstanceKey((key) => key + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [props.initialQuery]);

  return <BoardViewContent key={instanceKey} {...props} />;
}

function BoardViewContent({
  locale,
  board,
  hero,
  initialData,
  initialError,
  initialQuery,
  initialFilters,
  filtersUnavailable = false,
}: BoardViewProps) {
  const t = useTranslations('board');
  const trendingT = useTranslations('trending');
  const { data: session, status } = useSession();
  const userId = status === 'authenticated' ? session?.user.id ?? null : null;
  const identityKey = status === 'loading'
    ? null
    : userId ? `user:${userId}` : 'anonymous';
  const cardIdentityKey = identityKey ?? 'loading';
  const [query, setQuery] = useState(() => ({ ...initialQuery, redPage: 1 }));
  const [searchValue, setSearchValue] = useState(initialQuery.q ?? '');
  const [hydratedUser, setHydratedUser] = useState<string | null>(null);
  // 深链进入筛选视图时自动展开面板，让当前生效的筛选可见。
  const [filtersOpen, setFiltersOpen] = useState(() => hasActiveBoardFilters(initialQuery));
  const queryRef = useRef(query);
  const { state, load } = useBoardData(initialData, { ...initialQuery, redPage: 1 }, initialError);
  const personalizationInFlight = useRef(false);
  const personalizationSequence = useRef(0);
  const resolvedIdentityKey = useRef<string | null>(null);
  const currentIdentityKey = useRef<string | null>(null);
  const [dataIdentityKey, setDataIdentityKey] = useState('anonymous');
  const initialFetchStarted = useRef(false);

  const loadPublic = useCallback((
    next: LeaderboardQuery,
    mode: Exclude<BoardLoadMode, 'personalize'> = 'replace',
  ) => {
    setDataIdentityKey(currentIdentityKey.current ?? 'loading');
    setHydratedUser(null);
    return load(next, mode);
  }, [load]);

  const requestPersonalization = useCallback((currentUserId: string) => {
    if (personalizationInFlight.current) return;
    const sequence = ++personalizationSequence.current;
    personalizationInFlight.current = true;
    setHydratedUser(null);
    void load(queryRef.current, 'personalize').then((result) => {
      if (sequence !== personalizationSequence.current) return;
      personalizationInFlight.current = false;
      if (result === 'accepted') {
        setDataIdentityKey(`user:${currentUserId}`);
        setHydratedUser(currentUserId);
      }
    });
  }, [load]);

  const applyQuery = useCallback((next: LeaderboardQuery) => {
    queryRef.current = next;
    setQuery(next);
    setSearchValue(next.q ?? '');
    return loadPublic(next);
  }, [loadPublic]);

  const updateQuery = useCallback((next: LeaderboardQuery) => {
    replaceBoardUrl(boardHref(locale, board, next));
    return applyQuery(next);
  }, [applyQuery, board, locale]);

  useEffect(() => {
    if (initialQuery.redPage === 1) return;
    replaceBoardUrl(boardHref(locale, board, { ...initialQuery, redPage: 1 }));
  }, [board, initialQuery, locale]);

  useEffect(() => {
    const shouldFetch = shouldFetchInitialBoardData(
      initialFetchStarted.current,
      initialData,
      initialError,
    );
    initialFetchStarted.current = true;
    if (!shouldFetch) return;
    void loadPublic(queryRef.current);
  }, [initialData, initialError, loadPublic]);

  useEffect(() => {
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) return;
    const content = shouldNoindexBoard(
      new URLSearchParams(serializeBoardQuery(query)),
      board,
    ) ? 'noindex, follow' : 'index, follow';
    if (robots.getAttribute('content') !== content) {
      robots.setAttribute('content', content);
    }
  }, [board, query]);

  useEffect(() => {
    const normalized = searchValue.trim();
    if (normalized === (queryRef.current.q ?? '')) return;
    const timer = window.setTimeout(() => {
      updateQuery({
        ...queryRef.current,
        q: normalized || undefined,
        page: 1,
        redPage: 1,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchValue, updateQuery]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseBoardQuery(
        new URLSearchParams(window.location.search),
        locale,
        board,
      );
      updateQuery({ ...parsed.query, redPage: 1 });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [board, locale, updateQuery]);

  useEffect(() => {
    if (identityKey === null) return;
    currentIdentityKey.current = identityKey;
    const previousIdentityKey = resolvedIdentityKey.current;
    if (previousIdentityKey === null) {
      resolvedIdentityKey.current = identityKey;
      if (userId && queryRef.current.redPage > 1) {
        const sequence = ++personalizationSequence.current;
        personalizationInFlight.current = true;
        void updateQuery({ ...queryRef.current, redPage: 1 }).then(() => {
          if (sequence === personalizationSequence.current) personalizationInFlight.current = false;
        });
      }
      return;
    }
    if (previousIdentityKey === identityKey) return;

    resolvedIdentityKey.current = identityKey;
    const sequence = ++personalizationSequence.current;
    personalizationInFlight.current = true;
    void updateQuery({ ...queryRef.current, redPage: 1 }).then(() => {
      if (sequence === personalizationSequence.current) personalizationInFlight.current = false;
    });
  }, [identityKey, updateQuery, userId]);

  useEffect(() => {
    if (status === 'authenticated' && userId) {
      if (
        hydratedUser !== userId
        && state.data
        && !state.pending
        && !state.personalizationPending
        && !state.personalizationError
        && !personalizationInFlight.current
      ) {
        requestPersonalization(userId);
      }
    }
  }, [
    hydratedUser,
    requestPersonalization,
    state.data,
    state.pending,
    state.personalizationError,
    state.personalizationPending,
    status,
    userId,
  ]);

  const personalizationReady = status === 'unauthenticated' || (
    status === 'authenticated'
    && userId !== null
    && hydratedUser === userId
    && !state.personalizationPending
  );
  const redAppendBlocked = !personalizationReady
    || state.error !== null
    || state.personalizationError !== null;

  const loadMoreRed = () => {
    if (state.pending || redAppendBlocked) return;
    const next = { ...queryRef.current, redPage: queryRef.current.redPage + 1 };
    queryRef.current = next;
    setQuery(next);
    replaceBoardUrl(boardHref(locale, board, next));
    void loadPublic(next, 'appendRed').then((result) => {
      if (result === 'snapshot-changed') {
        void updateQuery({ ...queryRef.current, redPage: 1 });
      }
    });
  };

  const retry = () => {
    if (state.retryMode === 'personalize' && userId) {
      requestPersonalization(userId);
      return;
    }
    void loadPublic(queryRef.current, state.retryMode === 'appendRed' ? 'appendRed' : 'replace');
  };
  const retainedData = state.data;
  const data = retainedData
    ? maskBoardDataForIdentity(retainedData, dataIdentityKey, identityKey)
    : null;
  const error = state.personalizationError ?? state.error;
  const filtered = hasActiveBoardFilters(query);
  const navSource = query.q ? 'search' : filtered ? 'filter' : 'board';
  const interactionScope = serializeBoardQuery({ ...query, redPage: 1 });
  const trendingClosed = board === 'trending' && data?.trendingMode === 'closed';
  const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
  const timeFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const visibleTotal = data && Number.isFinite(data.total) ? data.total : null;
  const levelTotals = data
    && Number.isFinite(data.levelTotals?.green)
    && Number.isFinite(data.levelTotals?.yellow)
    && Number.isFinite(data.levelTotals?.gray)
    && Number.isFinite(data.levelTotals?.red)
    ? data.levelTotals
    : undefined;

  // T-13：同分并列标记——与前一行的非空名次相同则显示“=”。
  const withTies = data
    ? data.items.map((item, index) => ({
        item,
        tie: index > 0
          && item.rank !== null
          && data.items[index - 1].rank === item.rank,
      }))
    : [];
  const previousPageLastRank = data && query.page > 1 ? data.items[0]?.rank ?? null : null;
  const tableHead = (
    <thead>
      <tr className="border-b border-app-border bg-app-surface-subtle text-left text-[11px] font-bold uppercase tracking-wider text-app-muted">
        <th scope="col" className="px-3 py-2.5 text-right">{t('rankColumn')}</th>
        <th scope="col" className="px-3 py-2.5">{t('botColumn')}</th>
        <th scope="col" className="hidden px-3 py-2.5 md:table-cell">{t('auditColumn')}</th>
        <th scope="col" className="hidden px-3 py-2.5 lg:table-cell">{t('citationsColumn')}</th>
        <th scope="col" className="hidden px-3 py-2.5 text-right lg:table-cell">{t('score')}</th>
        <th scope="col" className="px-3 py-2.5 text-right">
          <span className="sr-only">{t('install')}</span>
        </th>
      </tr>
    </thead>
  );

  return (
    <div className="pb-4">
      {hero}

      <div className="mx-auto max-w-6xl px-4">
        <BoardToolbar
          board={board}
          query={query}
          filters={initialFilters}
          filtersOpen={filtersOpen}
          onToggleFilters={() => setFiltersOpen((open) => !open)}
          onChange={updateQuery}
          levelTotals={levelTotals}
          visibleTotal={visibleTotal}
        />

        {filtersOpen && (
          <BoardControls
            query={query}
            filters={initialFilters}
            filtersUnavailable={filtersUnavailable}
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            onChange={updateQuery}
          />
        )}

        {board === 'trending' && data ? (
          <div className="mt-5">
            <TrendingModePanel
              mode={data.trendingMode}
              locale={locale}
              title={data.trendingMode === 'closed'
                ? trendingT('closedTitle')
                : data.trendingMode === 'simple'
                  ? trendingT('simpleTitle')
                  : trendingT('formalTitle')}
              description={data.trendingMode === 'closed'
                ? trendingT('closedDescription')
                : data.trendingMode === 'simple'
                  ? trendingT('simpleDescription')
                  : trendingT('formalDescription')}
              emptyText={data.trendingMode === 'closed' ? trendingT('closedEmpty') : undefined}
              submitHref={data.trendingMode === 'closed' ? `/${locale}/submit` : undefined}
              submitLabel={data.trendingMode === 'closed' ? trendingT('submit') : undefined}
            />
          </div>
        ) : null}

        <div className="mt-5 grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
          <div className="min-w-0">
            {state.stale && data && <BoardNotice>{t('stale')}</BoardNotice>}
          {error && data && <BoardError code={error} onRetry={retry} compact />}
          {!data && state.pending && <BoardSkeleton />}
          {!data && error && <BoardError code={error} onRetry={retry} />}

          {data && !trendingClosed && (
            <>
              {data.items.length > 0 && (
                <section aria-label={t('tabs')} className="min-w-0 overflow-hidden rounded-app border border-app-border bg-app-surface">
                  <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[44rem] border-collapse text-sm">
                      {tableHead}
                      <tbody>
                        {withTies.map(({ item, tie }, index) => (
                          <BotRow
                            key={`${cardIdentityKey}:${item.botId}`}
                            item={item}
                            locale={locale}
                            boardType={data.boardType}
                            trendingMode={board === 'trending' ? data.trendingMode : undefined}
                            navSource={navSource}
                            interactionScope={interactionScope}
                            tie={tie || (index === 0 && query.page > 1 && item.rank !== null && previousPageLastRank === item.rank)}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              {data.items.length === 0 && data.collapsedRedItems.length === 0 && (
                <div className="mt-6"><BoardEmpty filtered={filtered} /></div>
              )}

              <nav aria-label={t('pagination')} className="mt-6 flex items-center justify-center gap-4">
                <button
                  type="button"
                  disabled={query.page <= 1 || state.pending}
                  onClick={() => updateQuery({ ...query, page: query.page - 1, redPage: 1 })}
                  className="rounded-md border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('previous')}
                </button>
                <span aria-current="page" className="text-sm text-app-muted">{t('page', { page: query.page })}</span>
                <button
                  type="button"
                  disabled={!data.hasMore || state.pending}
                  onClick={() => updateQuery({ ...query, page: query.page + 1, redPage: 1 })}
                  className="rounded-md border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('next')}
                </button>
              </nav>

              <RedGroup
                items={data.collapsedRedItems}
                total={data.collapsedRedTotal}
                page={data.collapsedRedPage}
                pageSize={query.pageSize}
                loadedCount={state.redLoadedCount}
                hasMore={data.collapsedRedHasMore}
                pending={state.pending}
                blocked={redAppendBlocked}
                onLoadMore={loadMoreRed}
                renderItem={(item) => (
                  <BotRow
                    key={`${cardIdentityKey}:${item.botId}`}
                    item={item}
                    locale={locale}
                    boardType={data.boardType}
                    trendingMode={board === 'trending' ? data.trendingMode : undefined}
                    navSource={navSource}
                    interactionScope={interactionScope}
                  />
                )}
              />

              <footer className="mt-8 text-xs text-app-muted">
                <p>{t('snapshot', {
                  date: dateFormatter.format(new Date(`${data.snapshotDate}T00:00:00.000Z`)),
                  revision: data.revision,
                })}</p>
                <p>{t('updated', { time: timeFormatter.format(new Date(data.updatedAtUtc)) })}</p>
              </footer>
            </>
          )}
          </div>

          <aside
            aria-labelledby="board-notes-heading"
            className="min-w-0 rounded-app border border-app-border bg-app-surface p-5 xl:sticky xl:top-[calc(var(--header-height,62px)+1rem)]"
          >
            <h2 id="board-notes-heading" className="text-base font-semibold tracking-tight text-app-ink">
              {t('notesTitle')}
            </h2>
            <p className="mt-2 text-sm leading-6 text-app-muted">{t('notesDescription')}</p>

            <div className="mt-5 space-y-5 border-t border-app-border pt-5">
              <section>
                <h3 className="text-sm font-semibold text-app-ink">{t('notesTrendTitle')}</h3>
                <p className="mt-1.5 text-xs leading-5 text-app-muted">{t('notesTrendDescription')}</p>
              </section>
              <section>
                <h3 className="text-sm font-semibold text-app-ink">{t('notesRiskTitle')}</h3>
                <p className="mt-1.5 text-xs leading-5 text-app-muted">{t('notesRiskDescription')}</p>
              </section>
            </div>

            <Link
              href="/methodology"
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-brand-700 underline-offset-4 transition-colors hover:text-brand-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
            >
              {t('notesMethodology')}
              <span aria-hidden="true">→</span>
            </Link>
          </aside>
        </div>
      </div>
    </div>
  );
}
