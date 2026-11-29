'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import type {
  LeaderboardResponseDTO,
  Locale,
  PublicFiltersDTO,
} from '@/types/api-contract';
import type { PublicClientErrorCode } from '@/lib/public-api/client';
import { SquareControls } from './square-controls';
import { SquareBotCard } from './square-card';
import {
  SquareEmpty,
  SquareError,
  SquareNotice,
  SquareSkeleton,
} from './square-states';
import {
  MAX_SQUARE_PAGE,
  hasActiveSquareFilters,
  parseSquareQuery,
  serializeSquareQuery,
  shouldNoindexSquare,
  squareHref,
  type SquareQuery,
} from './square-query';
import { buildSquareViewModel } from './square-view-model';
import { useSquareData } from './use-square-data';

export interface SquareViewProps {
  locale: Locale;
  initialQuery: SquareQuery;
  initialData: LeaderboardResponseDTO | null;
  initialError: PublicClientErrorCode | null;
  initialFilters: PublicFiltersDTO;
  filtersUnavailable?: boolean;
  initialNoindex?: boolean;
}

function replaceSquareUrl(href: string): void {
  window.history.replaceState(window.history.state, '', href);
}

export function SquareView(props: SquareViewProps) {
  const initialNoindex = props.initialNoindex ?? hasActiveSquareFilters(props.initialQuery);
  return <SquareViewContent key={serializeSquareQuery(props.initialQuery)} {...props} initialNoindex={initialNoindex} />;
}

