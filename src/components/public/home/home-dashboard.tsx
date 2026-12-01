import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type {
  LeaderboardResponseDTO,
  Locale,
  PublicFiltersDTO,
} from '@/types/api-contract';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import type { OfficialNewsView } from '@/lib/news/contracts';
import { HomeBotPreview } from './home-bot-preview';
import { HomeNewsSection } from './home-news';
import { HomeStatePanel } from './home-state-panel';
import { resolveHomeState } from './home-state';
import { getPreviewItems } from './home-view-model';

export interface HomeDashboardProps {
  locale: Locale;
  allTime: LeaderboardResponseDTO | null;
  latest: LeaderboardResponseDTO | null;
  filters: PublicFiltersDTO;
  news: OfficialNewsView;
  allTimeUnavailable: boolean;
  latestUnavailable: boolean;
  allTimeStale: boolean;
  latestStale: boolean;
  filtersUnavailable: boolean;
}

const PREVIEW_LIMIT = 3;
const BOARDS = [
  {
    key: 'all_time',
    href: '/leaderboard',
    titleKey: 'allTimeTitle',
    descriptionKey: 'allTimeDescription',
  },
  {
    key: 'new',
    href: '/new',
    titleKey: 'newTitle',
    descriptionKey: 'newDescription',
  },
  {
    key: 'trending',
    href: '/trending',
    titleKey: 'trendingTitle',
    descriptionKey: 'trendingDescription',
  },
] as const;

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      className="size-4 shrink-0 fill-none stroke-current"
    >
      <path d="M4 10h11M11 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SectionIndex({
  index,
  slug,
  label,
  className = 'text-app-muted',
}: {
  index: string;
  slug: string;
  label: string;
  className?: string;
}) {
  return (
    <p
      data-index={`${index} / ${slug}`}
      className={`font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] ${className}`}
    >
      {index} / {label}
    </p>
  );
}

function SectionHeading({
  titleId,
  index,
  slug,
  eyebrow,
  title,
  description,
  href,
  linkLabel,
}: {
  titleId: string;
  index: string;
  slug: string;
  eyebrow: string;
  title: string;
  description: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <SectionIndex index={index} slug={slug} label={eyebrow} />
        <h2 id={titleId} className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-app-ink sm:text-3xl">
          {title}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-app-muted">{description}</p>
      </div>
      <Link
        href={href}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-app px-1 text-sm font-semibold text-brand-700 hover:text-brand-800"
      >
        {linkLabel}
        <ArrowIcon />
      </Link>
    </div>
  );
}

