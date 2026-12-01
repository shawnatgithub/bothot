import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { NewsListItem, NewsListPage, PublicNewsSource } from '@/lib/news/queries';
import { NewsFlow } from './news-flow';
import { NewsHeroCard } from './news-card';
import { NewsroomAside } from './newsroom-aside';
import { NewsRetryButton } from './news-retry-button';
import { formatNewsDate } from './date-format';
import { NEWS_TABS, topicLabelKey, type NewsTopicFilter } from './topic-labels';

/**
 * 新闻站主视图（36Kr 式版式）：深色页头 + 主题 Chips + 头条大卡 +
 * 信息流 + 右侧热点榜/订阅源。全部为服务端渲染骨架，信息流内
 * 「加载更多」由客户端组件接管。
 *
 * 数据库不可用时渲染降级面板（审核建议 P0）：保留页头与导航，
 * 提供显式 Retry 按钮而不是抛 500。
 */
export async function NewsroomView({
  locale,
  topic,
  list,
  hot,
  sources,
  unavailable = false,
}: {
  locale: string;
  topic: NewsTopicFilter;
  list: NewsListPage;
  hot: NewsListItem[];
  sources: PublicNewsSource[];
  unavailable?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: 'news' });
  const [hero, ...rest] = list.items;

  return (
    <div className="min-w-0">
      <div className="border-b border-app-border bg-app-surface-subtle">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-brand-700">
            BotHot / NEWSROOM
          </p>
          <h1 className="mt-2 break-words text-3xl font-bold tracking-[-0.02em] text-app-ink sm:text-4xl">
            {t('title')}
          </h1>
          <p className="mt-3 max-w-2xl break-words text-sm leading-6 text-app-muted">
            {t('description')}
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label={t('topicAll')} className="mb-8 flex flex-wrap items-center gap-2">
          {NEWS_TABS.map((tab) => {
            const active = tab === topic;
            const label = tab === 'all' ? t('topicAll') : t(topicLabelKey(tab as Exclude<NewsTopicFilter, 'all'>));
            return (
              <Link
                key={tab}
                href={tab === 'all' ? '/news' : { pathname: '/news', query: { topic: tab } }}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-9 items-center rounded-app px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-app-ink text-app-surface'
                    : 'border border-app-border bg-app-surface text-app-muted hover:border-app-accent hover:text-app-ink'
                }`}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        {unavailable && list.items.length === 0 ? (
          <div className="rounded-app border border-dashed border-app-border bg-app-surface px-6 py-16 text-center">
            <p role="status" className="text-sm leading-6 text-app-muted">{t('unavailable')}</p>
            <div className="flex justify-center">
              <NewsRetryButton />
            </div>
          </div>
        ) : (
          <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              {hero ? (
                <NewsHeroCard item={hero} date={formatNewsDate(locale, hero.publishedAt)} />
              ) : null}
              <section aria-label={t('latestLabel')} className="mt-6 min-w-0">
                <h2 className="mb-4 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
                  {t('latestLabel')}
                </h2>
                <NewsFlow initialPage={{ ...list, items: rest }} topic={topic} suppressEmpty={Boolean(hero)} />
              </section>
            </div>
            <NewsroomAside hot={hot} sources={sources} />
          </div>
        )}
      </div>
    </div>
  );
}