function SquareViewContent({
  locale,
  initialQuery,
  initialData,
  initialError,
  initialFilters,
  filtersUnavailable = false,
  initialNoindex = false,
}: SquareViewProps) {
  const t = useTranslations('square');
  const { data: session, status } = useSession();
  const userId = status === 'authenticated' ? session?.user.id ?? null : null;
  const identityKey = status === 'loading' || (status === 'authenticated' && !userId)
    ? null
    : userId ? `user:${userId}` : 'anonymous';
  const [query, setQuery] = useState<SquareQuery>(() => ({ ...initialQuery }));
  const [searchValue, setSearchValue] = useState(initialQuery.q ?? '');
  const [metadataTouched, setMetadataTouched] = useState(false);
  const queryRef = useRef(query);
  const identityRef = useRef<string | null>(identityKey);
  const lastLoadIdentity = useRef<string | null>(null);
  const resolvedIdentity = useRef<string | null>(null);
  useEffect(() => {
    identityRef.current = identityKey;
  }, [identityKey]);
  const { state, load } = useSquareData({ locale, initialData, initialQuery, initialError });

  const requestLoad = useCallback((next: SquareQuery, identity: string) => {
    lastLoadIdentity.current = identity;
    return load(next, identity);
  }, [load]);

  const applyQuery = useCallback((next: SquareQuery) => {
    queryRef.current = next;
    setQuery(next);
    setSearchValue(next.q ?? '');
    setMetadataTouched(true);
    replaceSquareUrl(squareHref(locale, next));
    void requestLoad(next, identityRef.current ?? 'anonymous');
  }, [locale, requestLoad]);

  useEffect(() => {
    if (!initialData || hasActiveSquareFilters(initialQuery)) {
      void requestLoad(queryRef.current, identityRef.current ?? 'anonymous');
    }
  }, [initialData, initialQuery, requestLoad]);

  useEffect(() => {
    if (identityKey === null) return;
    const previous = resolvedIdentity.current;
    resolvedIdentity.current = identityKey;
    if (previous === null) {
      if (identityKey !== 'anonymous' && lastLoadIdentity.current !== identityKey) {
        void requestLoad(queryRef.current, identityKey);
      }
      return;
    }
    if (previous !== identityKey) void requestLoad(queryRef.current, identityKey);
  }, [identityKey, requestLoad]);

  useEffect(() => {
    const normalized = squareHref(locale, query);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== normalized) replaceSquareUrl(normalized);
  }, [locale, query]);

  useEffect(() => {
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) return;
    const content = (!metadataTouched && initialNoindex)
      || shouldNoindexSquare(new URLSearchParams(serializeSquareQuery(query)))
      ? 'noindex, follow'
      : 'index, follow';
    if (robots.getAttribute('content') !== content) robots.setAttribute('content', content);
  }, [initialNoindex, metadataTouched, query]);

  useEffect(() => {
    const normalized = searchValue.trim();
    if (normalized === (queryRef.current.q ?? '')) return;
    const timer = window.setTimeout(() => {
      applyQuery({ ...queryRef.current, q: normalized || undefined, page: 1 });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [applyQuery, searchValue]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseSquareQuery(new URLSearchParams(window.location.search));
      applyQuery(parsed.query);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyQuery]);

  const retry = () => {
    void requestLoad(queryRef.current, identityRef.current ?? 'anonymous');
  };
  const data = state.data;
  const view = buildSquareViewModel(data);
  const filtered = hasActiveSquareFilters(query);
  const navSource = query.q ? 'search' as const : filtered ? 'filter' as const : 'board' as const;
  const authenticatedIdentity = identityKey !== null && identityKey !== 'anonymous';
  const personalizationFailure = Boolean(
    data
    && authenticatedIdentity
    && state.dataIdentity !== identityKey
    && state.error !== null,
  );
  const personalizationPending = Boolean(
    data
    && authenticatedIdentity
    && state.dataIdentity !== identityKey
    && state.pending,
  );
  const installationReady = identityKey === 'anonymous' || Boolean(
    authenticatedIdentity
    && state.dataIdentity === identityKey
    && !state.pending
    && !personalizationFailure,
  );
  const cardIdentity = identityKey ?? 'loading';

  return (
    <div className="min-w-0 bg-app-bg pb-12 text-app-ink">
      <section aria-labelledby="square-title" className="border-b border-app-border bg-app-surface">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center lg:py-10">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-700">{t('eyebrow')}</p>
            <h1 id="square-title" className="mt-2 text-3xl font-bold tracking-tight text-app-ink sm:text-4xl">
              {t('title')}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-app-muted sm:text-base">{t('description')}</p>
          </div>
          <aside className="min-w-0 overflow-hidden rounded-app border border-brand-100 bg-app-accent-soft">
            <Image
              src="/images/robot-arm.jpg"
              alt={t('visualAlt')}
              width={627}
              height={1024}
              sizes="(min-width: 1024px) 24rem, 100vw"
              className="h-48 w-full object-cover sm:h-56"
              unoptimized
            />
            <div className="p-4 text-sm leading-6 text-app-ink">
              <h2 className="font-semibold">{t('myBotsNoteTitle')}</h2>
              <p className="mt-1 text-app-muted">{t('myBotsNote')}</p>
              <p className="mt-2 text-app-muted">{t('officialInstallNote')}</p>
            </div>
          </aside>
        </div>
      </section>

      <div className="mx-auto max-w-6xl min-w-0 px-4 sm:px-6">
        <div className="mt-6">
          <SquareControls
            query={query}
            filters={initialFilters}
            filtersUnavailable={filtersUnavailable}
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            onChange={applyQuery}
          />
        </div>

        <section aria-labelledby="square-results-heading" className="mt-6 min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="square-results-heading" className="text-xl font-bold tracking-tight text-app-ink">{t('resultsTitle')}</h2>
            {data && (
              <p className="text-sm text-app-muted">
                {view.total === null ? t('countUnavailable') : t('publicTotal', { count: view.total })}
              </p>
            )}
          </div>

          {state.stale && data && <div className="mt-3"><SquareNotice>{t('stale')}</SquareNotice></div>}
          {personalizationPending && <div className="mt-3"><SquareNotice>{t('personalizationPending')}</SquareNotice></div>}
          {personalizationFailure && data && (
            <div className="mt-3"><SquareError personalization onRetry={retry} compact /></div>
          )}
          {state.error && data && !personalizationFailure && (
            <div className="mt-3"><SquareError onRetry={retry} compact /></div>
          )}
          {!data && state.pending && <div className="mt-4"><SquareSkeleton /></div>}
          {!data && state.error && <div className="mt-4"><SquareError onRetry={retry} /></div>}

          {data && view.items.length > 0 && (
            <section aria-label={t('rankedTitle')} className="mt-4 min-w-0">
              <h3 className="text-base font-semibold text-app-ink">{t('rankedTitle')}</h3>
              <ol data-square-grid="ranked" className="mt-3 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {view.items.map((item) => (
                  <li key={`${cardIdentity}:${item.botId}`} className="min-w-0">
                    <SquareBotCard
                      item={item}
                      locale={locale}
                      initialInstalled={installationReady && identityKey !== 'anonymous' ? item.userInstalled === true : false}
                      installationReady={installationReady}
                      personalizationError={personalizationFailure}
                      navSource={navSource}
                    />
                  </li>
                ))}
              </ol>
            </section>
          )}

          {data && view.empty && (
            <div className="mt-4"><SquareEmpty filtered={filtered} onClear={() => applyQuery({ page: 1 })} /></div>
          )}
          {data && !view.empty && view.items.length === 0 && view.highRiskItems.length === 0 && (
            <div className="mt-4 rounded-app border border-app-border bg-app-surface p-6 text-center">
              <p className="text-app-muted">{t('emptyPage')}</p>
              <button
                type="button"
                onClick={() => applyQuery({ ...query, page: 1 })}
                className="mt-3 min-h-11 rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
              >
                {t('firstPage')}
              </button>
            </div>
          )}

          {data && (view.highRiskItems.length > 0 || (view.highRiskTotal ?? 0) > 0) && (
            <section aria-label={t('highRiskTitle')} className="mt-8 min-w-0 border-t border-app-border pt-6">
              <h3 className="text-base font-semibold text-app-ink">
                {t('highRiskTitle')}{view.highRiskTotal === null ? '' : ` (${view.highRiskTotal})`}
              </h3>
              <p className="mt-1 text-sm leading-6 text-app-muted">{t('highRiskDescription')}</p>
              <ol data-square-grid="high-risk" className="mt-3 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {view.highRiskItems.map((item) => (
                  <li key={`${cardIdentity}:${item.botId}`} className="min-w-0">
                    <SquareBotCard
                      item={item}
                      locale={locale}
                      initialInstalled={installationReady && identityKey !== 'anonymous' ? item.userInstalled === true : false}
                      installationReady={installationReady}
                      personalizationError={personalizationFailure}
                      navSource={navSource}
                    />
                  </li>
                ))}
              </ol>
            </section>
          )}

          {data && (
            <nav aria-label={t('pagination')} className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={query.page <= 1 || state.pending}
                onClick={() => applyQuery({ ...query, page: query.page - 1 })}
                className="min-h-11 rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('previous')}
              </button>
              <span aria-current="page" className="min-h-11 px-2 py-3 text-sm text-app-muted">{t('page', { page: query.page })}</span>
              <button
                type="button"
                disabled={!view.hasMore || state.pending || query.page >= MAX_SQUARE_PAGE}
                onClick={() => applyQuery({ ...query, page: query.page + 1 })}
                className="min-h-11 rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('next')}
              </button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
