'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Session } from 'next-auth';
import { useSession } from 'next-auth/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useLoginDialog } from '@/components/public/login-dialog-provider';
import {
  clearSubmissionDraft,
  getSubmissionDraftStorage,
} from '@/components/public/submission-draft';
import { formatUtcDate } from '@/components/public/bot-detail/format';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import {
  apiRequest,
  isAbortError,
  PublicApiClientError,
} from '@/lib/public-api/client';
import type {
  AppealListResponseDTO,
  BookmarkListResponseDTO,
  BookmarkItemDTO,
  DeleteAccountResponseDTO,
  Locale,
  MeDTO,
  SubmissionListResponseDTO,
} from '@/types/api-contract';

const SESSION_PROBE_TIMEOUT_MS = 5_000;

type MeTab = 'upvotes' | 'bookmarks' | 'submissions' | 'appeals';

type TabPage =
  | {
      tab: 'upvotes';
      pageNumber: number;
      items: MeDTO['upvotes']['items'];
      total: number;
      hasMore: boolean;
    }
  | {
      tab: 'bookmarks';
      pageNumber: number;
      items: BookmarkListResponseDTO['items'];
      total: number;
      hasMore: boolean;
    }
  | {
      tab: 'submissions';
      pageNumber: number;
      items: SubmissionListResponseDTO['items'];
      total: number;
      hasMore: boolean;
    }
  | {
      tab: 'appeals';
      pageNumber: number;
      items: AppealListResponseDTO['items'];
      total: number;
      hasMore: boolean;
    };

interface TabLoadResult {
  page: TabPage;
  me?: MeDTO;
}

interface TabRequest {
  key: string;
  controller: AbortController;
  promise: Promise<TabLoadResult>;
  cancelled: boolean;
}

interface AccountDeletionState {
  confirmation: string;
  deleting: boolean;
  deleted: boolean;
  deleteError: PublicApiClientError | null;
}

interface AccountDeletionStore {
  state: AccountDeletionState;
  listeners: Set<() => void>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const accountDeletionStores = new Map<string, AccountDeletionStore>();

function getAccountDeletionStore(userId: string): AccountDeletionStore {
  const existing = accountDeletionStores.get(userId);
  if (existing) return existing;
  const created: AccountDeletionStore = {
    state: {
      confirmation: '',
      deleting: false,
      deleted: false,
      deleteError: null,
    },
    listeners: new Set(),
    cleanupTimer: null,
  };
  accountDeletionStores.set(userId, created);
  return created;
}

function scheduleAccountDeletionStoreCleanup(userId: string, store: AccountDeletionStore): void {
  if (
    store.listeners.size > 0
    || store.state.deleting
    || store.state.deleted
    || store.cleanupTimer !== null
  ) return;

  store.cleanupTimer = setTimeout(() => {
    store.cleanupTimer = null;
    if (
      store.listeners.size === 0
      && !store.state.deleting
      && !store.state.deleted
      && accountDeletionStores.get(userId) === store
    ) {
      accountDeletionStores.delete(userId);
    }
  }, 0);
}

function subscribeToAccountDeletionStore(
  userId: string,
  store: AccountDeletionStore,
  listener: () => void,
): () => void {
  if (store.cleanupTimer !== null) {
    clearTimeout(store.cleanupTimer);
    store.cleanupTimer = null;
  }
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
    scheduleAccountDeletionStoreCleanup(userId, store);
  };
}

function updateAccountDeletionStore(
  userId: string,
  store: AccountDeletionStore,
  update: Partial<AccountDeletionState>,
): void {
  store.state = { ...store.state, ...update };
  for (const listener of store.listeners) listener();
  scheduleAccountDeletionStoreCleanup(userId, store);
}

const TABS: readonly MeTab[] = ['upvotes', 'bookmarks', 'submissions', 'appeals'];
const PAGE_SIZE = 20;
const INPUT_CLASS = 'mt-2 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';
const BUTTON_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app bg-app-ink px-4 py-2 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60';
const SECONDARY_BUTTON_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app border border-app-border bg-app-surface px-4 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60';
const DANGER_BUTTON_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:opacity-60';

function botHref(locale: Locale, slug: string): string {
  return `/${locale}/bots/${encodeURIComponent(slug)}`;
}

function accountInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}

