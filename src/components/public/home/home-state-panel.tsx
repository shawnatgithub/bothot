'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import type { HomeStateView } from './home-state';

const TONE_CLASS: Record<HomeStateView['tone'], string> = {
  stale: 'border-app-accent bg-app-accent-soft text-app-ink',
  empty: 'border-app-border bg-app-surface-subtle text-ink-secondary',
  unavailable: 'border-app-border bg-app-surface-subtle text-ink-secondary',
};

/**
 * 固定最小高度：状态面板与真实列表互换时不产生布局位移，Retry 走 RSC 重新取数。
 */
export function HomeStatePanel({ tone, message, showRetry }: HomeStateView) {
  const t = useTranslations('home');
  const router = useRouter();

  return (
    <div
      className={`mt-6 flex min-h-[7.5rem] flex-col justify-center gap-3 border-y px-4 py-6 text-sm leading-6 sm:flex-row sm:items-center sm:justify-between ${TONE_CLASS[tone]}`}
    >
      <p role="status" aria-live={tone === 'stale' ? 'polite' : 'off'}>
        {message}
      </p>
      {showRetry ? (
        <button
          type="button"
          data-home-retry
          onClick={() => router.refresh()}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {t('retry')}
        </button>
      ) : null}
    </div>
  );
}
