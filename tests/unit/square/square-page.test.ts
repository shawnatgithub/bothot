import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';

const boundary = vi.hoisted(() => ({
  filters: vi.fn(),
  leaderboard: vi.fn(),
  capture: vi.fn(),
  setRequestLocale: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock('@/lib/public-api/filters', () => ({ getPublicFilters: boundary.filters }));
vi.mock('@/lib/public-api/leaderboard', () => ({ getLeaderboard: boundary.leaderboard }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: boundary.setRequestLocale,
  getTranslations: async ({ namespace }: { namespace: string }) => (
    key: string,
  ) => `${namespace}:${key}`,
}));
vi.mock('next/navigation', () => ({ notFound: boundary.notFound }));
vi.mock('@/components/public/square/square-view', () => ({ SquareView: vi.fn(() => null) }));

import SquarePage, { generateMetadata } from '@/app/[locale]/square/page';
import { boardDto } from '../../e2e/fixtures/leaderboard';
import { PublicApiError } from '@/lib/public-api/errors';
import { SQUARE_PAGE_SIZE } from '@/components/public/square/square-query';

const props = (
  locale = 'en',
  searchParams: Record<string, string | string[] | undefined> = {},
) => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve(searchParams),
});

beforeEach(() => {
  vi.resetAllMocks();
  boundary.leaderboard.mockResolvedValue(boardDto());
  boundary.filters.mockResolvedValue({
    connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail', count: 1 }],
    categories: [{ key: 'office', name: 'Office Assistant', count: 1 }],
  });
});

afterEach(() => vi.unstubAllEnvs());

describe('SquarePage', () => {
  it('sets the request locale and loads real public filters and anonymous all-time data', async () => {
    await SquarePage(props());

    expect(boundary.setRequestLocale).toHaveBeenCalledWith('en');
    expect(boundary.filters).toHaveBeenCalledWith('en');
    expect(boundary.leaderboard).toHaveBeenCalledWith({
      query: {
        board: 'all_time',
        locale: 'en',
        page: 1,
        redPage: 1,
        pageSize: SQUARE_PAGE_SIZE,
      },
      userId: null,
    });
  });

  it('uses the unified Square page for both normal and high-risk sections and ignores overrides', async () => {
    await SquarePage(props('zh', {
      page: '3',
      q: ' helper ',
      category: 'office',
      safetyLevel: 'yellow',
      redPage: '99',
      pageSize: '50',
      userId: 'private-user',
      role: 'admin',
    }));

    expect(boundary.leaderboard).toHaveBeenCalledWith({
      query: {
        board: 'all_time',
        locale: 'zh',
        q: 'helper',
        category: 'office',
        safetyLevel: 'yellow',
        page: 3,
        redPage: 3,
        pageSize: SQUARE_PAGE_SIZE,
      },
      userId: null,
    });
  });

  it('retains Bot data and discloses a partial filter failure', async () => {
    boundary.filters.mockRejectedValue(new Error('private database detail'));

    await expect(SquarePage(props())).resolves.toMatchObject({
      props: {
        initialData: boardDto(),
        initialFilters: { connectors: [], categories: [] },
        filtersUnavailable: true,
      },
    });
    expect(boundary.capture).toHaveBeenCalledWith('square-filters');
  });

  it('returns an explicit unavailable state when public Bot data fails', async () => {
    boundary.leaderboard.mockRejectedValue(new PublicApiError('service_unavailable', 503));

    await expect(SquarePage(props())).resolves.toMatchObject({
      props: { initialData: null, initialError: 'service_unavailable' },
    });
    expect(boundary.capture).not.toHaveBeenCalled();
  });

  it('rejects unsupported locales through the existing not-found boundary', async () => {
    boundary.notFound.mockImplementation(() => { throw new Error('NEXT_NOT_FOUND'); });

    await expect(SquarePage(props('fr'))).rejects.toThrow('NEXT_NOT_FOUND');
    expect(boundary.notFound).toHaveBeenCalledOnce();
    expect(boundary.leaderboard).not.toHaveBeenCalled();
  });

  it('uses aligned bilingual marketplace metadata with base canonical and hreflang', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const english = await generateMetadata(props('en', { q: 'helper', page: '2' }));
    const chinese = await generateMetadata(props('zh'));

    expect(english).toMatchObject({
      title: 'square:metaTitle',
      description: 'square:metaDescription',
      alternates: { canonical: 'https://bothot.test/en/square' },
      robots: { index: false, follow: true },
      openGraph: { images: [{ alt: 'og:defaultAlt' }] },
    });
    expect(chinese).toMatchObject({
      title: 'square:metaTitle',
      description: 'square:metaDescription',
      alternates: {
        canonical: 'https://bothot.test/zh/square',
        languages: {
          en: 'https://bothot.test/en/square',
          'zh-Hans': 'https://bothot.test/zh/square',
          'x-default': 'https://bothot.test/en/square',
        },
      },
      robots: { index: true, follow: true },
    });
    expect(en.square.metaTitle).toBe('Bot Square | BotHot');
    expect(zh.square.metaTitle).toBe('Bot 广场 | BotHot');
  });
});
