'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { LeaderboardQuery, PublicFiltersDTO, SafetyLevelTotals } from '@/types/api-contract';
import {
  applyAuditLens,
  auditLensFromQuery,
  type AuditLens,
  type BoardRoute,
} from './board-query';

export interface BoardToolbarProps {
  board: BoardRoute;
  query: LeaderboardQuery;
  filters: PublicFiltersDTO;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  onChange: (query: LeaderboardQuery) => void;
  levelTotals?: SafetyLevelTotals;
  visibleTotal: number | null;
}

const LENS_OPTIONS: AuditLens[] = ['all', 'green', 'not_gray', 'yellow', 'gray', 'red'];

function lensCount(lens: AuditLens, totals: SafetyLevelTotals | undefined): number | null {
  if (!totals) return null;
  switch (lens) {
    case 'green': return totals.green;
    case 'yellow': return totals.yellow;
    case 'gray': return totals.gray;
    case 'red': return totals.red;
    case 'not_gray': return totals.green + totals.yellow;
    default: return null;
  }
}

/**
 * T-13 吸顶工具栏：榜单段控件（并入原 BoardTabs 语义）+ 审计结果透镜 + 筛选开关 + 计数。
 * 透镜映射到服务端参数（applyAuditLens），不在客户端假装过滤；计数来自 levelTotals。
 */
export function BoardToolbar({
  board,
  query,
  filtersOpen,
  onToggleFilters,
  onChange,
  levelTotals,
  visibleTotal,
}: BoardToolbarProps) {
  const t = useTranslations('board');
  const workbench = useTranslations('workbench');
  const number = new Intl.NumberFormat(query.locale === 'zh' ? 'zh-CN' : 'en-US');
  const lens = auditLensFromQuery(query);
  const activeFilters = [
    query.q,
    query.category,
    query.connectors?.length ? query.connectors : null,
    query.onlyLowRisk === true,
    query.hideInsufficient === true,
    query.safetyLevel,
    query.hasRoutine !== undefined,
  ].filter(Boolean).length;

  const tabs: { board: BoardRoute; label: string; href: string }[] = [
    { board: 'all_time', label: t('allTimeTitle'), href: '/leaderboard' },
    { board: 'new', label: t('newTitle'), href: '/new' },
    { board: 'trending', label: t('trendingTitle'), href: '/trending' },
  ];

  return (
    <div className="sticky top-[var(--header-height,62px)] z-30 -mx-4 min-w-0 border-b border-app-border bg-app-surface/95 px-4 py-2.5 backdrop-blur sm:mx-0 sm:rounded-app sm:border sm:px-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <nav aria-label={t('tabs')} className="flex rounded-lg bg-app-surface-subtle p-0.5">
          {tabs.map((tab) => (
            <Link
              key={tab.board}
              href={tab.href}
              aria-current={board === tab.board ? 'page' : undefined}
              className={`rounded-md px-3 py-1.5 text-[13.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
                board === tab.board ? 'bg-app-surface text-app-ink shadow-sm' : 'text-app-muted hover:text-app-ink'
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        <label className="inline-flex items-center gap-2 text-[13px] text-app-muted">
          {workbench('auditLens')}
          <select
            aria-label={workbench('auditLens')}
            value={lens}
            onChange={(event) => onChange(applyAuditLens(event.target.value as AuditLens, query))}
            className="h-8 rounded-md border border-app-border bg-app-surface px-2 text-[13px] font-semibold text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {LENS_OPTIONS.map((option) => {
              const count = lensCount(option, levelTotals);
              return (
                <option key={option} value={option}>
                  {workbench(`lens.${option}`)}{count === null ? '' : ` (${number.format(count)})`}
                </option>
              );
            })}
          </select>
        </label>

        <button
          type="button"
          onClick={onToggleFilters}
          aria-expanded={filtersOpen}
          className="inline-flex items-center gap-1.5 rounded-md border border-app-border bg-app-surface px-3 py-1.5 text-[13px] font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {t('filters')}
          <span aria-hidden="true">{filtersOpen ? '▴' : '▾'}</span>
          {activeFilters > 0 && (
            <span className="rounded-full bg-app-accent-soft px-1.5 text-[11px] font-bold text-brand-700">{activeFilters}</span>
          )}
        </button>

        <span className="ml-auto text-[13px] text-app-muted">
          {visibleTotal === null ? (
            <>
              <span aria-hidden="true">—</span>
              <span className="sr-only">{workbench('countUnavailable')}</span>
            </>
          ) : (
            <>
              <b className="font-semibold text-app-ink">{number.format(visibleTotal)}</b>
              {' '}{workbench('countSuffix')}
            </>
          )}
        </span>
      </div>
    </div>
  );
}
