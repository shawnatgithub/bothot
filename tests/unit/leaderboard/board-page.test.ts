import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';

const boundary = vi.hoisted(() => ({
  filters: vi.fn(),
  leaderboard: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/public-api/filters', () => ({ getPublicFilters: boundary.filters }));
vi.mock('@/lib/public-api/leaderboard', () => ({ getLeaderboard: boundary.leaderboard }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));
vi.mock('@/components/public/leaderboard/board-view', () => ({ BoardView: vi.fn(() => null) }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace }: { namespace: string }) => (
    key: string,
  ) => `${namespace}:${key}`,
}));

import {
  generateBoardMetadata,
  LeaderboardPage,
} from '@/components/public/leaderboard/board-page';

const data = {
  snapshotDate: '2026-11-25',
  revision: 2,
  trendingMode: 'closed' as const,
  levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
  items: [],
  collapsedRedItems: [],
  total: 0,
  collapsedRedTotal: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  boundary.leaderboard.mockResolvedValue(data);
  boundary.filters.mockResolvedValue({ connectors: [], categories: [] });
});

afterEach(() => vi.unstubAllEnvs());

describe('LeaderboardPage', () => {
  it('describes citation-based ranking without claiming votes affect it', () => {
    expect(en.boards.allTimeDescription).toMatch(/public citations/i);
    expect(en.boards.allTimeDescription).toMatch(/votes.*do not affect ranking/i);
    expect(zh.boards.allTimeDescription).toContain('公开引用');
    expect(zh.boards.allTimeDescription).toContain('投票仅作兴趣展示，不影响排名');
  });

  it('loads clean SSR data when the board query matches the route', async () => {
    await LeaderboardPage({
      board: 'new',
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ board: 'new' }),
    });

    expect(boundary.leaderboard).toHaveBeenCalledOnce();
  });

  it('remounts the client board when an external navigation changes its query', async () => {
    const first = await LeaderboardPage({
      board: 'all_time',
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ category: 'dev' }),
    });
    const second = await LeaderboardPage({
      board: 'all_time',
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ category: 'office' }),
    });

    expect(first.key).toBeTruthy();
    expect(second.key).not.toBe(first.key);
  });

  it('does not load clean SSR data when the board query mismatches the route', async () => {
    const result = await LeaderboardPage({
      board: 'all_time',
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ board: 'new' }),
    });

    expect(boundary.leaderboard).not.toHaveBeenCalled();
    expect(result.props.initialData).toBeNull();
  });

  it('keeps the board usable when filter metadata cannot be loaded', async () => {
    boundary.filters.mockRejectedValue(new Error('private database detail'));

    await expect(LeaderboardPage({
      board: 'all_time',
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({}),
    })).resolves.toMatchObject({
      props: {
        initialData: data,
        initialFilters: { connectors: [], categories: [] },
        filtersUnavailable: true,
      },
    });
    expect(boundary.capture).toHaveBeenCalledWith('leaderboard-filters');
  });

  it.each([
    ['all_time', 'allTimeTitle', 'allTimeDescription', '/en/leaderboard'],
    ['new', 'newTitle', 'newDescription', '/en/new'],
    ['trending', 'trendingTitle', 'trendingDescription', '/en/trending'],
  ] as const)('builds branded %s board metadata from bilingual board copy', async (
    board,
    titleKey,
    descriptionKey,
    canonical,
  ) => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = await generateBoardMetadata({
      board,
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({}),
    });

    expect(metadata).toMatchObject({
      title: `boards:${titleKey} | BotHot`,
      description: `boards:${descriptionKey}`,
      alternates: { canonical: `https://bothot.test${canonical}` },
      robots: { index: true, follow: true },
      openGraph: {
        images: [{
          url: 'https://bothot.test/en/opengraph-image',
          alt: 'og:defaultAlt',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
    });
  });
});
