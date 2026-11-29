'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Locale, MyBotsView } from '@/types/api-contract';

const ACTION_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app bg-app-ink px-4 py-2 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';
const SECONDARY_CLASS = 'inline-flex min-h-11 items-center justify-center rounded-app border border-app-border bg-app-surface px-4 py-2 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';

export function MyBotsAnonymous({ onSignIn }: { locale: Locale; onSignIn: () => void }) {
  const t = useTranslations('myBots');
  return (
    <section className="min-w-0 rounded-app border border-app-border bg-app-surface p-6 sm:p-8">
      <h2 className="text-xl font-semibold text-app-ink">{t('signInTitle')}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-app-muted">{t('signInBody')}</p>
      <button type="button" onClick={onSignIn} className={`mt-5 ${ACTION_CLASS}`}>{t('signIn')}</button>
    </section>
  );
}

export function MyBotsSkeleton() {
  const t = useTranslations('myBots');
  return (
    <section role="status" aria-busy="true" aria-live="polite" className="min-w-0">
      <p className="text-sm text-app-muted">{t('loading')}</p>
      <div aria-hidden="true" className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="min-h-56 animate-pulse rounded-app border border-app-border bg-app-surface-subtle motion-reduce:animate-none" />
        ))}
      </div>
    </section>
  );
}

export function MyBotsEmpty({ view, locale }: { view: MyBotsView; locale: Locale }) {
  const t = useTranslations('myBots');
  return (
    <section className="min-w-0 rounded-app border border-app-border bg-app-surface p-6 text-center sm:p-8">
      <h3 className="text-lg font-semibold text-app-ink">{t(`emptyTitle.${view}`)}</h3>
      <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-app-muted">{t(`emptyBody.${view}`)}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {view === 'created' && (
          <Link href={`/${locale}/submit`} className={ACTION_CLASS}>{t('submit')}</Link>
        )}
        {view !== 'created' && (
          <Link href={`/${locale}/square`} className={ACTION_CLASS}>{t('browseSquare')}</Link>
        )}
        {view === 'bookmarked' && (
          <Link href={`/${locale}/leaderboard`} className={SECONDARY_CLASS}>{t('viewLeaderboard')}</Link>
        )}
      </div>
    </section>
  );
}

export function MyBotsPageEmpty() {
  const t = useTranslations('myBots');
  return (
    <p role="status" className="rounded-app border border-app-border bg-app-surface p-6 text-center text-sm text-app-muted">
      {t('pageEmpty')}
    </p>
  );
}

export function MyBotsError({ action = false, onRetry }: { action?: boolean; onRetry: () => void }) {
  const t = useTranslations('myBots');
  return (
    <div role="alert" className="min-w-0 rounded-app border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-medium text-red-900 [overflow-wrap:anywhere]">
        {t(action ? 'actionUnavailable' : 'unavailable')}
      </p>
      {!action && (
        <button type="button" onClick={onRetry} className={`mt-3 ${SECONDARY_CLASS}`}>{t('retry')}</button>
      )}
    </div>
  );
}

export function DeveloperFollowNote() {
  const t = useTranslations('myBots');
  return (
    <aside className="min-w-0 rounded-app border border-app-border bg-app-surface-subtle p-4 text-sm leading-6 text-app-muted [overflow-wrap:anywhere]">
      <h3 className="font-semibold text-app-ink">{t('followsTitle')}</h3>
      <p className="mt-1">{t('followsNote')}</p>
    </aside>
  );
}