async function loadTab(
  tab: MeTab,
  locale: Locale,
  page: number,
  signal: AbortSignal,
): Promise<TabLoadResult> {
  const query = `locale=${locale}&page=${page}&pageSize=${PAGE_SIZE}`;

  if (tab === 'upvotes') {
    const response = await apiRequest<MeDTO>(`/api/v1/me?${query}`, { signal });
    return {
      page: {
        tab,
        pageNumber: page,
        items: response.upvotes.items,
        total: response.upvotes.total,
        hasMore: response.upvotes.hasMore,
      },
      me: response,
    };
  }
  if (tab === 'bookmarks') {
    const response = await apiRequest<BookmarkListResponseDTO>(`/api/v1/bookmarks?${query}`, { signal });
    return { page: { tab, pageNumber: page, ...response } };
  }
  if (tab === 'submissions') {
    const response = await apiRequest<SubmissionListResponseDTO>(
      `/api/v1/submissions?page=${page}&pageSize=${PAGE_SIZE}`,
      { signal },
    );
    return { page: { tab, pageNumber: page, ...response } };
  }

  const response = await apiRequest<AppealListResponseDTO>(`/api/v1/appeals?${query}`, { signal });
  return { page: { tab, pageNumber: page, ...response } };
}

function Profile({ me, locale }: { me: MeDTO; locale: Locale }) {
  const t = useTranslations();
  const displayName = me.identities.find((identity) => identity.provider === 'x') ?? me.identities[0];
  const displayLabel = displayName ? `@${displayName.handle}` : '';
  const linkedProviders = new Set(me.identities.map((identity) => identity.provider));
  const missingProviders = [
    { provider: 'x' as const, path: 'twitter', label: t('t11.me.linkX') },
    { provider: 'github' as const, path: 'github', label: t('t11.me.linkGithub') },
  ].filter((provider) => !linkedProviders.has(provider.provider));

  return (
    <aside
      aria-labelledby="me-profile-title"
      className="min-w-0 rounded-app border border-app-border bg-app-surface p-5 sm:p-6 xl:sticky xl:top-[calc(var(--header-height,62px)+1rem)]"
    >
      <div className="flex min-w-0 items-center gap-4">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-app-accent-soft text-base font-bold text-brand-700 ring-1 ring-app-accent/20"
        >
          {accountInitials(displayName?.handle ?? '')}
        </span>
        <div className="min-w-0">
          <h2 id="me-profile-title" className="text-xl font-semibold tracking-[-0.025em] text-app-ink">
            {t('t11.me.profile')}
          </h2>
          <p className="mt-1 break-all font-medium text-app-ink">{displayLabel}</p>
        </div>
      </div>

      <dl className="mt-6 grid gap-4 border-y border-app-border py-4 sm:grid-cols-2 xl:grid-cols-1">
        <div>
          <dt className="text-xs text-app-muted">{t('t11.me.statusLabel')}</dt>
          <dd className="mt-1 font-medium text-app-ink">{t(`t11.me.roles.${me.user.role}`)}</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-app-muted">{t('t11.me.createdAt', { date: formatUtcDate(me.user.createdAt, locale) })}</p>

      <div className="mt-6 border-t border-app-border pt-5">
        <h3 className="text-sm font-semibold text-app-ink">{t('t11.me.identities')}</h3>
        <ul className="mt-3 divide-y divide-app-border">
          {me.identities.map((identity) => (
            <li key={`${identity.provider}:${identity.handle}`} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
              <span className="min-w-0 font-medium text-app-ink">
                {identity.provider === 'x' ? 'X' : 'GitHub'} · <span className="break-all">@{identity.handle}</span>
              </span>
              <time dateTime={identity.linkedAt} className="text-xs text-app-muted">
                {t('t11.me.linkedAt', { date: formatUtcDate(identity.linkedAt, locale) })}
              </time>
            </li>
          ))}
        </ul>
        {missingProviders.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-3">
            {missingProviders.map((provider) => (
              <form key={provider.provider} action={`/api/auth/link/${provider.path}`} method="POST">
                <button type="submit" className={SECONDARY_BUTTON_CLASS}>{provider.label}</button>
              </form>
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

interface BotRowProps {
  bot: BookmarkItemDTO | MeDTO['upvotes']['items'][number];
  dateIso: string;
  dateLabel: 't11.me.votedAt' | 't11.me.bookmarkedAt';
  locale: Locale;
}

function BotRow({ bot, dateIso, dateLabel, locale }: BotRowProps) {
  const t = useTranslations();
  return (
    <li className="min-w-0 rounded-app border border-app-border bg-app-surface p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={botHref(locale, bot.slug)}
            className="break-words text-lg font-semibold text-app-ink underline-offset-4 hover:text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {bot.name}
          </Link>
          <p className="mt-2 break-words text-sm leading-6 text-app-muted">{bot.summary}</p>
        </div>
        <RiskBadge level={bot.safetyLevel} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-app-border pt-3 text-xs text-app-muted">
        <span>{bot.rank === null ? t('board.notRanked') : t('board.rank', { rank: bot.rank })}</span>
        <time dateTime={dateIso}>{t(dateLabel, { date: formatUtcDate(dateIso, locale) })}</time>
        {bot.isSummaryMachineTranslated ? <span>{t('board.machineTranslated')}</span> : null}
      </div>
    </li>
  );
}

function SubmissionList({ items, locale }: { items: SubmissionListResponseDTO['items']; locale: Locale }) {
  const t = useTranslations();
  return (
    <ul className="space-y-4">
      {items.map((submission) => (
        <li key={submission.id} className="min-w-0 rounded-app border border-app-border bg-app-surface p-5">
          <p className="break-all font-mono text-xs font-semibold text-app-muted">{submission.id}</p>
          <p className="mt-2 break-all text-sm text-app-muted">{submission.submittedUrl}</p>
          <dl className="mt-4 border-y border-app-border py-3">
            <div>
              <dt className="text-xs text-app-muted">{t('t11.me.statusLabel')}</dt>
              <dd className="mt-1 font-medium text-app-ink">{t(`t11.me.statuses.${submission.status}`)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-app-muted">
            <time dateTime={submission.createdAt}>{t('t11.me.submittedAt', { date: formatUtcDate(submission.createdAt, locale) })}</time>
          </p>
          {submission.reviewedAt ? (
            <p className="mt-1 text-sm text-app-muted">
              <time dateTime={submission.reviewedAt}>{t('t11.me.reviewedAt', { date: formatUtcDate(submission.reviewedAt, locale) })}</time>
            </p>
          ) : null}
          {submission.botSlug ? (
            <Link
              href={botHref(locale, submission.botSlug)}
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
            >
              {submission.botSlug}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function AppealList({ items, locale }: { items: AppealListResponseDTO['items']; locale: Locale }) {
  const t = useTranslations();
  return (
    <ul className="space-y-4">
      {items.map((appeal) => (
        <li key={appeal.id} className="min-w-0 rounded-app border border-app-border bg-app-surface p-5">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <p className="break-all font-mono text-xs font-semibold text-app-muted">{appeal.id}</p>
            <span className="rounded-full border border-app-border bg-app-surface-subtle px-2.5 py-1 text-xs font-semibold text-app-ink">
              {t(`t11.me.statuses.${appeal.status}`)}
            </span>
          </div>
          <Link
            href={botHref(locale, appeal.botSlug)}
            className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {appeal.botSlug}
          </Link>
          <p className="mt-2 break-words text-sm text-app-muted">{t('t11.appeal.rulesLabel')}: {appeal.ruleIds.join(', ')}</p>
          <div className="mt-4 grid gap-2 border-t border-app-border pt-3 text-xs text-app-muted sm:grid-cols-3">
            <p><time dateTime={appeal.openedAt}>{t('t11.me.openedAt', { date: formatUtcDate(appeal.openedAt, locale) })}</time></p>
            <p><time dateTime={appeal.dueAt}>{t('t11.me.dueAt', { date: formatUtcDate(appeal.dueAt, locale) })}</time></p>
            {appeal.resolvedAt ? (
              <p><time dateTime={appeal.resolvedAt}>{t('t11.me.resolvedAt', { date: formatUtcDate(appeal.resolvedAt, locale) })}</time></p>
            ) : null}
          </div>
          {appeal.resolution !== null ? <p className="mt-4 border-l-2 border-app-accent pl-3 text-sm leading-6 text-app-ink">{appeal.resolution}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function TabContent({ page, locale }: { page: TabPage; locale: Locale }) {
  const t = useTranslations();
  if (page.items.length === 0) return <p className="rounded-app border border-dashed border-app-border bg-app-surface-subtle p-5 text-sm text-app-muted">{t('t11.common.empty')}</p>;

  if (page.tab === 'upvotes') {
    return (
      <ul className="space-y-4">
        {page.items.map((item) => (
          <BotRow key={item.botId} bot={item} dateIso={item.votedAt} dateLabel="t11.me.votedAt" locale={locale} />
        ))}
      </ul>
    );
  }
  if (page.tab === 'bookmarks') {
    return (
      <ul className="space-y-4">
        {page.items.map((item) => (
          <BotRow key={item.botId} bot={item} dateIso={item.bookmarkedAt} dateLabel="t11.me.bookmarkedAt" locale={locale} />
        ))}
      </ul>
    );
  }
  if (page.tab === 'submissions') return <SubmissionList items={page.items} locale={locale} />;
  return <AppealList items={page.items} locale={locale} />;
}

function AccountLists({ locale, userId, onMeLoaded }: { locale: Locale; userId: string; onMeLoaded: (me: MeDTO) => void }) {
  const t = useTranslations();
  const { openLogin } = useLoginDialog();
  const [tab, setTab] = useState<MeTab>('upvotes');
  const [page, setPage] = useState(1);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [pages, setPages] = useState<Partial<Record<MeTab, TabPage>>>({});
  const [loadState, setLoadState] = useState<{ key: string; failed: boolean }>({ key: '', failed: false });
  const tabRequestRef = useRef<TabRequest | null>(null);
  const requestKey = JSON.stringify([locale, userId, tab, page, refreshVersion]);
  const currentPage = pages[tab];
  const failed = loadState.key === requestKey && loadState.failed;
  const loading = !failed && (loadState.key !== requestKey || !currentPage);

  useEffect(() => {
    let request = tabRequestRef.current;
    if (!request || request.key !== requestKey || request.controller.signal.aborted) {
      const controller = new AbortController();
      request = {
        key: requestKey,
        controller,
        promise: loadTab(tab, locale, page, controller.signal),
        cancelled: false,
      };
      tabRequestRef.current = request;
    } else {
      request.cancelled = false;
    }
    const currentRequest = request;
    let active = true;

    void currentRequest.promise.then((result) => {
      if (!active || currentRequest.controller.signal.aborted) return;
      if (result.me) onMeLoaded(result.me);
      setPages((current) => ({ ...current, [tab]: result.page }));
      setLoadState({ key: requestKey, failed: false });
    }).catch((cause: unknown) => {
      if (!active || isAbortError(cause) || currentRequest.controller.signal.aborted) return;
      if (
        cause instanceof PublicApiClientError
        && (cause.code === 'unauthenticated' || cause.status === 401)
      ) {
        openLogin();
      }
      setLoadState({ key: requestKey, failed: true });
    });

    return () => {
      active = false;
      currentRequest.cancelled = true;
      setTimeout(() => {
        if (currentRequest.cancelled) currentRequest.controller.abort();
      }, 0);
    };
  }, [locale, onMeLoaded, openLogin, page, requestKey, tab]);

  function changeTab(nextTab: MeTab) {
    setTab(nextTab);
    setPage(1);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = TABS.indexOf(tab);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    else return;

    event.preventDefault();
    changeTab(TABS[nextIndex]);
    document.getElementById(`me-tab-${TABS[nextIndex]}`)?.focus();
  }

  return (
    <section aria-labelledby="me-lists-title" className="min-w-0 rounded-app border border-app-border bg-app-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-app-muted">
            {t('t11.me.title')}
          </p>
          <h2 id="me-lists-title" className="mt-1 text-xl font-semibold tracking-[-0.025em] text-app-ink">
            {t('t11.me.activity')}
          </h2>
        </div>
      </div>
      <div
        role="tablist"
        aria-label={t('t11.me.title')}
        onKeyDown={handleTabKeyDown}
        className="mt-5 flex gap-1 overflow-x-auto border-b border-app-border"
      >
        {TABS.map((item) => (
          <button
            key={item}
            id={`me-tab-${item}`}
            type="button"
            role="tab"
            aria-selected={tab === item}
            aria-controls="me-tabpanel"
            tabIndex={tab === item ? 0 : -1}
            onClick={() => changeTab(item)}
            className={`min-h-11 shrink-0 border-b-2 px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
              tab === item
                ? 'border-app-accent text-brand-700'
                : 'border-transparent text-app-muted hover:border-app-border hover:text-app-ink'
            }`}
          >
            {t(`t11.me.${item}`)}
          </button>
        ))}
      </div>

      <div
        id="me-tabpanel"
        role="tabpanel"
        aria-labelledby={`me-tab-${tab}`}
        tabIndex={0}
        className="mt-5 min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
      >
        {loading && !currentPage ? <p role="status" className="text-sm text-app-muted">{t('t11.common.loading')}</p> : null}
        {failed ? (
          <div role="alert" className="mb-4 rounded-app border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{currentPage ? t('t11.common.staleData') : t('t11.me.loadFailed')}</p>
            <button type="button" onClick={() => setRefreshVersion((current) => current + 1)} className={`${SECONDARY_BUTTON_CLASS} mt-3`}>
              {t('t11.common.retry')}
            </button>
          </div>
        ) : null}
        {currentPage ? <TabContent page={currentPage} locale={locale} /> : null}
      </div>

      {currentPage ? (
        <nav aria-label={t('t11.me.pagination')} className="mt-5 flex items-center justify-between gap-3 border-t border-app-border pt-4">
          <button
            type="button"
            disabled={currentPage.pageNumber <= 1 || loading}
            onClick={() => setPage(currentPage.pageNumber - 1)}
            className={SECONDARY_BUTTON_CLASS}
          >
            {t('t11.common.previous')}
          </button>
          <span className="text-sm text-app-muted">{t('t11.common.page', { page: currentPage.pageNumber })}</span>
          <button
            type="button"
            disabled={!currentPage.hasMore || loading || failed}
            onClick={() => setPage(currentPage.pageNumber + 1)}
            className={SECONDARY_BUTTON_CLASS}
          >
            {t('t11.common.next')}
          </button>
        </nav>
      ) : null}
    </section>
  );
}

function AccountCenter({ locale, userId, sessionId }: { locale: Locale; userId: string; sessionId: string }) {
  const t = useTranslations();
  const { openLogin } = useLoginDialog();
  const [me, setMe] = useState<MeDTO | null>(null);
  const deletionStore = getAccountDeletionStore(userId);
  const subscribeToDeletion = useCallback(
    (listener: () => void) => subscribeToAccountDeletionStore(userId, deletionStore, listener),
    [deletionStore, userId],
  );
  const getDeletionSnapshot = useCallback(() => deletionStore.state, [deletionStore]);
  const {
    confirmation,
    deleting,
    deleted,
    deleteError,
  } = useSyncExternalStore(subscribeToDeletion, getDeletionSnapshot, getDeletionSnapshot);

  useEffect(() => {
    if (
      deleteError
      && (deleteError.code === 'unauthenticated' || deleteError.status === 401)
    ) {
      openLogin();
    }
  }, [deleteError, openLogin]);

  function setDeletionState(update: Partial<AccountDeletionState>) {
    updateAccountDeletionStore(userId, deletionStore, update);
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      me?.user.role !== 'user'
      || confirmation !== 'DELETE'
      || deletionStore.state.deleting
      || deletionStore.state.deleted
    ) return;

    setDeletionState({ deleting: true, deleteError: null });
    try {
      await apiRequest<DeleteAccountResponseDTO>('/api/v1/me/account', {
        method: 'DELETE',
        body: JSON.stringify({ confirmation, sessionId }),
      });
      setDeletionState({ deleted: true, deleting: false });
      let clearDraft = false;
      try {
        // Auth.js getSession() maps transport failures to null, which is not proof of sign-out.
        const response = await fetch('/api/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: AbortSignal.timeout(SESSION_PROBE_TIMEOUT_MS),
        });
        if (response.ok) {
          const currentSession = await response.json() as Session | null;
          clearDraft = currentSession === null || currentSession?.user?.id === userId;
        }
      } catch {
        clearDraft = false;
      }
      if (clearDraft) {
        const storage = getSubmissionDraftStorage();
        if (storage) clearSubmissionDraft(storage);
      }
      const redirectLocale: Locale = window.location.pathname.startsWith('/zh') ? 'zh' : 'en';
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Hard reload discards the authenticated SessionProvider snapshot.
      window.location.assign(`${window.location.origin}/${redirectLocale}`);
    } catch (cause) {
      const clientError = cause instanceof PublicApiClientError
        ? cause
        : new PublicApiClientError('internal_error', 500);
      setDeletionState({ deleteError: clientError });
    } finally {
      setDeletionState({ deleting: false });
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="grid min-w-0 gap-6 xl:grid-cols-[20rem_minmax(0,1fr)] xl:items-start">
        {me ? <Profile me={me} locale={locale} /> : (
          <aside aria-label={t('t11.me.profile')} className="min-w-0 rounded-app border border-app-border bg-app-surface p-5 sm:p-6">
            <div aria-hidden="true" className="animate-pulse">
              <div className="flex items-center gap-4">
                <div className="size-14 shrink-0 rounded-full bg-app-surface-subtle" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-4 w-2/3 rounded bg-app-surface-subtle" />
                  <div className="h-3 w-1/2 rounded bg-app-surface-subtle" />
                </div>
              </div>
              <div className="mt-6 space-y-3 border-y border-app-border py-4">
                <div className="h-3 w-20 rounded bg-app-surface-subtle" />
                <div className="h-4 w-24 rounded bg-app-surface-subtle" />
              </div>
              <div className="mt-5 h-3 w-32 rounded bg-app-surface-subtle" />
            </div>
          </aside>
        )}
        <AccountLists
          key={`${locale}:${userId}`}
          locale={locale}
          userId={userId}
          onMeLoaded={setMe}
        />
      </div>

      {me || deleted ? (
        <section aria-labelledby="me-delete-title" className="rounded-app border border-red-200 bg-app-surface p-5 sm:p-6">
          <h2 id="me-delete-title" className="text-lg font-semibold text-app-ink">{t('t11.me.deleteTitle')}</h2>
          {deleted ? (
            <div role="status" className="mt-3 text-sm text-app-muted">
              <p>{t('t11.me.deleteSuccess')}</p>
            </div>
          ) : me?.user.role !== 'user' ? (
            <p className="mt-3 text-sm text-app-muted">{t('t11.me.staffDelete')}</p>
          ) : (
            <form onSubmit={(event) => void deleteAccount(event)} noValidate className="mt-3">
              <p className="max-w-3xl text-sm leading-6 text-app-muted">{t('t11.me.deleteDescription')}</p>
              <label htmlFor="me-delete-confirmation" className="mt-4 block text-sm font-medium text-app-ink">
                {t('t11.me.confirmationLabel')}
              </label>
              <input
                id="me-delete-confirmation"
                type="text"
                autoComplete="off"
                value={confirmation}
                disabled={deleting}
                onChange={(event) => setDeletionState({ confirmation: event.target.value })}
                className={INPUT_CLASS}
              />
              {deleteError ? (
                <p role="alert" className="mt-3 text-sm text-red-700">
                  {deleteError.code === 'conflict'
                    ? t('t11.me.deleteConflict')
                    : t(`t11.errors.${deleteError.code}`)}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={deleting || confirmation !== 'DELETE'}
                className={`${DANGER_BUTTON_CLASS} mt-4`}
              >
                {t('t11.me.delete')}
              </button>
            </form>
          )}
        </section>
      ) : null}
    </div>
  );
}

export function MeView({ locale }: { locale: Locale }) {
  const t = useTranslations();
  const nav = useTranslations('nav');
  const { status, data } = useSession();
  const { openLogin } = useLoginDialog();
  const userId = status === 'authenticated' ? data?.user.id ?? null : null;
  const sessionId = status === 'authenticated' ? data?.user.sessionId ?? null : null;

  return (
    <section aria-labelledby="me-title" className="min-w-0">
      <header className="border-b border-app-border bg-app-surface">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <nav aria-label="breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-app-muted">
            <Link
              href={`/${locale}`}
              className="rounded transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
            >
              {nav('brand')}
            </Link>
            <span aria-hidden="true">›</span>
            <span aria-current="page" className="font-medium text-app-ink">{t('t11.me.title')}</span>
          </nav>

          <div className="mt-6 max-w-3xl">
            <p className="flex items-center gap-2 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-app-muted">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-app-accent" />
              {t('t11.me.eyebrow')}
            </p>
            <h1 id="me-title" className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-app-ink sm:text-4xl">
              {t('t11.me.title')}
            </h1>
            <p className="mt-3 max-w-2xl text-[15px] leading-7 text-app-muted">
              {t('t11.me.description')}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        {status === 'loading' ? (
          <p role="status" className="rounded-app border border-app-border bg-app-surface p-5 text-sm text-app-muted">
            {t('t11.common.loading')}
          </p>
        ) : userId && sessionId ? (
          <AccountCenter key={userId} locale={locale} userId={userId} sessionId={sessionId} />
        ) : (
          <div className="rounded-app border border-app-border bg-app-surface p-6 sm:p-8">
            <p className="max-w-2xl text-sm leading-6 text-app-muted">{t('t11.me.privateDescription')}</p>
            <button type="button" onClick={() => openLogin()} className={`${BUTTON_CLASS} mt-5`}>
              {t('t11.me.signIn')}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
