'use client';

import { useTranslations } from 'next-intl';
import type { LeaderboardItemDTO, Locale } from '@/types/api-contract';

export type TrendingMode = 'closed' | 'simple' | 'formal';

export function trendingItemText(input: {
  item: LeaderboardItemDTO;
  mode: TrendingMode;
  locale: Locale;
  simpleLabel: (count: number) => string;
  unavailableLabel: string;
}): string | null {
  if (input.mode === 'closed') return null;
  if (input.mode === 'simple') {
    return input.item.newCitations7d === undefined
      ? input.unavailableLabel
      : input.simpleLabel(input.item.newCitations7d);
  }
  if (input.item.weeklyGrowthRate === undefined || input.item.weeklyGrowthRate === null) {
    return input.unavailableLabel;
  }
  const formatted = new Intl.NumberFormat(input.locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(input.item.weeklyGrowthRate);
  return input.item.weeklyGrowthRate > 0 ? `+${formatted}` : formatted;
}

export function TrendingModePanel({ mode, locale, title, description, emptyText, submitHref, submitLabel }: {
  mode: TrendingMode;
  locale: Locale;
  title: string;
  description: string;
  emptyText?: string;
  submitHref?: string;
  submitLabel?: string;
}) {
  return (
    <section
      className="rounded-xl border border-neutral-200 bg-neutral-50 p-5"
      data-trending-mode={mode}
    >
      <h2 className="text-xl font-semibold" lang={locale}>{title}</h2>
      <p className="mt-2 text-sm leading-6 text-neutral-600">{description}</p>
      {mode === 'closed' && emptyText ? (
        <p className="mt-3 text-sm text-neutral-700">{emptyText}</p>
      ) : null}
      {mode === 'closed' && submitHref && submitLabel ? (
        <a
          className="mt-4 inline-flex font-medium underline focus-visible:outline-2 focus-visible:outline-offset-4"
          href={submitHref}
        >
          {submitLabel}
        </a>
      ) : null}
    </section>
  );
}

export function TrendingItemMeta({ item, mode, locale }: {
  item: LeaderboardItemDTO;
  mode: TrendingMode;
  locale: Locale;
}) {
  const t = useTranslations('trending');
  const text = trendingItemText({
    item,
    mode,
    locale,
    simpleLabel: (count) => t('itemNewCitations', { count }),
    unavailableLabel: t('itemUnavailable'),
  });
  if (text === null) return null;
  return <p className="mt-1 text-sm font-medium text-neutral-700" data-trending-metric={mode}>{text}</p>;
}
