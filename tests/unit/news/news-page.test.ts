import { createElement, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ news: vi.fn(), capture: vi.fn() }));

vi.mock('@/lib/news', () => ({ getOfficialNews: (input: unknown) => boundary.news(input) }));
vi.mock('@/lib/public-api/http', () => ({
  capturePublicApiError: (label: string) => boundary.capture(label),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    (key: string) => `${namespace}:${key}`,
  setRequestLocale: vi.fn(),
}));
vi.mock('@/components/public/news/news-list', () => ({
  NewsList: () => createElement('div', { 'data-part': 'news-list' }),
}));

import NewsPage, { generateMetadata } from '@/app/[locale]/news/page';
import { NewsList } from '@/components/public/news/news-list';

const readyView = {
  status: 'ready',
  items: [],
  refreshedAt: '2026-12-01T00:00:00.000Z',
  stale: false,
};

function listView(tree: ReactElement) {
  const children = (Array.isArray(tree.props.children)
    ? tree.props.children
    : [tree.props.children]) as ReactElement[];
  const list = children.find((child) => child?.type === NewsList) as ReactElement<{
    view: { status: string };
  }>;
  return list.props.view;
}

describe('/[locale]/news', () => {
  it('requests the newsroom page size and hands the view to the list', async () => {
    boundary.news.mockResolvedValue(readyView);
    const tree = await NewsPage({ params: Promise.resolve({ locale: 'en' }) });

    expect(boundary.news).toHaveBeenCalledWith({ limit: 24 });
    expect(listView(tree as ReactElement)).toMatchObject({ status: 'ready' });
  });

  it('degrades to the unavailable view without throwing', async () => {
    boundary.news.mockRejectedValue(new Error('all feeds failed'));
    const tree = await NewsPage({ params: Promise.resolve({ locale: 'zh' }) });

    expect(listView(tree as ReactElement)).toEqual({
      status: 'unavailable',
      items: [],
      refreshedAt: null,
      stale: false,
    });
    expect(boundary.capture).toHaveBeenCalledWith('newsroom');
  });

  it('builds bilingual newsroom metadata', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    await expect(generateMetadata({ params: Promise.resolve({ locale: 'en' }) })).resolves.toMatchObject({
      title: 'news:metaTitle',
      description: 'news:metaDescription',
      alternates: { canonical: 'https://bothot.test/en/news' },
    });
    vi.unstubAllEnvs();
  });
});
