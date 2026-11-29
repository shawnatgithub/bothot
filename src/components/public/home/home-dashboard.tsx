import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type {
  LeaderboardResponseDTO,
  Locale,
  PublicFiltersDTO,
  SafetyLevel,
} from '@/types/api-contract';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import type { OfficialNewsView } from '@/lib/news/contracts';
import { HomeBotPreview } from './home-bot-preview';
import { HomeNewsSection } from './home-news';
import { buildSnapshotSummary, getPreviewItems } from './home-view-model';

export interface HomeDashboardProps {
  locale: Locale;
  allTime: LeaderboardResponseDTO | null;
  latest: LeaderboardResponseDTO | null;
  filters: PublicFiltersDTO;
  news: OfficialNewsView;
  allTimeUnavailable: boolean;
  latestUnavailable: boolean;
  filtersUnavailable: boolean;
}

const PREVIEW_LIMIT = 3;
const LEVEL_ORDER: SafetyLevel[] = ['green', 'yellow', 'gray', 'red'];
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

function SectionHeading({
  titleId,
  title,
  description,
  href,
  linkLabel,
}: {
  titleId: string;
  title: string;
  description: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 id={titleId} className="text-2xl font-semibold tracking-[-0.025em] text-app-ink sm:text-3xl">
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

function UnavailableState({ children }: { children: string }) {
  return (
    <div className="mt-6 border-y border-app-border bg-app-surface-subtle px-4 py-7 text-sm leading-6 text-app-muted">
      <p role="status">{children}</p>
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
  filtersUnavailable,
}: HomeDashboardProps) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
  const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const summary = buildSnapshotSummary(allTime);
  const snapshotUnavailable = allTimeUnavailable || allTime === null;
  const topItems = getPreviewItems(allTime?.items ?? null, PREVIEW_LIMIT);
  const latestItems = getPreviewItems(latest?.items ?? null, PREVIEW_LIMIT);
  const newBoardUnavailable = latestUnavailable || latest === null;

  return (
    <div className="min-w-0 overflow-x-clip">
      <div className="relative isolate overflow-hidden border-b border-app-border bg-app-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-60 [background-image:linear-gradient(to_right,var(--app-border)_1px,transparent_1px),linear-gradient(to_bottom,var(--app-border)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:linear-gradient(to_right,black,transparent_72%)]"
        />
        <div className="mx-auto grid max-w-6xl lg:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)]">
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

          <aside
            aria-labelledby="home-snapshot-title"
            className="min-w-0 border-t border-app-border bg-app-bg/90 px-4 py-8 sm:px-6 lg:border-l lg:border-t-0 lg:px-8 lg:py-12"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="home-snapshot-title" className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-app-muted">
                {t('snapshotTitle')}
              </h2>
              <span aria-hidden="true" className="font-mono text-[0.6875rem] text-app-muted">{t('snapshotIndex')}</span>
            </div>

            {summary ? (
              <>
                <p className="mt-7 text-xs font-medium uppercase tracking-[0.12em] text-app-muted">{t('listedLabel')}</p>
                <p className="mt-1 font-sans text-6xl font-semibold leading-none tracking-[-0.055em] text-app-ink sm:text-7xl">
                  {number.format(summary.listedTotal)}
                </p>
                <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-app-border py-4 text-sm">
                  <div>
                    <dt className="text-xs text-app-muted">{t('snapshotDateLabel')}</dt>
                    <dd className="mt-1 font-medium text-app-ink">
                      {dateFormatter.format(new Date(`${summary.snapshotDate}T00:00:00.000Z`))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-app-muted">{t('revisionLabel')}</dt>
                    <dd className="mt-1 font-mono font-medium text-app-ink">{number.format(summary.revision)}</dd>
                  </div>
                </dl>
                <h3 className="mt-6 text-sm font-semibold text-app-ink">{t('riskResultsTitle')}</h3>
                <dl className="mt-3 space-y-2">
                  {LEVEL_ORDER.map((level) => (
                    <div key={level} className="flex min-w-0 items-center justify-between gap-3 rounded-app bg-app-surface px-3 py-2.5">
                      <dt><RiskBadge level={level} /></dt>
                      <dd className="shrink-0 font-mono text-sm font-semibold text-app-ink">
                        {number.format(summary.levelTotals[level])}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <div className="mt-7 border-y border-app-border py-7">
                <p role="status" className="text-sm leading-6 text-app-muted">{t('snapshotUnavailable')}</p>
              </div>
            )}
          </aside>
        </div>
      </div>

      <section aria-labelledby="home-boards-title" className="border-b border-app-border">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">{t('boardsIndex')}</p>
              <h2 id="home-boards-title" className="mt-2 text-xl font-semibold tracking-[-0.025em] text-app-ink">{t('boardsTitle')}</h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-app-muted">{t('boardsDescription')}</p>
          </div>
          <ol className="mt-6 grid border-y border-app-border md:grid-cols-3">
            {BOARDS.map((board, index) => {
              const titleId = `home-board-${board.key}-title`;
              const descriptionId = `home-board-${board.key}-description`;
              return (
                <li key={board.key} className="min-w-0 border-b border-app-border last:border-b-0 md:border-b-0 md:border-l md:first:border-l-0">
                  <Link
                    href={board.href}
                    aria-labelledby={titleId}
                    aria-describedby={descriptionId}
                    className="group flex min-h-32 min-w-0 items-start gap-4 px-4 py-5 transition-colors hover:bg-app-surface sm:px-5"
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
            title={t('topTitle')}
            description={t('topDescription')}
            href="/leaderboard"
            linkLabel={t('topViewAll')}
          />
          {snapshotUnavailable ? (
            <UnavailableState>{t('topUnavailable')}</UnavailableState>
          ) : topItems.length === 0 ? (
            <div className="mt-6 border-y border-app-border bg-app-surface px-4 py-8 text-sm text-app-muted">
              <p>{t('topEmpty')}</p>
            </div>
          ) : (
            <div className="mt-7 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <HomeBotPreview items={topItems} locale={locale} />
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="home-latest-title" className="border-b border-app-border bg-app-surface">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <SectionHeading
            titleId="home-latest-title"
            title={t('latestTitle')}
            description={t('latestDescription')}
            href="/new"
            linkLabel={t('latestViewAll')}
          />
          {newBoardUnavailable ? (
            <UnavailableState>{t('latestUnavailable')}</UnavailableState>
          ) : latestItems.length === 0 ? (
            <div className="mt-6 border-y border-app-border px-4 py-8 text-sm text-app-muted">
              <p>{t('latestEmpty')}</p>
            </div>
          ) : (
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
          )}
        </div>
      </section>

      <section aria-labelledby="home-categories-title" className="border-b border-app-border">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <div className="max-w-2xl">
            <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">{t('categoriesIndex')}</p>
            <h2 id="home-categories-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-app-ink sm:text-3xl">{t('categoriesTitle')}</h2>
            <p className="mt-2 text-sm leading-6 text-app-muted">{t('categoriesDescription')}</p>
          </div>
          {filtersUnavailable ? (
            <UnavailableState>{t('categoriesUnavailable')}</UnavailableState>
          ) : filters.categories.length === 0 ? (
            <div className="mt-6 border-y border-app-border bg-app-surface px-4 py-8 text-sm text-app-muted">
              <p>{t('categoriesEmpty')}</p>
            </div>
          ) : (
            <ul className="mt-7 grid border-l border-t border-app-border sm:grid-cols-2 lg:grid-cols-3">
              {filters.categories.map((category) => (
                <li key={category.key} className="min-w-0 border-b border-r border-app-border">
                  <Link
                    href={`/leaderboard?category=${encodeURIComponent(category.key)}`}
                    className="group flex min-h-28 min-w-0 items-center justify-between gap-4 bg-app-surface p-5 transition-colors hover:bg-app-accent-soft"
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
            <p className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-surface/60">{t('newsIndex')}</p>
            <h2 id="home-news-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">{t('newsTitle')}</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-app-surface/65">{t('newsDescription')}</p>
            <Link
              href="/news"
              className="mt-5 inline-flex min-h-11 items-center rounded-app border border-app-surface/30 px-4 text-sm font-semibold text-app-surface transition-colors hover:border-app-surface"
            >
              {t('newsViewAll')}
            </Link>
          </div>
          <HomeNewsSection locale={locale} news={news} />
        </div>
      </section>
    </div>
  );
}
