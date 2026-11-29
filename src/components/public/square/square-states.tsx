'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';

export { SquareFilterWarning } from './square-controls';

export function SquareSkeleton() {
  const t = useTranslations('square');
  return (
    <div aria-busy="true" role="status" aria-label={t('loading')} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="h-64 rounded-app border border-app-border bg-app-surface-subtle motion-safe:animate-pulse"
        />
      ))}
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}

export function SquareEmpty({
  filtered,
  onClear,
}: {
  filtered: boolean;
  onClear: () => void;
}) {
  const t = useTranslations('square');
  return (
    <div className="rounded-app border border-app-border bg-app-surface p-6 text-center">
      <p className="text-app-muted">{t(filtered ? 'emptyFiltered' : 'empty')}</p>
      {filtered && (
        <button
          type="button"
          onClick={onClear}
          className="mt-3 min-h-11 rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {t('clearFilters')}
        </button>
      )}
    </div>
  );
}

export function SquareError({
  onRetry,
  personalization = false,
  compact = false,
}: {
  onRetry: () => void;
  personalization?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations('square');
  return (
    <div
      role="alert"
      className={`rounded-app border border-red-200 bg-app-surface p-4 ${compact ? 'mb-4' : 'py-8 text-center'}`}
    >
      <p className="text-sm text-red-900">{t(personalization ? 'personalizationError' : 'unavailable')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 min-h-11 rounded-app border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
      >
        {t(personalization ? 'retryPersonalization' : 'retry')}
      </button>
    </div>
  );
}

export function SquareNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="mb-4 rounded-app border border-app-border bg-app-surface-subtle px-4 py-3 text-sm text-app-ink">
      {children}
    </p>
  );
}
