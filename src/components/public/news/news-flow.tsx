'use client';

import { useCallback, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { NewsListItem, NewsListPage } from '@/lib/news/queries';
import { NewsCard } from './news-card';
import { formatNewsDate } from './date-format';
import type { NewsTopicFilter } from './topic-labels';

/**
 * 36Kr 式信息流：服务端渲染首屏，客户端按 (publishedAt, id)
 * keyset 游标分页加载更多。
 */
export function NewsFlow({
  initialPage,
  topic,
  suppressEmpty = false,
}: {
  initialPage: NewsListPage;
  topic: NewsTopicFilter;
  /** 头条已单独展示时，首屏仅剩游标数据不显示空态。 */
  suppressEmpty?: boolean;
}) {
  const t = useTranslations('news');
  const locale = useLocale();
  const formatDate = (iso: string) => formatNewsDate(locale, iso);
  const [items, setItems] = useState<NewsListItem[]>(initialPage.items);
  const [cursor, setCursor] = useState<string | null>(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const loadMore = useCallback(async () => {
    if (!cursor || loading) return;
    setLoading(true);
    setError(false);
    try {
      const query = new URLSearchParams({ limit: '20' });
      if (topic !== 'all') query.set('topic', topic);
      query.set('cursor', cursor);
      const response = await fetch(`/api/v1/news/articles?${query.toString()}`, {
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error('load failed');
      const page = (await response.json()) as NewsListPage;
      setItems((previous) => [...previous, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [cursor, loading, topic]);

  if (items.length === 0) {
    if (suppressEmpty && !cursor) return null;
    return (
      <div className="rounded-app border border-dashed border-app-border bg-app-surface px-6 py-16 text-center">
        <p role="status" className="text-sm leading-6 text-app-muted">{t('empty')}</p>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <ol className="min-w-0">
        {items.map((item) => (
          <li key={item.id} className="min-w-0">
            <NewsCard item={item} date={formatDate(item.publishedAt)} />
          </li>
        ))}
      </ol>
      {cursor ? (
        <div className="mt-6 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={loadMore}
            disabled={loading}
            aria-busy={loading}
            className="inline-flex min-h-11 items-center justify-center rounded-app border border-app-border bg-app-surface px-6 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle disabled:cursor-wait disabled:opacity-60"
          >
            {loading ? t('loading') : t('loadMore')}
          </button>
          {error ? (
            <p role="alert" className="text-xs text-app-muted">{t('loadError')}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
