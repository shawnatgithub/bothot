import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardDto, botItem } from '../../e2e/fixtures/leaderboard';
import { newsItem } from '../../fixtures/news';

const boundary = vi.hoisted(() => ({
  filters: vi.fn(),
  preview: vi.fn(),
  news: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/public-api/filters', () => ({ getPublicFilters: boundary.filters }));
vi.mock('@/lib/public-api/leaderboard-preview', () => ({
  getLeaderboardPreview: boundary.preview,
}));
vi.mock('@/lib/news', () => ({ getOfficialNews: boundary.news }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('@/components/public/leaderboard/board-page', () => ({
  generateBoardMetadata: vi.fn(),
  LeaderboardPage: vi.fn(() => null),
}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace, locale }: { namespace: string; locale: string }) => (
    key: string,
  ) => `${namespace}:${key}:${locale}`,
}));

import HomePage, { generateMetadata } from '@/app/[locale]/page';
import { HomeDashboard } from '@/components/public/home/home-dashboard';
import { HomeJsonLd } from '@/components/public/structured-data';

interface DashboardProps {
  allTime: unknown;
  latest: unknown;
  filters: unknown;
  news: unknown;
  allTimeUnavailable: boolean;
  latestUnavailable: boolean;
  allTimeStale: boolean;
  latestStale: boolean;
  filtersUnavailable: boolean;
}

const allTime = boardDto({
  items: [botItem('returned-ninth', 9), botItem('returned-second', 2)],
  total: 39,
  collapsedRedTotal: 4,
  levelTotals: { green: 20, yellow: 10, gray: 9, red: 4 },
});
const latest = boardDto({
  boardType: 'new',
  items: [botItem('latest-b', 2), botItem('latest-a', 1)],
  total: 2,
  collapsedRedTotal: 0,
  levelTotals: { green: 2, yellow: 0, gray: 0, red: 0 },
});
const filters = {
  connectors: [],
  categories: [
    { key: 'dev', name: 'Development', count: 12 },
    { key: 'office', name: 'Office', count: 7 },
  ],
};
const news = {
  status: 'ready' as const,
  items: [newsItem()],
  refreshedAt: '2026-11-24T12:00:00.000Z',
  stale: false,
};

async function renderTree() {
  const tree = await HomePage({
    params: Promise.resolve({ locale: 'en' }),
    searchParams: Promise.resolve({}),
  }) as unknown as ReactElement<{ children: ReactNode }>;
  const children = (
    Array.isArray(tree.props.children) ? tree.props.children : [tree.props.children]
  ) as ReactElement[];
  return {
    dashboard: children.find((child) => child?.type === HomeDashboard) as ReactElement<DashboardProps>,
    jsonLd: renderToStaticMarkup(
      children.find((child) => child?.type === HomeJsonLd) as ReactElement,
    ),
  };
}

async function renderDashboardProps(): Promise<DashboardProps> {
  const { dashboard } = await renderTree();
  return dashboard.props;
}

beforeEach(() => {
  vi.resetAllMocks();
  boundary.preview.mockImplementation((query: { board: string }) => (
    Promise.resolve({
      data: query.board === 'all_time' ? allTime : latest,
      unavailable: false,
      stale: false,
    })
  ));
  boundary.filters.mockResolvedValue(filters);
  boundary.news.mockResolvedValue(news);
});

afterEach(() => vi.unstubAllEnvs());

describe('home dashboard data', () => {
  it('loads independent all-time, new-board, filter, and official-news data without changing returned order', async () => {
    const props = await renderDashboardProps();

    expect(boundary.preview).toHaveBeenCalledTimes(2);
    expect(boundary.preview).toHaveBeenCalledWith(expect.objectContaining({
      board: 'all_time',
      locale: 'en',
      page: 1,
      redPage: 1,
      pageSize: 3,
    }));
    expect(boundary.preview).toHaveBeenCalledWith(expect.objectContaining({
      board: 'new',
      locale: 'en',
      page: 1,
      redPage: 1,
      pageSize: 3,
    }));
    expect(boundary.filters).toHaveBeenCalledWith('en');
    expect(boundary.news).toHaveBeenCalledWith({ limit: 6 });
    expect(props).toMatchObject({
      allTime,
      latest,
      filters,
      news,
      allTimeUnavailable: false,
      latestUnavailable: false,
      allTimeStale: false,
      latestStale: false,
      filtersUnavailable: false,
    });
    expect((props.allTime as typeof allTime).items.map((item) => item.botId))
      .toEqual(['returned-ninth', 'returned-second']);
    expect((props.latest as typeof latest).items.map((item) => item.botId))
      .toEqual(['latest-b', 'latest-a']);
  });

  it('keeps failures independent and marks unavailable sections without exposing error details', async () => {
    boundary.preview.mockImplementation((query: { board: string }) => (
      Promise.resolve(query.board === 'all_time'
        ? { data: null, unavailable: true, stale: false }
        : { data: latest, unavailable: false, stale: true })
    ));
    boundary.filters.mockRejectedValue(new Error('private filter detail'));

    const props = await renderDashboardProps();

    expect(props).toMatchObject({
      allTime: null,
      latest,
      filters: { connectors: [], categories: [] },
      allTimeUnavailable: true,
      latestUnavailable: false,
      allTimeStale: false,
      latestStale: true,
      filtersUnavailable: true,
    });
    expect(boundary.capture).toHaveBeenCalledWith('home-filters');
    expect(JSON.stringify(props)).not.toContain('private filter detail');
  });

  it('isolates official-news failures while preserving the rest of the dashboard', async () => {
    boundary.news.mockRejectedValue(new Error('private feed and cache detail'));

    const props = await renderDashboardProps();

    expect(props).toMatchObject({
      allTime,
      latest,
      filters,
      news: {
        status: 'unavailable',
        items: [],
        refreshedAt: null,
        stale: false,
      },
      allTimeUnavailable: false,
      latestUnavailable: false,
      filtersUnavailable: false,
    });
    expect(boundary.news).toHaveBeenCalledWith({ limit: 6 });
    expect(boundary.capture).toHaveBeenCalledWith('home-news');
    expect(JSON.stringify(props)).not.toContain('private feed and cache detail');
  });

  it('server-renders Organization, WebSite and ItemList structured data with real bot links', async () => {
    const { jsonLd } = await renderTree();

    expect(jsonLd).toContain('"@type":"Organization"');
    expect(jsonLd).toContain('"@type":"WebSite"');
    expect(jsonLd).toContain('"@type":"SearchAction"');
    expect(jsonLd).toContain('"@type":"ItemList"');
    expect(jsonLd).toContain('leaderboard?q={search_term_string}');
    expect(jsonLd).toContain('http://127.0.0.1:3000/en/bots/returned-ninth');
  });

  it('uses home-specific copy while preserving localized root canonical metadata', async () => {    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en' }) });

    expect(metadata).toMatchObject({
      title: 'home:metaTitle:en',
      description: 'home:metaDescription:en',
      alternates: {
        canonical: 'https://bothot.test/en/',
        languages: {
          en: 'https://bothot.test/en/',
          'zh-Hans': 'https://bothot.test/zh/',
          'x-default': 'https://bothot.test/en/',
        },
      },
    });
  });
});
