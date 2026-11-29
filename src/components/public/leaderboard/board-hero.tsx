import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { LeaderboardResponseDTO, Locale, PublicFiltersDTO, SafetyLevel } from '@/types/api-contract';

export interface BoardHeroProps {
  locale: Locale;
  board: 'all_time' | 'new' | 'trending';
  category: string | null;
  data: Pick<LeaderboardResponseDTO, 'snapshotDate' | 'revision' | 'levelTotals' | 'total' | 'collapsedRedTotal' | 'trendingMode'> | null;
  filters: PublicFiltersDTO;
}

const LEVEL_COLORS: Record<SafetyLevel, string> = {
  green: 'bg-risk-green',
  yellow: 'bg-risk-yellow',
  gray: 'bg-risk-gray',
  red: 'bg-risk-red',
};

const LEVEL_ORDER: SafetyLevel[] = ['green', 'yellow', 'gray', 'red'];

function formatNumber(value: number, locale: Locale): string {
  return value.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function Count({
  value,
  locale,
  unavailableLabel,
}: {
  value: number | null;
  locale: Locale;
  unavailableLabel: string;
}) {
  if (value === null) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">{unavailableLabel}</span>
      </>
    );
  }
  return <>{formatNumber(value, locale)}</>;
}

function formatPercent(value: number, total: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(total > 0 ? value / total : 0);
}

/**
 * T-10 浅色证据工作台首屏：左侧保留标题、导语与分类，右侧展示真实审计分布。
 * 纯展示组件；`data` 缺失（SSR 首屏失败）时不显示任何编造的数量。
 */
export async function BoardHero({ locale, board, category, data, filters }: BoardHeroProps) {
  const [workbench, boardT, nav, badges, home] = await Promise.all([
    getTranslations({ locale, namespace: 'workbench' }),
    getTranslations({ locale, namespace: 'board' }),
    getTranslations({ locale, namespace: 'nav' }),
    getTranslations({ locale, namespace: 'badges' }),
    getTranslations({ locale, namespace: 'home' }),
  ]);

  const red = data && isCount(data.collapsedRedTotal) ? data.collapsedRedTotal : null;
  const listedCandidate = data && isCount(data.total) && red !== null
    ? data.total + red
    : null;
  const listed = listedCandidate !== null && Number.isFinite(listedCandidate)
    ? listedCandidate
    : null;
  const levelTotals = data && LEVEL_ORDER.every((level) => isCount(data.levelTotals?.[level]))
    ? data.levelTotals
    : null;
  const showDistribution = data !== null
    && levelTotals !== null
    && !(board === 'trending' && data.trendingMode === 'closed');
  const distributionTotal = levelTotals === null
    ? 0
    : LEVEL_ORDER.reduce((sum, level) => sum + levelTotals[level], 0);

  const title = board === 'all_time' ? boardT('allTimeTitle') : board === 'new' ? boardT('newTitle') : boardT('trendingTitle');
  const boardPath = `/${locale}${board === 'all_time' ? '/leaderboard' : `/${board}`}`;
  const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <section aria-labelledby="board-hero-title" className="border-b border-app-border bg-app-surface">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <nav aria-label="breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-app-muted">
          <Link
            href={`/${locale}`}
            className="rounded transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {nav('brand')}
          </Link>
          <span aria-hidden="true">›</span>
          <Link
            href={boardPath}
            className="rounded transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {workbench('breadcrumbHub')}
          </Link>
          <span aria-hidden="true">›</span>
          <span aria-current="page" className="font-medium text-app-ink">{title}</span>
        </nav>

        <div className="mt-6 grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)] lg:items-start lg:gap-10">
          <div className="min-w-0">
            {data && (
              <p className="inline-flex items-center gap-2 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-app-muted">
                <span aria-hidden="true" className="inline-block size-1.5 rounded-full bg-app-accent" />
                {workbench('eyebrow', { date: dateFormatter.format(new Date(`${data.snapshotDate}T00:00:00.000Z`)), revision: data.revision })}
              </p>
            )}

            <h1 id="board-hero-title" className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-app-ink sm:text-4xl">
              {title}
            </h1>

            {data && listed !== null && red !== null && (
              <p className="mt-3 max-w-2xl text-[15px] leading-7 text-app-muted">
                {workbench('lede', { listed, red })}
              </p>
            )}

            {data && (
              <dl className="mt-6 hidden grid-cols-2 gap-x-6 gap-y-3 border-t border-app-border pt-4 text-sm sm:grid">
                <div>
                  <dt className="text-xs text-app-muted">{workbench('stat.listed')}</dt>
                  <dd className="mt-0.5 text-lg font-semibold text-app-ink">
                    <Count value={listed} locale={locale} unavailableLabel={workbench('countUnavailable')} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-app-muted">{workbench('stat.highRisk')}</dt>
                  <dd className="mt-0.5 text-lg font-semibold text-red-700">
                    <Count value={red} locale={locale} unavailableLabel={workbench('countUnavailable')} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-app-muted">{workbench('stat.medium')}</dt>
                  <dd className="mt-0.5 text-lg font-semibold text-app-ink">
                    <Count value={levelTotals?.yellow ?? null} locale={locale} unavailableLabel={workbench('countUnavailable')} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-app-muted">{workbench('stat.snapshot')}</dt>
                  <dd className="mt-0.5 text-lg font-semibold text-app-ink">
                    {dateFormatter.format(new Date(`${data.snapshotDate}T00:00:00.000Z`))}
                  </dd>
                </div>
              </dl>
            )}

            <div className="mt-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-muted">
                {workbench('browseByCategory')}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {filters.categories.map((cat) => {
                  const active = category === cat.key;
                  return (
                    <Link
                      key={cat.key}
                      href={active ? boardPath : `${boardPath}?category=${encodeURIComponent(cat.key)}`}
                      aria-current={active ? 'true' : undefined}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
                        active
                          ? 'border-app-accent bg-app-accent-soft text-brand-700'
                          : 'border-app-border bg-app-surface text-app-muted hover:border-app-accent hover:text-app-ink'
                      }`}
                    >
                      {cat.name}
                      <span className={`text-[11px] font-semibold ${active ? 'text-brand-700' : 'text-app-muted'}`}>
                        <Count
                          value={isCount(cat.count) ? cat.count : null}
                          locale={locale}
                          unavailableLabel={workbench('countUnavailable')}
                        />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>

          {showDistribution && levelTotals && (
            <aside aria-labelledby="board-audit-title" className="min-w-0 rounded-app border border-app-border bg-app-surface-subtle p-5 sm:p-6">
              <h2 id="board-audit-title" className="text-sm font-semibold text-app-ink">{home('riskResultsTitle')}</h2>
              <div
                role="img"
                aria-label={workbench('distributionLabel')}
                className="mt-6 flex h-3.5 overflow-hidden rounded-full bg-app-border"
              >
                {LEVEL_ORDER.map((level) => {
                  const value = levelTotals[level];
                  return value > 0 ? (
                    <span key={level} aria-hidden="true" className={LEVEL_COLORS[level]} style={{ width: `${(value / distributionTotal) * 100}%` }} />
                  ) : null;
                })}
              </div>
              <ul className="mt-4 divide-y divide-app-border">
                {LEVEL_ORDER.map((level) => (
                  <li key={level} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                    <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-app-ink">
                      <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-sm ${LEVEL_COLORS[level]}`} />
                      {badges(level)}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-app-muted">
                      <b className="font-semibold text-app-ink">{formatNumber(levelTotals[level], locale)}</b>
                      {' · '}{formatPercent(levelTotals[level], distributionTotal, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}