export async function HomeDashboard({
  locale,
  allTime,
  latest,
  filters,
  news,
  allTimeUnavailable,
  latestUnavailable,
  allTimeStale,
  latestStale,
  filtersUnavailable,
}: HomeDashboardProps) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
  // 快照日期必须以 UTC 呈现：数据本身按 UTC 日切，用本地时区会显示成前一天。
  const utcDate = (iso: string) => new Intl.DateTimeFormat(
    locale === 'zh' ? 'zh-CN' : 'en-US',
    { timeZone: 'UTC', year: 'numeric', month: 'short', day: '2-digit' },
  ).format(new Date(iso));
  const topItems = getPreviewItems(allTime?.items ?? null, PREVIEW_LIMIT);
  const latestItems = getPreviewItems(latest?.items ?? null, PREVIEW_LIMIT);
  const topState = resolveHomeState({
    hasRows: topItems.length > 0,
    data: allTime,
    stale: allTimeStale,
    unavailable: allTimeUnavailable,
    labels: {
      empty: t('topEmpty'),
      unavailable: t('topUnavailable'),
      stale: allTime ? t('staleNote', { date: utcDate(allTime.updatedAtUtc) }) : '',
    },
  });
  const latestState = resolveHomeState({
    hasRows: latestItems.length > 0,
    data: latest,
    stale: latestStale,
    unavailable: latestUnavailable,
    labels: {
      empty: t('latestEmpty'),
      unavailable: t('latestUnavailable'),
      stale: latest ? t('staleNote', { date: utcDate(latest.updatedAtUtc) }) : '',
    },
  });

  return (
    <div className="min-w-0 overflow-x-clip">
      <div className="relative isolate overflow-hidden border-b border-app-border bg-app-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-60 [background-image:linear-gradient(to_right,var(--app-border)_1px,transparent_1px),linear-gradient(to_bottom,var(--app-border)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:linear-gradient(to_right,black,transparent_72%)]"
        />
        <div className="mx-auto grid max-w-6xl lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)] lg:items-center">
          <section aria-labelledby="home-hero-title" className="min-w-0 px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
            <p className="flex items-center gap-2 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
              <span aria-hidden="true" className="size-2 rounded-full bg-app-accent" />
              {t('eyebrow')}
            </p>
            <h1
              id="home-hero-title"
              className="mt-6 max-w-3xl break-words text-[clamp(2.55rem,5.5vw,4.8rem)] font-semibold leading-[0.98] tracking-[-0.055em] text-app-ink"
            >
              {t('headline')}
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-app-muted sm:text-lg sm:leading-8">
              {t('lede')}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/leaderboard"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-app bg-app-ink px-5 py-3 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700"
              >
                {t('primaryCta')}
                <ArrowIcon />
              </Link>
              <Link
                href="/square"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-app border border-app-border bg-app-surface px-5 py-3 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle"
              >
                {t('secondaryCta')}
                <ArrowIcon />
              </Link>
            </div>
            <p className="mt-7 max-w-xl border-l-2 border-app-accent pl-4 text-xs leading-5 text-app-muted">
              {t('independentNote')}
            </p>
          </section>

          <div className="min-w-0 border-t border-app-border bg-app-bg/90 px-4 py-8 sm:px-6 lg:border-l lg:border-t-0 lg:px-8 lg:py-12">
            <Image
              src="/images/automation-network.jpg"
              alt={t('heroVisualAlt')}
              width={1280}
              height={853}
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="h-auto w-full rounded-app border border-app-border object-cover"
              unoptimized
            />
          </div>
        </div>
      </div>

      <section aria-labelledby="home-boards-title" className="border-b border-app-border">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <SectionIndex index="01" slug="boards" label={t('boardsIndex')} />
              <h2 id="home-boards-title" className="mt-2 text-xl font-semibold tracking-[-0.025em] text-app-ink">{t('boardsTitle')}</h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-app-muted">{t('boardsDescription')}</p>
          </div>
          <ol data-section="boards" className="mt-6 grid border-y border-app-border md:grid-cols-3">
            {BOARDS.map((board, index) => {
              const titleId = `home-board-${board.key}-title`;
              const descriptionId = `home-board-${board.key}-description`;
              return (
                <li key={board.key} className="h-full min-w-0 border-b border-app-border last:border-b-0 md:border-b-0 md:border-l md:first:border-l-0">
                  <Link
                    href={board.href}
                    aria-labelledby={titleId}
                    aria-describedby={descriptionId}
                    className="group flex h-full min-h-32 min-w-0 items-start gap-4 px-4 py-5 transition-colors hover:bg-app-surface sm:px-5"
                  >
                    <span className="pt-1 font-mono text-[0.6875rem] text-app-muted">0{index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span id={titleId} className="block text-lg font-semibold text-app-ink">{t(board.titleKey)}</span>
                      <span id={descriptionId} className="mt-2 block text-sm leading-6 text-app-muted">{t(board.descriptionKey)}</span>
                    </span>
                    <span className="mt-1 text-app-muted transition-transform group-hover:translate-x-0.5"><ArrowIcon /></span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section aria-labelledby="home-top-title" className="border-b border-app-border">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <SectionHeading
            titleId="home-top-title"
            index="02"
            slug="top-bots"
            eyebrow={t('topTitle')}
            title={t('topTitle')}
            description={t('topDescription')}
            href="/leaderboard"
            linkLabel={t('topViewAll')}
          />
          {topState ? <HomeStatePanel {...topState} /> : null}
          {topItems.length > 0 ? (
            <div className="mt-7 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <HomeBotPreview items={topItems} locale={locale} />
            </div>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="home-latest-title" className="border-b border-app-border bg-app-surface">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <SectionHeading
            titleId="home-latest-title"
            index="03"
            slug="latest-bots"
            eyebrow={t('latestTitle')}
            title={t('latestTitle')}
            description={t('latestDescription')}
            href="/new"
            linkLabel={t('latestViewAll')}
          />
          {latestState ? <HomeStatePanel {...latestState} /> : null}
          {latestItems.length > 0 ? (
            <ol className="mt-7 border-y border-app-border">
              {latestItems.map((item, index) => (
                <li key={item.botId} className="border-b border-app-border last:border-b-0">
                  <article aria-labelledby={`home-latest-bot-${index}`} className="grid min-w-0 gap-3 px-3 py-5 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto] sm:items-center sm:gap-5 sm:px-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-app-muted">
                        {t('rankLabel')} {item.rank === null ? '—' : number.format(item.rank)}
                      </span>
                      <RiskBadge level={item.safetyLevel} />
                    </div>
                    <div className="min-w-0">
                      <h3 id={`home-latest-bot-${index}`} className="break-words text-lg font-semibold text-app-ink">
                        <Link href={`/bots/${encodeURIComponent(item.slug)}`} className="rounded hover:text-brand-700">
                          {item.name}
                        </Link>
                      </h3>
                      <p className="mt-1 break-words text-sm leading-6 text-app-muted">{item.summary}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-app-muted">
                        {item.category ? <span>{item.category.name}</span> : null}
                        {item.isSummaryMachineTranslated ? <span>{t('machineTranslated')}</span> : null}
                      </div>
                    </div>
                    <Link
                      href={`/bots/${encodeURIComponent(item.slug)}`}
                      aria-label={t('viewBot', { name: item.name })}
                      className="inline-flex min-h-11 items-center justify-end gap-2 rounded-app px-2 text-sm font-semibold text-brand-700 hover:text-brand-800"
                    >
                      <span className="hidden sm:inline">{t('viewBotShort')}</span>
                      <ArrowIcon />
                    </Link>
                  </article>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="home-categories-title" className="border-b border-app-border">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <div className="max-w-2xl">
            <SectionIndex index="04" slug="categories" label={t('categoriesIndex')} />
            <h2 id="home-categories-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-app-ink sm:text-3xl">{t('categoriesTitle')}</h2>
            <p className="mt-2 text-sm leading-6 text-app-muted">{t('categoriesDescription')}</p>
          </div>
          {filtersUnavailable ? (
            <HomeStatePanel tone="unavailable" message={t('categoriesUnavailable')} showRetry />
          ) : filters.categories.length === 0 ? (
            <HomeStatePanel tone="empty" message={t('categoriesEmpty')} showRetry />
          ) : (
            <ul data-section="categories" className="mt-7 grid min-w-0 gap-px border border-app-border bg-app-border sm:grid-cols-2 lg:grid-cols-4">
              {filters.categories.map((category) => (
                <li key={category.key} className="min-w-0 bg-app-surface">
                  <Link
                    href={`/leaderboard?category=${encodeURIComponent(category.key)}`}
                    className="group flex min-h-28 min-w-0 items-center justify-between gap-4 p-5 transition-colors hover:bg-app-accent-soft"
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-base font-semibold text-app-ink">{category.name}</span>
                      <span className="mt-1 block font-mono text-xs text-app-muted">
                        {t('categoryCount', { count: number.format(category.count) })}
                      </span>
                    </span>
                    <span className="text-app-muted transition-transform group-hover:translate-x-0.5"><ArrowIcon /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="home-news-title" className="bg-app-ink text-app-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-center lg:px-8 lg:py-14">
          <div className="min-w-0">
            <SectionIndex index="05" slug="news" label={t('newsIndex')} className="text-app-surface/60" />
            <h2 id="home-news-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">{t('newsTitle')}</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-app-surface/65">{t('newsDescription')}</p>
            <Link
              href="/news"
              className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-app-surface underline decoration-app-surface/30 underline-offset-4 transition-colors hover:decoration-app-surface"
            >
              {t('newsAll')}
            </Link>
          </div>
          <HomeNewsSection locale={locale} news={news} />
        </div>
      </section>
    </div>
  );
}
