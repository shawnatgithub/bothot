'use client';

import { useTranslations } from 'next-intl';
import type { LeaderboardQuery, PublicFiltersDTO } from '@/types/api-contract';

export interface BoardControlsProps {
  query: LeaderboardQuery;
  filters: PublicFiltersDTO;
  filtersUnavailable?: boolean;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onChange: (query: LeaderboardQuery) => void;
}

/**
 * T-13：筛选收进折叠面板。连接器在快照内计数为 0 时置灰并说明原因，
 * 不再呈现“点进去必然为空”的死筛选。
 */
export function BoardControls({
  query,
  filters,
  filtersUnavailable = false,
  searchValue,
  onSearchChange,
  onChange,
}: BoardControlsProps) {
  const t = useTranslations('board');
  const workbench = useTranslations('workbench');
  const selectedConnectors = query.connectors ?? [];
  const activeCategory = filters.categories.find((category) => category.key === query.category);

  const toggleConnector = (key: string) => {
    const exists = selectedConnectors.includes(key);
    if (!exists && selectedConnectors.length >= 20) return;
    onChange({
      ...query,
      connectors: exists
        ? selectedConnectors.filter((connector) => connector !== key)
        : [...selectedConnectors, key].sort(),
      page: 1,
      redPage: 1,
    });
  };

  return (
    <section aria-labelledby="board-filters-heading" className="mt-4 rounded-app border border-app-border bg-app-surface-subtle p-4">
      <h2 id="board-filters-heading" className="text-sm font-semibold text-app-ink">{t('filters')}</h2>
      {filtersUnavailable && (
        <p role="status" className="mt-2 text-sm text-yellow-900">{t('filtersUnavailable')}</p>
      )}

      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(16rem,2fr)_minmax(12rem,1fr)_minmax(12rem,1fr)]">
        <div>
          <label htmlFor="board-search" className="block text-sm font-medium text-app-muted">{t('searchLabel')}</label>
          <input
            id="board-search"
            type="search"
            value={searchValue}
            maxLength={100}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('searchPlaceholder')}
            className="mt-1 w-full rounded-md border border-app-border bg-app-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          />
        </div>
        <div>
          <label htmlFor="board-category" className="block text-sm font-medium text-app-muted">{t('categories')}</label>
          <select
            id="board-category"
            value={query.category ?? ''}
            onChange={(event) => onChange({
              ...query,
              category: event.target.value || undefined,
              page: 1,
              redPage: 1,
            })}
            className="mt-1 w-full rounded-md border border-app-border bg-app-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            <option value="">{t('allCategories')}</option>
            {filters.categories.map((category) => (
              <option key={category.key} value={category.key}>{category.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="board-routine" className="block text-sm font-medium text-app-muted">{t('routine')}</label>
          <select
            id="board-routine"
            value={query.hasRoutine === undefined ? 'any' : String(query.hasRoutine)}
            onChange={(event) => onChange({
              ...query,
              hasRoutine: event.target.value === 'any' ? undefined : event.target.value === 'true',
              page: 1,
              redPage: 1,
            })}
            className="mt-1 w-full rounded-md border border-app-border bg-app-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            <option value="any">{t('routineAny')}</option>
            <option value="true">{t('routineYes')}</option>
            <option value="false">{t('routineNo')}</option>
          </select>
        </div>
      </div>

      <fieldset className="mt-4" disabled={filters.connectors.every((connector) => connector.count === 0)}>
        <legend className="text-sm font-medium text-app-muted">{t('connectors')}</legend>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {filters.connectors.map((connector) => {
            const checked = selectedConnectors.includes(connector.key);
            const dead = connector.count === 0;
            return (
              <label
                key={connector.key}
                className={`inline-flex items-center gap-2 text-sm ${dead ? 'text-app-muted/60' : 'text-app-muted'}`}
                title={dead ? workbench('connectorEmptyReason', { count: 0 }) : undefined}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={dead || (!checked && selectedConnectors.length >= 20)}
                  onChange={() => toggleConnector(connector.key)}
                  className="rounded border-app-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
                />
                {connector.name}
                <span className="text-[11px] text-app-muted">{connector.count}</span>
              </label>
            );
          })}
        </div>
        {filters.connectors.every((connector) => connector.count === 0) && (
          <p className="mt-2 text-xs leading-5 text-app-muted">{workbench('connectorsEmptyNote')}</p>
        )}
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-2 text-sm text-app-muted">
          <input
            type="checkbox"
            checked={query.onlyLowRisk === true}
            onChange={(event) => onChange({ ...query, onlyLowRisk: event.target.checked, safetyLevel: undefined, page: 1, redPage: 1 })}
            className="rounded border-app-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          />
          {t('onlyLowRisk')}
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-app-muted">
          <input
            type="checkbox"
            checked={query.hideInsufficient === true}
            onChange={(event) => onChange({ ...query, hideInsufficient: event.target.checked, safetyLevel: undefined, page: 1, redPage: 1 })}
            className="rounded border-app-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          />
          {t('hideInsufficient')}
        </label>
        <button
          type="button"
          onClick={() => onChange({
            board: query.board,
            locale: query.locale,
            page: 1,
            redPage: 1,
            pageSize: 50,
          })}
          className="rounded-md border border-app-border bg-app-surface px-3 py-1.5 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {t('clearFilters')}
        </button>
      </div>

      {activeCategory && (
        <p className="mt-3 text-xs text-app-muted">
          {workbench('activeCategoryNote', { name: activeCategory.name, count: activeCategory.count })}
        </p>
      )}
    </section>
  );
}
