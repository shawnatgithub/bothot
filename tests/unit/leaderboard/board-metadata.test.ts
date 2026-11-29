import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBoardMetadata } from '@/components/public/leaderboard/board-metadata';

afterEach(() => vi.unstubAllEnvs());

describe('buildBoardMetadata', () => {
  it('uses absolute clean canonical and bilingual alternates', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'zh', board: 'new', searchParams: new URLSearchParams(), title: '新上榜', description: '说明', imageAlt: '预览',
    });

    expect(metadata.alternates).toEqual({
      canonical: 'http://127.0.0.1:3000/zh/new',
      languages: {
        en: 'http://127.0.0.1:3000/en/new',
        'zh-Hans': 'http://127.0.0.1:3000/zh/new',
        'x-default': 'http://127.0.0.1:3000/en/new',
      },
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it('keeps the all-time board on its own canonical route without a trailing slash', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'en', board: 'all_time', searchParams: new URLSearchParams(), title: 'All Bots', description: '说明', imageAlt: '预览',
    });

    expect(metadata.alternates).toEqual({
      canonical: 'http://127.0.0.1:3000/en/leaderboard',
      languages: {
        en: 'http://127.0.0.1:3000/en/leaderboard',
        'zh-Hans': 'http://127.0.0.1:3000/zh/leaderboard',
        'x-default': 'http://127.0.0.1:3000/en/leaderboard',
      },
    });
  });

  it('marks a mismatched board query noindex while keeping the route canonical', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'en', board: 'all_time', searchParams: new URLSearchParams('board=new'), title: 'All Bots', description: '说明', imageAlt: '预览',
    });

    expect(metadata.alternates?.canonical).toBe('http://127.0.0.1:3000/en/leaderboard');
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  it('keeps the clean canonical but sets noindex for filters and later pages', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'en', board: 'trending', searchParams: new URLSearchParams('q=mail&redPage=2'),
      title: 'Trending', description: '说明', imageAlt: '预览',
    });

    expect(metadata.alternates?.canonical).toBe('http://127.0.0.1:3000/en/trending');
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});
