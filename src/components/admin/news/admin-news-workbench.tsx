'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type {
  AdminNewsArticleRow,
  AdminNewsLogRow,
  AdminNewsSourceRow,
} from '@/lib/news/admin';

type Tab = 'sources' | 'articles' | 'logs';
type ArticleStatus = 'approved' | 'pending' | 'rejected' | 'hidden';

interface SourceFormState {
  id: string | null;
  slug: string;
  name: string;
  nameZh: string;
  kind: 'rss' | 'api';
  feedUrl: string;
  siteUrl: string;
  language: string;
  topicFocus: '' | 'bot' | 'agent' | 'automation' | 'general';
  config: string;
  autoApprove: boolean;
  enabled: boolean;
  fetchIntervalMin: number;
  maxItemsPerFetch: number;
}

const EMPTY_FORM: SourceFormState = {
  id: null,
  slug: '',
  name: '',
  nameZh: '',
  kind: 'rss',
  feedUrl: '',
  siteUrl: '',
  language: 'en',
  topicFocus: '',
  config: '',
  autoApprove: true,
  enabled: true,
  fetchIntervalMin: 60,
  maxItemsPerFetch: 20,
};

const STATUSES: readonly ArticleStatus[] = ['approved', 'pending', 'rejected', 'hidden'];
const TOPICS: readonly ('bot' | 'agent' | 'automation' | 'general')[] = [
  'bot',
  'agent',
  'automation',
  'general',
];

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'UTC',
});

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error?.message ?? 'request failed');
  }
  return body as T;
}

function formToPayload(form: SourceFormState): Record<string, unknown> {
  let config: unknown = null;
  if (form.kind === 'api' && form.config.trim()) {
    config = JSON.parse(form.config);
  }
  return {
    slug: form.slug.trim(),
    name: form.name.trim(),
    nameZh: form.nameZh.trim() || null,
    kind: form.kind,
    feedUrl: form.feedUrl.trim(),
    siteUrl: form.siteUrl.trim() || null,
    language: form.language.trim() || 'en',
    topicFocus: form.topicFocus || null,
    config,
    autoApprove: form.autoApprove,
    enabled: form.enabled,
    fetchIntervalMin: form.fetchIntervalMin,
    maxItemsPerFetch: form.maxItemsPerFetch,
  };
}

