import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import type { PublicClientErrorCode } from '@/lib/public-api/client';
import { AppealPanel } from './appeal-panel';
import { CitationList } from './citation-list';
import { InstallLink } from './install-link';
import { SafetyCard } from './safety-card';
import { ShareButton } from './share-button';
import { formatUtcDate } from './format';

interface DetailContentProps {
  detail: BotDetailDTO;
  locale: Locale;
  sessionStatus: 'loading' | 'authenticated' | 'unauthenticated';
  votePending: boolean;
  bookmarkPending: boolean;
  interactionPending: boolean;
  interactionError: PublicClientErrorCode | null;
  personalizationError: PublicClientErrorCode | null;
  onVote: () => void;
  onBookmark: () => void;
  onRetryPersonalization: () => void;
  onLogin: () => void;
}

export function DetailContent({
  detail,
  locale,
  sessionStatus,
  votePending,
  bookmarkPending,
  interactionPending,
  interactionError,
  personalizationError,
  onVote,
  onBookmark,
  onRetryPersonalization,
  onLogin,
}: DetailContentProps) {
  const t = useTranslations();
  const controlsDisabled = sessionStatus === 'loading' || interactionPending;
  const archived = detail.status === 'archived';

  return (
    <section data-testid="detail-root" aria-labelledby="bot-detail-title" className="mx-auto min-w-0 max-w-5xl px-4 py-8">
      {archived && (
        <section aria-labelledby="archived-title" className="rounded border border-neutral-300 bg-neutral-50 p-4">
          <p id="archived-title" className="font-semibold">{t('detail.archived.title')}</p>
          <p className="mt-1 text-sm">
            {t('detail.archived.description', {
              date: detail.archivedAt ? formatUtcDate(detail.archivedAt, locale) : '—',
            })}
          </p>
        </section>
      )}
      {detail.safetyCard.safetyLevel === 'red' && (
        <p role="alert" className="mt-4 rounded bg-red-50 p-4 font-medium text-red-900">
          {t('detail.highRiskBanner')}
        </p>
      )}

      <header className="mt-6">
        <nav aria-label={t('detail.categories')} className="text-sm text-neutral-600">
          <Link href={`/${locale}/leaderboard`} className="underline">{t('nav.allTime')}</Link>
          {' / '}
          <span className="break-all">{detail.name}</span>
        </nav>
        <h1 id="bot-detail-title" className="mt-3 break-all text-3xl font-bold">{detail.name}</h1>
        <p className="mt-2 break-all text-sm text-neutral-600">
          {t('detail.author')}: {detail.authorHandle ? `@${detail.authorHandle}` : t('detail.unknownAuthor')}
        </p>
        {detail.categories.length > 0 && (
          <p className="mt-2 break-all text-sm">
            <span className="font-medium">{t('detail.categories')}: </span>
            {detail.categories.map((category) => category.name).join(' · ')}
          </p>
        )}
      </header>

      <section aria-labelledby="rankings-title" className="mt-6">
        <h2 id="rankings-title" className="text-lg font-semibold">{t('detail.rankings.title')}</h2>
        <dl data-testid="rankings" className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div><dt>{t('detail.rankings.allTime')}</dt><dd>{detail.rankings.allTime ?? t('detail.rankings.notRanked')}</dd></div>
          <div><dt>{t('detail.rankings.new')}</dt><dd>{detail.rankings.new ?? t('detail.rankings.notRanked')}</dd></div>
          <div><dt>{t('detail.rankings.trending')}</dt><dd>{detail.rankings.trending ?? t('detail.rankings.notRanked')}</dd></div>
          <div><dt>{t('detail.rankings.bestHistoricalRank')}</dt><dd>{detail.rankings.bestHistoricalRank ?? '—'}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="summary-title" className="mt-6">
        <h2 id="summary-title" className="text-lg font-semibold">{t('detail.summaryTitle')}</h2>
        <p data-testid="summary" className="mt-2 break-all">{detail.summary}</p>
        {detail.isSummaryMachineTranslated && (
          <span data-testid="mt-label" className="mt-2 inline-block rounded bg-neutral-100 px-2 py-1 text-xs">
            {t('detail.machineTranslated')}
          </span>
        )}
      </section>

      <div aria-busy={interactionPending} className="mt-6 flex flex-wrap items-start gap-3">
        {!archived && (
          <InstallLink
            botId={detail.id}
            officialUrl={detail.officialUrl}
            locale={locale}
            rankPosition={detail.rankings.allTime}
          />
        )}
        <button
          data-testid="vote-button"
          type="button"
          onClick={onVote}
          disabled={archived || controlsDisabled}
          aria-pressed={detail.userUpvoted}
          aria-busy={votePending}
          className="min-h-11 rounded border border-neutral-300 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t(detail.userUpvoted ? 'detail.actions.unvote' : 'detail.actions.vote')}
        </button>
        <span data-testid="vote-count" aria-live="polite" className="min-h-11 py-3">{detail.rawUpvotes}</span>
        <button
          data-testid="bookmark-button"
          type="button"
          onClick={onBookmark}
          disabled={archived || controlsDisabled}
          aria-pressed={detail.userBookmarked}
          aria-busy={bookmarkPending}
          className="min-h-11 rounded border border-neutral-300 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t(detail.userBookmarked ? 'detail.actions.unbookmark' : 'detail.actions.bookmark')}
        </button>
        <ShareButton
          name={detail.name}
          summary={detail.summary}
          locale={locale}
          slug={detail.slug}
        />
      </div>
      {archived && <p className="mt-2 text-sm text-neutral-600">{t('detail.archived.interactions')}</p>}
      {interactionPending && <p role="status" className="mt-2 text-sm">{t('detail.interactionPending')}</p>}
      {interactionError && (
        <p data-testid="interaction-error" role="alert" className="mt-2 text-sm text-red-700">
          {t(`detail.errors.${interactionError}`)}
        </p>
      )}

      {personalizationError && (
        <div data-testid="personalization-warning" role="status" className="mt-4 rounded bg-amber-50 p-3 text-sm">
          <p>{t('detail.personalizationWarning')}</p>
          <button
            type="button"
            onClick={onRetryPersonalization}
            className="mt-2 min-h-11 font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {t('detail.retry')}
          </button>
        </div>
      )}

      <SafetyCard
        safetyCard={detail.safetyCard}
        locale={locale}
        activeAppeal={detail.appeals.activeAppeal}
      >
        <AppealPanel
          appeals={detail.appeals}
          safetyLevel={detail.safetyCard.safetyLevel}
          locale={locale}
          slug={detail.slug}
          hasRuleHits={detail.safetyCard.ruleHits.length > 0}
          onLogin={onLogin}
        />
      </SafetyCard>
      <CitationList citations={detail.citations} locale={locale} />
    </section>
  );
}
