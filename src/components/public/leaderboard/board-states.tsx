import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { BoardErrorCode } from './board-state';

export function BoardSkeleton() {
  const t = useTranslations('board');
  return (
    <div aria-busy="true" role="status" aria-label={t('loading')} className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex min-h-48 animate-pulse flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm"
        >
          <span className="h-4 w-24 rounded bg-neutral-200" />
          <span className="h-6 w-2/3 rounded bg-neutral-200" />
          <span className="h-4 w-full rounded bg-neutral-100" />
          <span className="mt-auto h-8 w-32 rounded bg-neutral-200" />
        </div>
      ))}
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}

export function BoardEmpty({ filtered }: { filtered: boolean }) {
  const t = useTranslations('board');
  return <p className="rounded-app border border-app-border bg-app-surface p-6 text-center text-app-muted">{t(filtered ? 'emptyFiltered' : 'emptyBoard')}</p>;
}

export function BoardError({
  code,
  onRetry,
  compact = false,
}: {
  code: BoardErrorCode;
  onRetry: () => void;
  compact?: boolean;
}) {
  const t = useTranslations('board');
  return (
    <div role="alert" className={`rounded-app border border-red-200 bg-app-surface p-4 ${compact ? 'mb-4' : 'py-8 text-center'}`}>
      <p className="text-sm text-red-900">{t(`errors.${code}`)}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 rounded-md border border-app-border bg-app-surface px-3 py-1.5 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
      >
        {t('retry')}
      </button>
    </div>
  );
}

export function BoardNotice({ children }: { children: ReactNode }) {
  return <p role="status" className="mb-4 rounded-app border border-app-border bg-app-surface-subtle px-4 py-3 text-sm text-app-ink">{children}</p>;
}
