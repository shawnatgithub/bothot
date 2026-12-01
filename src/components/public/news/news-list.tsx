import { getTranslations } from 'next-intl/server';
import type { Locale } from '@/types/api-contract';
import type { OfficialNewsView } from '@/lib/news/contracts';
import { HomeStatePanel } from '@/components/public/home/home-state-panel';

/**
 * 新闻条目一律直链发布方；摘要保留来源语言，中文页只在英文来源上加一行原文摘要提示（D42）。
 */
export async function NewsList({
  locale,
  view,
}: {
  locale: Locale;
  view: OfficialNewsView;
}) {
  const t = await getTranslations({ locale, namespace: 'news' });
  const formatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });

  if (view.items.length === 0) {
    const tone = view.status === 'unavailable' ? 'unavailable' : 'empty';
    return <HomeStatePanel tone={tone} message={t(tone)} showRetry />;
  }

  return (
    <>
      {view.stale && view.refreshedAt ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-6 border-l-2 border-app-accent bg-app-accent-soft py-2 pl-4 text-sm leading-6 text-app-ink"
        >
          {t('stale', { date: formatter.format(new Date(view.refreshedAt)) })}
        </p>
      ) : null}

      <ol className="mt-6 divide-y divide-app-border border-y border-app-border">
        {view.items.map((item) => (
          <li key={item.id} className="py-6">
            <article>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                <span>{item.sourceName}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={item.publishedAt}>{formatter.format(new Date(item.publishedAt))}</time>
              </div>
              <h2 className="mt-2 text-lg font-semibold leading-7 tracking-[-0.015em] text-app-ink">
                <a
                  href={item.articleUrl}
                  target="_blank"
                  rel="noopener"
                  className="break-words hover:underline"
                >
                  {item.title}
                </a>
              </h2>
              {locale === 'zh' && item.language.toLowerCase().startsWith('en') ? (
                <p className="mt-3 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-ink-secondary">
                  {t('sourceSummary')}
                </p>
              ) : null}
              {item.summary ? (
                <p lang={item.language} className="mt-2 break-words text-sm leading-7 text-ink-secondary">
                  {item.summary}
                </p>
              ) : null}
            </article>
          </li>
        ))}
      </ol>

      <p className="mt-6 text-xs leading-6 text-ink-secondary">{t('disclaimer')}</p>
    </>
  );
}
