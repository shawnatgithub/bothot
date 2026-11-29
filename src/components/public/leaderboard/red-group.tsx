import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { LeaderboardItemDTO } from '@/types/api-contract';

export interface RedGroupProps {
  items: LeaderboardItemDTO[];
  total: number;
  page: number;
  pageSize: number;
  loadedCount?: number;
  hasMore: boolean;
  pending: boolean;
  blocked?: boolean;
  onLoadMore: () => void;
  renderItem: (item: LeaderboardItemDTO) => ReactNode;
}

/**
 * T-13：高风险区独立成表。语义不变——不参与排名、默认折叠、逐页追加；
 * 名次列由行组件显示“不计名次”，不生成名次。
 */
export function RedGroup({
  items,
  total,
  page,
  pageSize,
  loadedCount,
  hasMore,
  pending,
  blocked = false,
  onLoadMore,
  renderItem,
}: RedGroupProps) {
  const t = useTranslations('board');
  if (total === 0) return null;

  const remaining = Math.max(
    0,
    total - (loadedCount ?? ((page - 1) * pageSize + items.length)),
  );
  const nextCount = Math.min(pageSize, remaining);
  return (
    <section aria-labelledby="high-risk-heading" data-testid="red-group" className="mt-10 rounded-app border border-app-border border-t-2 border-t-red-200 bg-app-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="high-risk-heading" className="text-lg font-semibold text-red-800">{t('redGroup', { total })}</h2>
        <p className="text-[13px] text-app-muted">{t('redRemaining', { count: remaining })}</p>
      </div>
      <p className="mt-1 text-[13px] text-app-muted">{t('redExplanation')}</p>
      <div className="mt-4 overflow-hidden rounded-app border border-app-border">
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <tbody>{items.map(renderItem)}</tbody>
          </table>
        </div>
      </div>
      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={pending || blocked}
          className="mt-4 w-full rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? t('loading') : t('showMoreRed', { count: nextCount })}
        </button>
      )}
    </section>
  );
}
