'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import type { Locale } from '@/types/api-contract';
import {
  bookmarkBot,
  fetchMyBots,
  setDeveloperFollow,
} from '@/lib/public-api/client';
import { useLoginDialog } from '@/components/public/login-dialog-provider';
import { MyBotsController } from './my-bots-controller';
import { buildMyBotsViewModel } from './my-bots-model';
import {
  myBotsHref,
  parseMyBotsQuery,
  type MyBotsQuery,
} from './my-bots-query';
import { MyBotsBotCard, MyBotsDeveloperCard, MyBotsDeveloperFollowForm } from './my-bots-cards';
import {
  DeveloperFollowNote,
  MyBotsAnonymous,
  MyBotsEmpty,
  MyBotsError,
  MyBotsPageEmpty,
  MyBotsSkeleton,
} from './my-bots-states';
import { MyBotsTabs } from './my-bots-tabs';

const BUTTON_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app border border-app-border bg-app-surface px-4 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60';

export function MyBotsView({ locale, initialQuery }: { locale: Locale; initialQuery: MyBotsQuery }) {
  const t = useTranslations('myBots');
  const squareT = useTranslations('square');
  const { openLogin } = useLoginDialog();
  const { data: session, status } = useSession();
  const [controller] = useState(() => new MyBotsController({
    locale,
    query: initialQuery,
    fetchMyBots,
    bookmarkBot,
    setDeveloperFollow,
    login: openLogin,
  }));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const userId = session?.user.id ?? null;
  const currentIdentity = status === 'authenticated' && userId ? `user:${userId}` : status;
  const account = session?.user.name || session?.user.email || t('signedInAccount');
  const accountMatches = status !== 'authenticated' || snapshot.identity === currentIdentity;
  const busy = snapshot.actionPendingKey !== null || snapshot.pending;

  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    controller.configureSession(status, userId);
  }, [controller, status, userId]);

  useEffect(() => {
    controller.setLocale(locale);
  }, [controller, locale]);

  useEffect(() => {
    const normalized = myBotsHref(locale, snapshot.query);
    if (`${window.location.pathname}${window.location.search}` !== normalized) {
      window.history.replaceState(window.history.state, '', normalized);
    }
  }, [locale, snapshot.query]);

  useEffect(() => {
    function handlePopState() {
      const parsed = parseMyBotsQuery(new URLSearchParams(window.location.search));
      controller.setQuery(parsed.query);
      document.getElementById(`my-bots-tab-${parsed.query.view}`)?.focus();
      const normalized = myBotsHref(locale, parsed.query);
      if (!parsed.valid || `${window.location.pathname}${window.location.search}` !== normalized) {
        window.history.replaceState(window.history.state, '', normalized);
      }
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [controller, locale]);

  function changeQuery(query: MyBotsQuery) {
    if (query.view === snapshot.query.view && query.page === snapshot.query.page) return;
    controller.setQuery(query);
    window.history.pushState(window.history.state, '', myBotsHref(locale, query));
  }

  function renderResults() {
    if (snapshot.pending && !snapshot.data) return <MyBotsSkeleton />;
    if (snapshot.error && !snapshot.data) return <MyBotsError onRetry={() => controller.retry()} />;
    if (!snapshot.data) return null;
    const model = buildMyBotsViewModel(snapshot.data, snapshot.query.view);
    return (
      <div className="min-w-0 max-w-full">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight text-app-ink">{t(`views.${snapshot.query.view}`)}</h2>
          <p className="text-sm text-app-muted" aria-live="polite">
            {model.kind === 'developers'
              ? t('developerTotal', { count: model.total })
              : t('botTotal', { count: model.total })}
          </p>
        </div>
        {snapshot.pending && <p role="status" className="mt-2 text-sm text-app-muted">{t('updating')}</p>}
        {snapshot.error && <div className="mt-3"><MyBotsError onRetry={() => controller.retry()} /></div>}
        {snapshot.actionError && <div className="mt-3"><MyBotsError action onRetry={() => undefined} /></div>}
        {model.items.length === 0 && model.total > 0 ? (
          <div className="mt-4"><MyBotsPageEmpty /></div>
        ) : model.items.length === 0 && snapshot.removingBotIds.length === 0 ? (
          <div className="mt-4"><MyBotsEmpty view={snapshot.query.view} locale={locale} /></div>
        ) : (
          <ul data-my-bots-grid className="mt-4 grid min-w-0 max-w-full list-none gap-4 p-0 md:grid-cols-2 xl:grid-cols-3">
            {model.kind === 'developers'
              ? model.items.map((item) => (
                <li key={`${item.provider}:${item.handle}`} className="min-w-0 max-w-full">
                  <MyBotsDeveloperCard
                    item={item}
                    locale={locale}
                    busy={busy}
                    onUnfollow={(provider, handle) => { void controller.unfollowDeveloper(provider, handle); }}
                  />
                </li>
              ))
              : model.items.map((item) => (
                <li
                  key={`${currentIdentity}:${item.botId}`}
                  hidden={snapshot.removingBotIds.includes(item.botId)}
                  className="min-w-0 max-w-full"
                >
                  <MyBotsBotCard
                    item={item}
                    locale={locale}
                    busy={busy}
                    onAction={(botId, event) => controller.handleInstallationAction(botId, event)}
                    onRemoveBookmark={item.source === 'bookmarked'
                      ? (botId) => { void controller.removeBookmark(botId); }
                      : undefined}
                  />
                </li>
              ))}
          </ul>
        )}
        <nav aria-label={t('pagination')} className="mt-5 flex min-w-0 flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={snapshot.pending || busy || snapshot.query.page <= 1}
            onClick={() => changeQuery({ ...snapshot.query, page: snapshot.query.page - 1 })}
            className={BUTTON_CLASS}
          >
            {squareT('previous')}
          </button>
          <span className="text-sm text-app-muted">{squareT('page', { page: snapshot.query.page })}</span>
          <button
            type="button"
            disabled={snapshot.pending || busy || !model.hasMore}
            onClick={() => changeQuery({ ...snapshot.query, page: snapshot.query.page + 1 })}
            className={BUTTON_CLASS}
          >
            {squareT('next')}
          </button>
        </nav>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="min-w-0 max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">{t('eyebrow')}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-[-0.035em] text-app-ink sm:text-4xl">{t('title')}</h1>
        <p className="mt-3 text-sm leading-6 text-app-muted sm:text-base">{t('description')}</p>
        <p className="mt-3 text-sm leading-6 text-app-muted [overflow-wrap:anywhere]">
          {status === 'authenticated' ? t('signedInAs', { account }) : t('privateBody')}
        </p>
      </header>

      {status === 'loading' || (status === 'authenticated' && !accountMatches) ? (
        <div className="mt-8"><MyBotsSkeleton /></div>
      ) : status === 'unauthenticated' ? (
        <div className="mt-8"><MyBotsAnonymous locale={locale} onSignIn={() => openLogin()} /></div>
      ) : snapshot.sessionStatus !== 'authenticated' ? (
        <div className="mt-8"><MyBotsSkeleton /></div>
      ) : (
        <div className="mt-8 min-w-0 max-w-full">
          <MyBotsTabs view={snapshot.query.view} onChange={changeQuery}>
            {snapshot.query.view === 'developers' && (
              <div className="mb-4 min-w-0 space-y-3">
                <DeveloperFollowNote />
                {snapshot.data && (
                  <MyBotsDeveloperFollowForm
                    busy={busy}
                    onFollow={(provider, handle) => controller.followDeveloper(provider, handle)}
                  />
                )}
              </div>
            )}
            {renderResults()}
          </MyBotsTabs>
        </div>
      )}
    </div>
  );
}
