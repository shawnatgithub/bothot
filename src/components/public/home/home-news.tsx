import { useTranslations } from 'next-intl';
import type { Locale } from '@/types/api-contract';
import type { OfficialNewsItem, OfficialNewsView } from '@/lib/news/contracts';

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="size-4 shrink-0 fill-none stroke-current"
    >
      <path d="M5 15 15 5M6 5h9v9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NewsCard({
  item,
  locale,
  sourceSummaryLabel,
  readArticleLabel,
  date,
}: {
  item: OfficialNewsItem;
  locale: Locale;
  sourceSummaryLabel: string;
  readArticleLabel: string;
  date: string;
}) {
  return (
    <article className="group flex min-w-0 flex-col border border-app-surface/15 bg-app-surface/[0.04] p-5 transition duration-200 hover:-translate-y-0.5 hover:border-app-surface/30 motion-reduce:transform-none motion-reduce:transition-none">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-app-surface/75">
        <span className="min-w-0 break-words font-medium text-app-surface/80">{item.sourceName}</span>
        <time dateTime={item.publishedAt} className="shrink-0 font-mono">{date}</time>
      </div>
      <h3 lang={item.language} className="mt-4 break-words text-lg font-semibold leading-6 tracking-[-0.015em] text-app-surface">
        {item.title}
      </h3>
      {locale === 'zh' && item.language.toLowerCase().startsWith('en') ? (
        <p className="mt-3 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-app-surface/80">
          {sourceSummaryLabel}
        </p>
      ) : null}
      <p lang={item.language} className="mt-2 break-words text-sm leading-6 text-app-surface/80">
        {item.summary}
      </p>
      <a
        href={item.articleUrl}
        target="_blank"
        rel="noopener"
        className="mt-auto inline-flex min-h-11 w-fit items-center gap-2 pt-5 text-sm font-semibold text-app-surface underline decoration-app-surface/30 underline-offset-4 transition-colors hover:decoration-app-surface"
      >
        {readArticleLabel}
        <ArrowIcon />
      </a>
    </article>
  );
}

export function HomeNewsSection({
  locale,
  news,
}: {
  locale: Locale;
  news: OfficialNewsView;
}) {
  const t = useTranslations('home');
  const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const refreshedAt = news.refreshedAt ? dateFormatter.format(new Date(news.refreshedAt)) : null;
  const items = news.items.slice(0, 6);

  if (news.status === 'unavailable') {
    return (
      <div className="border-l-2 border-app-accent pl-5">
        <p role="status" className="text-sm leading-6 text-app-surface/80">{t('newsUnavailable')}</p>
      </div>
    );
  }

  if (news.status === 'empty') {
    return (
      <div className="border-l-2 border-app-accent pl-5">
        <p role="status" className="text-sm leading-6 text-app-surface/80">{t('newsEmpty')}</p>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {news.stale && refreshedAt ? (
        <p role="status" className="mb-5 border-l-2 border-app-accent pl-4 text-sm leading-6 text-app-surface/85">
          {t('newsStale', { date: refreshedAt })}
        </p>
      ) : null}
      <ol className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => (
          <li key={item.id} className="min-w-0">
            <NewsCard
              item={item}
              locale={locale}
              sourceSummaryLabel={t('newsSourceSummary')}
              readArticleLabel={t('newsReadArticle')}
              date={dateFormatter.format(new Date(item.publishedAt))}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}
