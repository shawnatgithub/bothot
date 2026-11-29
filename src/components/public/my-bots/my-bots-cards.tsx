'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Locale, MyBotsBotItemDTO, MyBotsDeveloperItemDTO } from '@/types/api-contract';
import { BotInstallationControl } from '@/components/public/installation-control';
import type { InstallationActionEvent } from '@/components/public/installation-controller';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import { sendOutboundBeacon } from '@/components/public/leaderboard/outbound';
import { formatUtcDate, isDirectXaiBotUrl } from '@/components/public/bot-detail/format';

const ACTION_CLASS = 'inline-flex min-h-11 w-full items-center justify-center rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto';
const CARD_CLASS = 'flex h-full min-w-0 max-w-full flex-col rounded-app border border-app-border bg-app-surface p-4 shadow-sm [overflow-wrap:anywhere] sm:p-5';

export function MyBotsOfficialLink({
  item,
  locale,
  label,
}: {
  item: Pick<MyBotsBotItemDTO, 'botId' | 'officialUrl' | 'rank'>;
  locale: Locale;
  label: string;
}) {
  if (!isDirectXaiBotUrl(item.officialUrl)) return null;
  return (
    <a
      href={item.officialUrl}
      target="_blank"
      rel="noopener"
      onClick={() => { sendOutboundBeacon(item, { locale, boardType: 'all_time', navSource: 'board' }); }}
      className={ACTION_CLASS}
    >
      {label}
    </a>
  );
}

export function MyBotsDeveloperFollowForm({
  busy,
  onFollow,
}: {
  busy: boolean;
  onFollow: (provider: MyBotsDeveloperItemDTO['provider'], handle: string) => Promise<boolean>;
}) {
  const t = useTranslations('myBots');
  const [provider, setProvider] = useState<MyBotsDeveloperItemDTO['provider']>('github');
  const [handle, setHandle] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !handle.trim()) return;
    if (await onFollow(provider, handle)) setHandle('');
  }

  return (
    <form
      aria-labelledby="developer-follow-title"
      aria-busy={busy}
      noValidate
      onSubmit={(event) => { void submit(event); }}
      className="min-w-0 rounded-app border border-app-border bg-app-surface p-4 sm:p-5"
    >
      <h3 id="developer-follow-title" className="text-base font-semibold text-app-ink">{t('followTitle')}</h3>
      <p className="mt-1 text-sm leading-6 text-app-muted">{t('followHelp')}</p>
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
        <div className="min-w-0">
          <label htmlFor="developer-follow-provider" className="text-xs font-semibold text-app-ink">{t('followProvider')}</label>
          <select
            id="developer-follow-provider"
            name="provider"
            value={provider}
            disabled={busy}
            onChange={(event) => setProvider(event.target.value as MyBotsDeveloperItemDTO['provider'])}
            className="mt-1 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="github">GitHub</option>
            <option value="x">X</option>
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="developer-follow-handle" className="text-xs font-semibold text-app-ink">{t('followHandle')}</label>
          <input
            id="developer-follow-handle"
            name="handle"
            value={handle}
            disabled={busy}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="developer-follow-handle-hint"
            onChange={(event) => setHandle(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <p id="developer-follow-handle-hint" className="mt-1 text-xs text-app-muted">{t('followHandleHint')}</p>
        </div>
        <button
          type="submit"
          disabled={busy || !handle.trim()}
          aria-busy={busy}
          className={`${ACTION_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {t('follow')}
        </button>
      </div>
    </form>
  );
}

export function MyBotsBotCard({
  item,
  locale,
  onAction,
  onRemoveBookmark,
  busy = false,
}: {
  item: MyBotsBotItemDTO;
  locale: Locale;
  onAction: (botId: string, event: InstallationActionEvent) => void;
  onRemoveBookmark?: (botId: string) => void;
  busy?: boolean;
}) {
  const t = useTranslations('square');
  const listT = useTranslations('myBots');
  const unranked = item.safetyLevel === 'red' || item.rank === null;
  return (
    <article data-bot-id={item.botId} data-safety-level={item.safetyLevel} className={CARD_CLASS}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-app-muted">
          {item.rank !== null && !unranked ? t('rank', { rank: item.rank }) : t('notRanked')}
        </span>
        <RiskBadge level={item.safetyLevel} />
      </div>
      <h3 className="mt-3 min-w-0 max-w-full text-lg font-bold tracking-tight text-app-ink [overflow-wrap:anywhere]">
        <Link
          href={`/${locale}/bots/${encodeURIComponent(item.slug)}`}
          className="inline-flex min-h-11 max-w-full items-center rounded-sm text-brand-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {item.name}
        </Link>
      </h3>
      <p className="mt-1 min-w-0 max-w-full text-sm leading-6 text-app-muted [overflow-wrap:anywhere]">{item.summary}</p>
      {item.isSummaryMachineTranslated && (
        <span className="mt-1 text-xs text-app-muted">{t('machineTranslated')}</span>
      )}
      <div className="mt-auto flex min-w-0 flex-col gap-2 pt-5 sm:flex-row sm:items-start">
        <BotInstallationControl
          slug={item.slug}
          botId={item.botId}
          initialInstalled={item.userInstalled}
          stateKnown
          disabled={busy}
          onAction={(event) => onAction(item.botId, event)}
        />
        <MyBotsOfficialLink item={item} locale={locale} label={t('install')} />
      </div>
      {item.source === 'bookmarked' && onRemoveBookmark && (
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={() => onRemoveBookmark(item.botId)}
          className={`mt-2 ${ACTION_CLASS}`}
        >
          {listT('removeBookmark')}
        </button>
      )}
    </article>
  );
}

export function MyBotsDeveloperCard({
  item,
  locale,
  onUnfollow,
  busy = false,
}: {
  item: MyBotsDeveloperItemDTO;
  locale: Locale;
  onUnfollow: (provider: MyBotsDeveloperItemDTO['provider'], handle: string) => void;
  busy?: boolean;
}) {
  const t = useTranslations('myBots');
  return (
    <article
      data-developer-provider={item.provider}
      data-developer-handle={item.handle}
      className={CARD_CLASS}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-app-muted">
        <span>{item.provider === 'x' ? 'X' : 'GitHub'}</span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">@{item.handle}</span>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs text-app-muted">{t('followedAt')}</dt>
          <dd className="mt-1 font-medium text-app-ink">{formatUtcDate(item.followedAt, locale)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-app-muted">{t('botCountLabel')}</dt>
          <dd className="mt-1 font-medium text-app-ink">{t('botCount', { count: item.botCount })}</dd>
        </div>
      </dl>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={() => onUnfollow(item.provider, item.handle)}
        className={`mt-auto pt-5 ${ACTION_CLASS}`}
      >
        {t('unfollow')}
      </button>
    </article>
  );
}
