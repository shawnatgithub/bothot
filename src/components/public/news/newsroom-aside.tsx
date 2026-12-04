'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { NewsListItem, PublicNewsSource } from '@/lib/news/queries';
import { NewsHotItem } from './news-card';
import { formatNewsDate } from './date-format';

/**
 * 36Kr 式右侧栏：热点榜 + 订阅源面板 + 独立声明。
 */
export function NewsroomAside({
  hot,
  sources,
}: {
  hot: NewsListItem[];
  sources: PublicNewsSource[];
}) {
  const t = useTranslations('news');
  const locale = useLocale();

  return (
    <aside className="min-w-0 space-y-8">
      <section aria-labelledby="news-hot-title" className="rounded-app border border-app-border bg-app-surface p-5">
        <h2
          id="news-hot-title"
          className="mb-2 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted"
        >
          {t('hotTitle')}
        </h2>
        {hot.length === 0 ? (
          <p role="status" className="py-4 text-sm leading-6 text-app-muted">{t('hotEmpty')}</p>
        ) : (
          <div>
            {hot.map((item, index) => (
              <NewsHotItem
                key={item.id}
                item={item}
                rank={index + 1}
                date={formatNewsDate(locale, item.publishedAt)}
              />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="news-sources-title" className="rounded-app border border-app-border bg-app-surface p-5">
        <h2
          id="news-sources-title"
          className="mb-3 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted"
        >
          {t('sourcesTitle')}
        </h2>
        <ul className="space-y-2.5">
          {sources.map((source) => {
            const label = locale === 'zh' ? source.nameZh ?? source.name : source.name;
            return (
              <li key={source.slug} className="flex min-w-0 items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium text-app-ink">{label}</span>
                <span className="shrink-0 rounded-app border border-app-border px-1.5 py-0.5 font-mono text-[0.625rem] uppercase text-app-muted">
                  {source.kind}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-xs leading-5 text-app-muted">{t('sourcesNote')}</p>
      </section>

      <p className="rounded-app border border-app-border bg-app-surface-subtle p-4 text-xs leading-5 text-app-muted">
        {t('disclaimer')}
      </p>
    </aside>
  );
}
