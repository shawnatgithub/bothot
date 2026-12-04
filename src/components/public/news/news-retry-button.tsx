'use client';

import { useTranslations } from 'next-intl';

/** 数据降级时的重试按钮（审核建议 P0）：触发整页重新渲染。 */
export function NewsRetryButton() {
  const t = useTranslations('news');
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="mt-4 inline-flex min-h-11 items-center rounded-app border border-app-border bg-app-surface px-5 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle"
    >
      {t('retry')}
    </button>
  );
}
