'use client';

import { useTranslations } from 'next-intl';
import type { PublicFiltersDTO, SafetyLevel } from '@/types/api-contract';
import type { SquareQuery } from './square-query';

export interface SquareControlsProps {
  query: SquareQuery;
  filters: PublicFiltersDTO;
  filtersUnavailable?: boolean;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onChange: (query: SquareQuery) => void;
}

const SAFETY_LEVELS: SafetyLevel[] = ['green', 'yellow', 'gray', 'red'];

export function SquareControls({
  query,
  filters,
  filtersUnavailable = false,
  searchValue,
  onSearchChange,
  onChange,
}: SquareControlsProps) {
  const t = useTranslations('square');
  const filtered = Boolean(searchValue.trim() || query.category || query.safetyLevel || query.page !== 1);

  return (
    <section
      aria-labelledby="square-filters-heading"
      className="rounded-app border border-app-border bg-app-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="square-filters-heading" className="text-sm font-semibold text-app-ink">{t('filters')}</h2>
        {filtered && (
          <button
            type="button"
            onClick={() => onChange({ page: 1 })}
            className="min-h-11 rounded-app px-3 text-sm font-semibold text-brand-700 transition-colors hover:bg-app-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {t('clearFilters')}
          </button>
        )}
      </div>

      {filtersUnavailable && <SquareFilterWarning />}

      <form
        role="search"
        aria-label={t('filters')}
        onSubmit={(event) => {
          event.preventDefault();
          onChange({ ...query, q: searchValue.trim() || undefined, page: 1 });
        }}
        className="mt-3 grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(16rem,2fr)_minmax(12rem,1fr)_minmax(12rem,1fr)]"
      >
        <div className="min-w-0">
          <label htmlFor="square-search" className="block text-sm font-medium text-app-muted">{t('searchLabel')}</label>
          <input
            id="square-search"
            type="search"
            value={searchValue}
            maxLength={100}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('searchPlaceholder')}
            className="mt-1 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="square-category" className="block text-sm font-medium text-app-muted">{t('categoryLabel')}</label>
          <select
            id="square-category"
            value={query.category ?? ''}
            disabled={filtersUnavailable}
            onChange={(event) => onChange({
              ...query,
              category: event.target.value || undefined,
              page: 1,
            })}
            className="mt-1 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:bg-app-surface-subtle disabled:text-app-muted"
          >
            <option value="">{t('allCategories')}</option>
            {filtersUnavailable && query.category && (
              <option value={query.category}>{query.category}</option>
            )}
            {filters.categories.map((category) => (
              <option key={category.key} value={category.key}>
                {category.name} ({category.count})
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="square-safety" className="block text-sm font-medium text-app-muted">{t('safetyLabel')}</label>
          <select
            id="square-safety"
            value={query.safetyLevel ?? ''}
            onChange={(event) => onChange({
              ...query,
              safetyLevel: (event.target.value || undefined) as SafetyLevel | undefined,
              page: 1,
            })}
            className="mt-1 min-h-11 w-full rounded-app border border-app-border bg-app-surface px-3 py-2 text-sm text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            <option value="">{t('allSafetyLevels')}</option>
            {SAFETY_LEVELS.map((level) => (
              <option key={level} value={level}>{t(`riskOptions.${level}`)}</option>
            ))}
          </select>
        </div>
      </form>
    </section>
  );
}

export function SquareFilterWarning() {
  const t = useTranslations('square');
  return (
    <p role="status" className="mt-2 rounded-app border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
      {t('filtersUnavailable')}
    </p>
  );
}
