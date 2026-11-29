'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { LeaderboardItemDTO, Locale } from '@/types/api-contract';
import { BotInstallationControl } from '@/components/public/installation-control';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import { sendOutboundBeacon } from '@/components/public/leaderboard/outbound';
import { isDirectXaiBotUrl } from '@/components/public/bot-detail/format';

export interface SquareOfficialLinkProps {
  item: LeaderboardItemDTO;
  locale: Locale;
  navSource: 'board' | 'search' | 'filter';
  label: string;
}

export function SquareOfficialLink({ item, locale, navSource, label }: SquareOfficialLinkProps) {
  if (!isDirectXaiBotUrl(item.officialUrl)) return null;
  return (
    <a
      href={item.officialUrl}
      target="_blank"
      rel="noopener"
      onClick={() => { sendOutboundBeacon(item, { locale, boardType: 'all_time', navSource }); }}
      className="inline-flex min-h-11 w-full items-center justify-center rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:w-auto"
    >
      {label}
    </a>
  );
}

export interface SquareBotCardProps {
  item: LeaderboardItemDTO;
  locale: Locale;
  initialInstalled: boolean;
  installationReady: boolean;
  personalizationError?: boolean;
  disabled?: boolean;
  navSource: 'board' | 'search' | 'filter';
}

export function SquareBotCard({
  item,
  locale,
  initialInstalled,
  installationReady,
  personalizationError = false,
  disabled = false,
  navSource,
}: SquareBotCardProps) {
  const t = useTranslations('square');
  const unranked = item.safetyLevel === 'red' || item.rank === null;

  return (
    <article
      data-bot-id={item.botId}
      data-safety-level={item.safetyLevel}
      data-rank={unranked ? 'none' : item.rank ?? 'none'}
      className="flex h-full min-w-0 max-w-full flex-col rounded-app border border-app-border bg-app-surface p-4 shadow-sm [overflow-wrap:anywhere] sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-app-muted">
          {item.rank !== null && !unranked ? t('rank', { rank: item.rank }) : t('notRanked')}
        </span>
        <RiskBadge level={item.safetyLevel} />
      </div>

      <h3 className="mt-3 min-w-0 max-w-full text-lg font-bold tracking-tight text-app-ink [overflow-wrap:anywhere]">
        <Link
          href={`/${locale}/bots/${item.slug}`}
          className="inline-flex min-h-11 max-w-full items-center rounded-sm text-brand-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {item.name}
        </Link>
      </h3>
      <p className="mt-1 min-w-0 max-w-full text-sm leading-6 text-app-muted [overflow-wrap:anywhere]">{item.summary}</p>
      {item.isSummaryMachineTranslated && (
        <span className="mt-1 inline-block text-xs text-app-muted">{t('machineTranslated')}</span>
      )}

      <dl className="mt-3 flex min-w-0 max-w-full flex-wrap gap-x-4 gap-y-1 text-xs text-app-muted">
        {item.category && (
          <div className="flex min-w-0 max-w-full gap-1 [overflow-wrap:anywhere]">
            <dt>{t('category')}:</dt>
            <dd className="font-medium text-app-ink">{item.category.name}</dd>
          </div>
        )}
        {item.authorHandle && (
          <div className="flex min-w-0 max-w-full gap-1 [overflow-wrap:anywhere]">
            <dt>{t('author')}:</dt>
            <dd className="font-medium text-app-ink">@{item.authorHandle}</dd>
          </div>
        )}
      </dl>

      {(item.connectors.length > 0 || item.subTags.length > 0) && (
        <ul className="mt-3 flex min-w-0 max-w-full flex-wrap gap-2 text-xs text-app-muted">
          {item.connectors.map((connector) => (
            <li key={`connector:${connector.key}`} className="min-w-0 max-w-full rounded bg-app-surface-subtle px-2 py-1 [overflow-wrap:anywhere]">
              {connector.name}
            </li>
          ))}
          {item.subTags.map((tag) => (
            <li key={`rule:${tag}`} className="min-w-0 max-w-full rounded bg-app-surface-subtle px-2 py-1 [overflow-wrap:anywhere]">
              {t('ruleLabel', { ruleId: tag })}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex min-w-0 flex-col gap-2 pt-5 sm:flex-row sm:items-start">
        <BotInstallationControl
          slug={item.slug}
          botId={item.botId}
          initialInstalled={initialInstalled}
          stateKnown={installationReady}
          disabled={disabled}
          personalizationError={personalizationError}
        />
        <SquareOfficialLink item={item} locale={locale} navSource={navSource} label={t('install')} />
      </div>
    </article>
  );
}
