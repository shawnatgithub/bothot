import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BotDetailDTO, Locale, SafetyLevel } from '@/types/api-contract';
import { formatUtcDate } from './format';

interface AppealPanelProps {
  appeals: BotDetailDTO['appeals'];
  safetyLevel: SafetyLevel;
  locale: Locale;
  slug: string;
  hasRuleHits: boolean;
  onLogin: () => void;
}

export function AppealPanel({
  appeals,
  safetyLevel,
  locale,
  slug,
  hasRuleHits,
  onLogin,
}: AppealPanelProps) {
  const t = useTranslations();
  const green = safetyLevel === 'green';
  const canStart = !green
    && appeals.authorVerification === 'verified'
    && appeals.canAppeal
    && hasRuleHits
    && appeals.activeAppeal === null
    && appeals.cooldownUntil === null;

  return (
    <section data-testid="appeal-panel" aria-labelledby="appeal-title" className="mt-6 border-t border-neutral-200 pt-5">
      <h3 id="appeal-title" className="font-semibold">{t('detail.appeals.title')}</h3>
      <p className="mt-1 text-sm text-neutral-600">{t('detail.appeals.description')}</p>

      {appeals.activeAppeal && (
        <div className="mt-3 rounded bg-neutral-50 p-3 text-sm">
          <p className="font-medium">{t('detail.appeals.activeTitle')}</p>
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">
            <div>
              <dt>{t('detail.appeals.appealId')}</dt>
              <dd>{appeals.activeAppeal.id}</dd>
            </div>
            <div>
              <dt>{t('detail.appeals.openedAt')}</dt>
              <dd>
                <time dateTime={appeals.activeAppeal.openedAt}>
                  {formatUtcDate(appeals.activeAppeal.openedAt, locale)}
                </time>
              </dd>
            </div>
            <div>
              <dt>{t('detail.appeals.dueAt')}</dt>
              <dd>
                <time dateTime={appeals.activeAppeal.dueAt}>
                  {formatUtcDate(appeals.activeAppeal.dueAt, locale)}
                </time>
              </dd>
            </div>
          </dl>
        </div>
      )}

      {appeals.cooldownUntil && (
        <p className="mt-3 text-sm">
          {t('detail.appeals.cooldown', { date: formatUtcDate(appeals.cooldownUntil, locale) })}
        </p>
      )}

      {green ? (
        <p className="mt-3 text-sm">{t('detail.appeals.greenNotAppealable')}</p>
      ) : (
        <>
          {appeals.authorVerification === 'unauthenticated' ? (
            <button
              type="button"
              onClick={onLogin}
              className="mt-3 min-h-11 rounded bg-brand-700 px-4 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {t('detail.appeals.signIn')}
            </button>
          ) : (
            <p className="mt-3 text-sm">{t(`detail.appeals.states.${appeals.authorVerification}`)}</p>
          )}

          {appeals.authorVerification === 'manual_required' && (
            <Link
              href={`/${locale}/me`}
              className="mt-2 inline-flex min-h-11 items-center text-brand-700 underline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {t('detail.appeals.reviewIdentity')}
            </Link>
          )}

          {appeals.authorVerification === 'verified'
            && !canStart
            && appeals.activeAppeal === null
            && appeals.cooldownUntil === null && (
            <p className="mt-2 text-sm">{t('detail.appeals.unavailable')}</p>
          )}
        </>
      )}

      {canStart && (
        <Link
          href={`/${locale}/appeal/${encodeURIComponent(slug)}`}
          className="mt-3 inline-flex min-h-11 items-center rounded bg-brand-700 px-4 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t('detail.appeals.start')}
        </Link>
      )}

      <div className="mt-5">
        <h4 className="font-medium">{t('detail.appeals.historyTitle')}</h4>
        {appeals.publicHistory.length === 0 ? (
          <p className="mt-1 text-sm text-neutral-600">{t('detail.appeals.historyEmpty')}</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {appeals.publicHistory.map((appeal) => (
              <li key={appeal.id} className="rounded border border-neutral-200 p-3 text-sm">
                <p className="font-medium">{t(`detail.appeals.${appeal.status}`)}</p>
                <p className="mt-1 whitespace-pre-wrap">{appeal.resolution}</p>
                <p className="mt-1 text-neutral-500">
                  {t('detail.appeals.resolvedAt')}:{' '}
                  <time dateTime={appeal.resolvedAt}>{formatUtcDate(appeal.resolvedAt, locale)}</time>
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
