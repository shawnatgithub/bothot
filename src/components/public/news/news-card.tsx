'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { NewsListItem } from '@/lib/news/queries';
import { trackNewsClick } from './track-news-click';
import { topicLabelKey, type NewsTopicFilter } from './topic-labels';

function TopicChip({ topic }: { topic: NewsListItem['topic'] }) {
  const t = useTranslations('news');
  return (
    <span className="inline-flex items-center rounded-app bg-app-accent-soft px-2 py-0.5 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-brand-700">
      {t(topicLabelKey(topic as Exclude<NewsTopicFilter, 'all'>))}
    </span>
  );
}

function ExternalIcon() {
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

function ArticleMeta({ item, date }: { item: NewsListItem; date: string }) {
  const locale = useLocale();
  const sourceName = locale === 'zh' ? item.sourceNameZh ?? item.sourceName : item.sourceName;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-app-muted">
      <TopicChip topic={item.topic} />
      <span className="min-w-0 break-words font-medium text-app-ink/80">{sourceName}</span>
      <time dateTime={item.publishedAt} className="shrink-0 font-mono">{date}</time>
      {locale === 'zh' && item.language.toLowerCase().startsWith('en') ? (
        <span className="shrink-0 rounded-app border border-app-border px-1.5 py-0.5 text-[0.625rem] font-medium text-app-muted">
          EN
        </span>
      ) : null}
    </div>
  );
}

function TitleBlock({ item, size }: { item: NewsListItem; size: 'hero' | 'row' }) {
  return (
    <h3
      lang={item.language}
      className={`break-words font-bold leading-snug tracking-[-0.015em] text-app-ink group-hover:text-brand-700 ${
        size === 'hero' ? 'text-xl sm:text-2xl' : 'text-base sm:text-lg'
      }`}
    >
      {item.title}
    </h3>
  );
}

function Thumb({ item, className }: { item: NewsListItem; className: string }) {
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-app border border-app-border bg-app-surface-subtle ${className}`}>
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- 外站封面图，尺寸不可控，禁用 next/image 优化
        <img
          src={item.imageUrl}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <div className="flex size-full items-center justify-center font-mono text-xs text-app-muted/60">
          BotHot
        </div>
      )}
    </div>
  );
}

/** 36Kr 式信息流卡片：横排 + 缩略图，整卡可点，外链新开。 */
export function NewsCard({ item, date }: { item: NewsListItem; date: string }) {
  const t = useTranslations('news');
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackNewsClick(item.id)}
      className="group flex min-w-0 items-start gap-4 border-b border-app-border py-5 transition-colors first:pt-0 last:border-b-0"
    >
      <div className="min-w-0 flex-1">
        <ArticleMeta item={item} date={date} />
        <div className="mt-2.5">
          <TitleBlock item={item} size="row" />
        </div>
        {item.summary ? (
          <p lang={item.language} className="mt-2 line-clamp-2 break-words text-sm leading-6 text-app-muted">
            {item.summary}
          </p>
        ) : null}
        <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">
          {t('readOriginal')}
          <ExternalIcon />
        </span>
      </div>
      <Thumb item={item} className="h-24 w-36 sm:h-28 sm:w-44" />
    </a>
  );
}

/** 头条大卡（36Kr 首屏位）。 */
export function NewsHeroCard({ item, date }: { item: NewsListItem; date: string }) {
  const t = useTranslations('news');
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackNewsClick(item.id)}
      className="group flex min-w-0 flex-col-reverse items-start gap-5 rounded-app border border-app-border bg-app-surface p-5 transition-colors hover:border-app-accent sm:flex-row sm:p-6"
    >
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-brand-700">
          {t('heroLabel')}
        </p>
        <div className="mt-3">
          <ArticleMeta item={item} date={date} />
        </div>
        <div className="mt-3">
          <TitleBlock item={item} size="hero" />
        </div>
        {item.summary ? (
          <p lang={item.language} className="mt-3 line-clamp-3 break-words text-sm leading-6 text-app-muted">
            {item.summary}
          </p>
        ) : null}
        <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
          {t('readOriginal')}
          <ExternalIcon />
        </span>
      </div>
      <Thumb item={item} className="h-40 w-full sm:h-44 sm:w-56" />
    </a>
  );
}

/** 热点榜紧凑条目。 */
export function NewsHotItem({ item, rank, date }: { item: NewsListItem; rank: number; date: string }) {
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackNewsClick(item.id)}
      className="group flex min-w-0 items-baseline gap-3 border-b border-app-border py-2.5 last:border-b-0"
    >
      <span
        aria-hidden="true"
        className={`w-6 shrink-0 text-right font-mono text-sm font-bold ${
          rank <= 3 ? 'text-brand-700' : 'text-app-muted/70'
        }`}
      >
        {rank}
      </span>
      <span lang={item.language} className="min-w-0 flex-1 break-words text-sm font-medium leading-6 text-app-ink group-hover:text-brand-700">
        {item.title}
      </span>
      <time dateTime={item.publishedAt} className="shrink-0 font-mono text-[0.625rem] text-app-muted/80">
        {date}
      </time>
    </a>
  );
}