function SourceDialog({
  form,
  onClose,
}: {
  form: SourceFormState;
  onClose: () => void;
}) {
  const t = useTranslations('adminNews');
  const router = useRouter();
  const [state, setState] = useState<SourceFormState>(form);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof SourceFormState>(key: K, value: SourceFormState[K]) {
    setState((previous) => ({ ...previous, [key]: value }));
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const payload = formToPayload(state);
      await requestJson(
        state.id ? `/api/admin/news/sources/${state.id}` : '/api/admin/news/sources',
        {
          method: state.id ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      router.refresh();
      onClose();
    } catch (cause) {
      setError(cause instanceof SyntaxError ? t('configInvalid') : t('actionFailed'));
    } finally {
      setSaving(false);
    }
  }

  const fieldClass =
    'h-11 w-full rounded-app border border-app-border bg-app-surface px-3 text-sm text-app-ink placeholder:text-app-muted';
  const labelClass = 'mb-1.5 block text-xs font-semibold text-app-ink';

  return (
    <dialog open aria-modal="true" className="fixed inset-0 z-50 m-auto h-fit w-[min(640px,92vw)] rounded-app border border-app-border bg-app-surface p-6 shadow-xl">
      <h2 className="text-lg font-bold text-app-ink">
        {state.id ? t('editSource') : t('addSource')}
      </h2>
      <div className="mt-4 grid max-h-[60vh] gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
        <label>
          <span className={labelClass}>{t('slug')}</span>
          <input className={fieldClass} value={state.slug} onChange={(event) => update('slug', event.target.value)} maxLength={64} />
        </label>
        <label>
          <span className={labelClass}>{t('name')}</span>
          <input className={fieldClass} value={state.name} onChange={(event) => update('name', event.target.value)} maxLength={100} />
        </label>
        <label>
          <span className={labelClass}>{t('nameZh')}</span>
          <input className={fieldClass} value={state.nameZh} onChange={(event) => update('nameZh', event.target.value)} maxLength={100} />
        </label>
        <label>
          <span className={labelClass}>{t('kind')}</span>
          <select className={fieldClass} value={state.kind} onChange={(event) => update('kind', event.target.value === 'api' ? 'api' : 'rss')}>
            <option value="rss">RSS</option>
            <option value="api">API</option>
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={labelClass}>{t('feedUrl')}</span>
          <input className={fieldClass} value={state.feedUrl} onChange={(event) => update('feedUrl', event.target.value)} placeholder="https://…" />
        </label>
        <label>
          <span className={labelClass}>{t('siteUrl')}</span>
          <input className={fieldClass} value={state.siteUrl} onChange={(event) => update('siteUrl', event.target.value)} placeholder="https://…" />
        </label>
        <label>
          <span className={labelClass}>{t('language')}</span>
          <input className={fieldClass} value={state.language} onChange={(event) => update('language', event.target.value)} maxLength={16} />
        </label>
        <label>
          <span className={labelClass}>{t('topicFocus')}</span>
          <select className={fieldClass} value={state.topicFocus} onChange={(event) => update('topicFocus', event.target.value as SourceFormState['topicFocus'])}>
            <option value="">—</option>
            {TOPICS.map((topic) => (
              <option key={topic} value={topic}>{topic}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelClass}>{t('fetchInterval')}</span>
          <input type="number" min={5} max={1440} className={fieldClass} value={state.fetchIntervalMin} onChange={(event) => update('fetchIntervalMin', Number(event.target.value) || 60)} />
        </label>
        <label>
          <span className={labelClass}>{t('maxItems')}</span>
          <input type="number" min={1} max={100} className={fieldClass} value={state.maxItemsPerFetch} onChange={(event) => update('maxItemsPerFetch', Number(event.target.value) || 20)} />
        </label>
        {state.kind === 'api' ? (
          <label className="sm:col-span-2">
            <span className={labelClass}>{t('config')}</span>
            <textarea
              rows={4}
              className="w-full rounded-app border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-app-ink"
              value={state.config}
              onChange={(event) => update('config', event.target.value)}
              placeholder='{"listPath":"hits","fields":{"url":"url","title":"title","publishedAt":"created_at"}}'
            />
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-app-ink">
          <input type="checkbox" checked={state.enabled} onChange={(event) => update('enabled', event.target.checked)} />
          {t('enabled')}
        </label>
        <label className="flex items-center gap-2 text-sm text-app-ink">
          <input type="checkbox" checked={state.autoApprove} onChange={(event) => update('autoApprove', event.target.checked)} />
          {t('autoApprove')}
        </label>
      </div>
      {error ? <p role="alert" className="mt-3 text-xs text-red-600">{error}</p> : null}
      <div className="mt-5 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-app border border-app-border px-4 text-sm font-semibold text-app-ink">
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={saving}
          aria-busy={saving}
          className="inline-flex min-h-11 items-center rounded-app bg-app-ink px-4 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700 disabled:opacity-60"
        >
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </dialog>
  );
}

export function AdminNewsWorkbench({
  initialSources,
  initialArticles,
  initialLogs,
}: {
  initialSources: AdminNewsSourceRow[];
  initialArticles: AdminNewsArticleRow[];
  initialLogs: AdminNewsLogRow[];
}) {
  const t = useTranslations('adminNews');
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('sources');
  const [statusFilter, setStatusFilter] = useState<'' | ArticleStatus>('');
  const [topicFilter, setTopicFilter] = useState<'' | 'bot' | 'agent' | 'automation' | 'general'>('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [dialog, setDialog] = useState<SourceFormState | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchMessage, setFetchMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const articles = useMemo(() => initialArticles.filter((row) => (
    (!statusFilter || row.status === statusFilter)
    && (!topicFilter || row.topic === topicFilter)
    && (!sourceFilter || row.sourceSlug === sourceFilter)
  )), [initialArticles, statusFilter, topicFilter, sourceFilter]);

  function statusLabel(status: string): string {
    return t(`status${status.charAt(0).toUpperCase()}${status.slice(1)}` as Parameters<typeof t>[0]);
  }

  async function runAction(action: () => Promise<unknown>): Promise<boolean> {
    setActionError(null);
    try {
      await action();
      router.refresh();
      return true;
    } catch {
      setActionError(t('actionFailed'));
      return false;
    }
  }

  async function removeSource(row: AdminNewsSourceRow) {
    if (!window.confirm(t('confirmDelete'))) return;
    await runAction(() => requestJson(`/api/admin/news/sources/${row.id}`, { method: 'DELETE' }));
  }

  async function patchArticleStatus(row: AdminNewsArticleRow, status: ArticleStatus) {
    await runAction(() => requestJson(`/api/admin/news/articles/${row.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status }),
    }));
  }

  async function runFetch(sourceSlug?: string) {
    setFetching(true);
    setFetchMessage(null);
    setActionError(null);
    try {
      const result = await requestJson<{ itemCount: number }>(
        '/api/admin/news/fetch',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(sourceSlug ? { sourceSlug } : {}),
        },
      );
      setFetchMessage(t('fetchDone', { inserted: result.itemCount }));
      router.refresh();
    } catch {
      setFetchMessage(t('fetchFailed'));
    } finally {
      setFetching(false);
    }
  }

  const selectClass =
    'h-9 rounded-app border border-app-border bg-app-surface px-2 text-sm text-app-ink';
  const thClass = 'px-3 py-2 text-left font-mono text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-app-muted';
  const tdClass = 'px-3 py-3 align-top text-sm text-app-ink';
  const rowButtonClass = 'min-h-9 rounded-app border border-app-border px-2.5 text-xs font-semibold text-app-ink hover:bg-app-surface-subtle';

  return (
    <div className="mt-6 min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-app border border-app-border bg-app-surface p-1">
          {(['sources', 'articles', 'logs'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              aria-pressed={tab === key}
              className={`inline-flex min-h-9 items-center rounded-app px-4 text-sm font-semibold transition-colors ${
                tab === key ? 'bg-app-ink text-app-surface' : 'text-app-muted hover:text-app-ink'
              }`}
            >
              {t(key === 'sources' ? 'sourcesTitle' : key === 'articles' ? 'articlesTitle' : 'logsTitle')}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {fetchMessage ? <p role="status" className="text-xs text-app-muted">{fetchMessage}</p> : null}
          <button
            type="button"
            onClick={() => runFetch()}
            disabled={fetching}
            aria-busy={fetching}
            className="inline-flex min-h-11 items-center rounded-app bg-app-ink px-4 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60"
          >
            {fetching ? t('fetching') : t('fetchNow')}
          </button>
        </div>
      </div>

      {actionError ? <p role="alert" className="mt-3 text-xs text-red-600">{actionError}</p> : null}

      {tab === 'sources' ? (
        <section aria-label={t('sourcesTitle')} className="mt-6">
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              onClick={() => setDialog({ ...EMPTY_FORM })}
              className="inline-flex min-h-11 items-center rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink hover:bg-app-surface-subtle"
            >
              {t('addSource')}
            </button>
          </div>
          {initialSources.length === 0 ? (
            <p role="status" className="rounded-app border border-dashed border-app-border px-6 py-10 text-center text-sm text-app-muted">
              {t('noSources')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-app border border-app-border bg-app-surface">
              <table className="w-full min-w-[880px]">
                <thead className="border-b border-app-border">
                  <tr>
                    <th className={thClass}>{t('slug')}</th>
                    <th className={thClass}>{t('kind')}</th>
                    <th className={thClass}>{t('language')}</th>
                    <th className={thClass}>{t('articles')}</th>
                    <th className={thClass}>{t('pending')}</th>
                    <th className={thClass}>{t('lastFetch')}</th>
                    <th className={thClass}>{t('lastStatus')}</th>
                    <th className={thClass} aria-label="actions" />
                  </tr>
                </thead>
                <tbody>
                  {initialSources.map((row) => (
                    <tr key={row.id} className="border-b border-app-border last:border-b-0">
                      <td className={tdClass}>
                        <span className="font-semibold">{row.name}</span>
                        <span className="ml-2 font-mono text-xs text-app-muted">{row.slug}</span>
                        {!row.enabled ? (
                          <span className="ml-2 rounded-app border border-app-border px-1.5 py-0.5 text-[0.625rem] text-app-muted">OFF</span>
                        ) : null}
                      </td>
                      <td className={`${tdClass} font-mono uppercase text-xs`}>{row.kind}</td>
                      <td className={`${tdClass} font-mono text-xs`}>{row.language}</td>
                      <td className={tdClass}>{row.articleCount}</td>
                      <td className={tdClass}>{row.pendingCount}</td>
                      <td className={`${tdClass} text-xs`}>
                        {row.lastFetchedAt ? dateFormatter.format(new Date(row.lastFetchedAt)) : t('never')}
                        {row.lastError ? <span className="block text-[0.625rem] text-red-600">{row.lastError}</span> : null}
                      </td>
                      <td className={`${tdClass} text-xs`}>{row.lastStatus ?? '—'}</td>
                      <td className={tdClass}>
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => runFetch(row.slug)}
                            disabled={fetching}
                            className={`${rowButtonClass} disabled:opacity-60`}
                          >
                            {t('fetchNow')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDialog({
                              id: row.id,
                              slug: row.slug,
                              name: row.name,
                              nameZh: row.nameZh ?? '',
                              kind: row.kind === 'api' ? 'api' : 'rss',
                              feedUrl: row.feedUrl,
                              siteUrl: row.siteUrl ?? '',
                              language: row.language,
                              topicFocus: (row.topicFocus ?? '') as SourceFormState['topicFocus'],
                              config: row.config ? JSON.stringify(row.config, null, 2) : '',
                              autoApprove: row.autoApprove,
                              enabled: row.enabled,
                              fetchIntervalMin: row.fetchIntervalMin,
                              maxItemsPerFetch: row.maxItemsPerFetch,
                            })}
                            className={rowButtonClass}
                          >
                            {t('editSource')}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSource(row)}
                            className="min-h-9 rounded-app border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            {t('deleteSource')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'articles' ? (
        <section aria-label={t('articlesTitle')} className="mt-6">
          <div className="mb-4 flex flex-wrap gap-2">
            <select aria-label={t('filterAllStatuses')} className={selectClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as '' | ArticleStatus)}>
              <option value="">{t('filterAllStatuses')}</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>{statusLabel(status)}</option>
              ))}
            </select>
            <select aria-label={t('filterAllTopics')} className={selectClass} value={topicFilter} onChange={(event) => setTopicFilter(event.target.value as '' | 'bot' | 'agent' | 'automation' | 'general')}>
              <option value="">{t('filterAllTopics')}</option>
              {TOPICS.map((topic) => (
                <option key={topic} value={topic}>{topic}</option>
              ))}
            </select>
            <select aria-label={t('filterAllSources')} className={selectClass} value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
              <option value="">{t('filterAllSources')}</option>
              {initialSources.map((row) => (
                <option key={row.id} value={row.slug}>{row.slug}</option>
              ))}
            </select>
          </div>
          {articles.length === 0 ? (
            <p role="status" className="rounded-app border border-dashed border-app-border px-6 py-10 text-center text-sm text-app-muted">
              {t('noArticles')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-app border border-app-border bg-app-surface">
              <table className="w-full min-w-[880px]">
                <thead className="border-b border-app-border">
                  <tr>
                    <th className={thClass}>{t('name')}</th>
                    <th className={thClass}>{t('source')}</th>
                    <th className={thClass}>{t('clicks')}</th>
                    <th className={thClass}>{t('lastStatus')}</th>
                    <th className={thClass} aria-label="actions" />
                  </tr>
                </thead>
                <tbody>
                  {articles.map((row) => (
                    <tr key={row.id} className="border-b border-app-border last:border-b-0">
                      <td className={`${tdClass} max-w-[380px]`}>
                        <a href={row.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 font-medium hover:text-brand-700">
                          {row.title}
                        </a>
                        <time className="mt-1 block font-mono text-[0.625rem] text-app-muted">{dateFormatter.format(new Date(row.publishedAt))}</time>
                      </td>
                      <td className={`${tdClass} text-xs`}>{row.sourceSlug}</td>
                      <td className={tdClass}>{row.clickCount}</td>
                      <td className={`${tdClass} text-xs`}>{statusLabel(row.status)}</td>
                      <td className={tdClass}>
                        <div className="flex flex-wrap justify-end gap-2">
                          {row.status !== 'approved' ? (
                            <button type="button" onClick={() => patchArticleStatus(row, 'approved')} className={rowButtonClass}>
                              {t('approve')}
                            </button>
                          ) : null}
                          {row.status !== 'rejected' ? (
                            <button type="button" onClick={() => patchArticleStatus(row, 'rejected')} className={rowButtonClass}>
                              {t('reject')}
                            </button>
                          ) : null}
                          {row.status !== 'hidden' ? (
                            <button type="button" onClick={() => patchArticleStatus(row, 'hidden')} className={rowButtonClass}>
                              {t('hide')}
                            </button>
                          ) : null}
                          {row.status !== 'pending' ? (
                            <button type="button" onClick={() => patchArticleStatus(row, 'pending')} className="min-h-9 rounded-app border border-app-border px-2.5 text-xs font-semibold text-app-muted hover:bg-app-surface-subtle">
                              {t('restorePending')}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'logs' ? (
        <section aria-label={t('logsTitle')} className="mt-6">
          {initialLogs.length === 0 ? (
            <p role="status" className="rounded-app border border-dashed border-app-border px-6 py-10 text-center text-sm text-app-muted">
              {t('noLogs')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-app border border-app-border bg-app-surface">
              <table className="w-full min-w-[760px]">
                <thead className="border-b border-app-border">
                  <tr>
                    <th className={thClass}>{t('slug')}</th>
                    <th className={thClass}>{t('kind')}</th>
                    <th className={thClass}>fetched</th>
                    <th className={thClass}>inserted</th>
                    <th className={thClass}>skipped</th>
                    <th className={thClass}>{t('lastFetch')}</th>
                  </tr>
                </thead>
                <tbody>
                  {initialLogs.map((row) => (
                    <tr key={row.id} className="border-b border-app-border last:border-b-0">
                      <td className={`${tdClass} text-xs`}>
                        <span className="font-semibold">{row.sourceName}</span>
                        <span className="ml-2 font-mono text-app-muted">{row.sourceSlug}</span>
                      </td>
                      <td className={`${tdClass} text-xs`}>
                        <span className={`rounded-app px-1.5 py-0.5 font-mono uppercase ${
                          row.status === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
                        }`}>
                          {row.trigger}/{row.status}
                        </span>
                        {row.error ? <span className="mt-1 block text-[0.625rem] text-red-600">{row.error}</span> : null}
                      </td>
                      <td className={tdClass}>{row.fetched}</td>
                      <td className={tdClass}>{row.inserted}</td>
                      <td className={tdClass}>{row.skipped}</td>
                      <td className={`${tdClass} text-xs`}>{dateFormatter.format(new Date(row.startedAt))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {dialog ? (
        <SourceDialog
          form={dialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
