import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { boardDto, botItem } from '../../e2e/fixtures/leaderboard';

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => createElement('img', { alt }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: unknown; href: string }) =>
    createElement('a', { href }, children),
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string, values?: Record<string, string>) => (
    values ? `${key} ${Object.values(values).join(' ')}` : key
  ),
}));
vi.mock('@/components/public/home/home-bot-preview', () => ({
  HomeBotPreview: ({ items }: { items: Array<{ slug: string }> }) => createElement(
    'div',
    { 'data-preview': 'top' },
    items.map((item) => createElement('a', { key: item.slug, href: `/bots/${item.slug}` }, item.slug)),
  ),
}));
vi.mock('@/components/public/home/home-news', () => ({
  HomeNewsSection: () => createElement('div', { 'data-preview': 'news' }),
}));

import { HomeDashboard } from '@/components/public/home/home-dashboard';
import type { PublicFiltersDTO } from '@/types/api-contract';

const allTime = boardDto({
  updatedAtUtc: '2026-12-01T00:05:00.000Z',
  items: [botItem('alpha', 1), botItem('bravo', 2), botItem('charlie', 3)],
  collapsedRedItems: [],
});
const latest = boardDto({
  boardType: 'new',
  updatedAtUtc: '2026-12-01T00:05:00.000Z',
  items: [botItem('delta', 1), botItem('echo', 2)],
  collapsedRedItems: [],
});
const filters: PublicFiltersDTO = {
  connectors: [],
  categories: [
    { key: 'dev', name: 'Development', count: 12 },
    { key: 'office', name: 'Office', count: 7 },
  ],
};
const news = { status: 'ready', items: [], refreshedAt: null, stale: false } as never;

type DashboardProps = Parameters<typeof HomeDashboard>[0];

async function render(overrides: Partial<DashboardProps> = {}): Promise<string> {
  const props: DashboardProps = {
    locale: 'en',
    allTime,
    latest,
    filters,
    news,
    allTimeUnavailable: false,
    latestUnavailable: false,
    allTimeStale: false,
    latestStale: false,
    filtersUnavailable: false,
    ...overrides,
  };
  return renderToStaticMarkup(await HomeDashboard(props) as ReactElement);
}

describe('home dashboard resilience states', () => {
  it('keeps ranking rows on a fresh snapshot and shows no retry chrome', async () => {
    const markup = await render();

    expect(markup).toContain('href="/bots/alpha"');
    expect(markup).not.toContain('data-home-retry');
    expect(markup).not.toContain('staleNote');
  });

  it('links the newsroom from the news block', async () => {
    const markup = await render();

    expect(markup).toContain('href="/news"');
    expect(markup).toContain('data-preview="news"');
  });

  it('discloses the delayed date while still rendering the fallback rows', async () => {
    const markup = await render({
      allTime: boardDto({ ...allTime, updatedAtUtc: '2026-11-30T00:05:00.000Z' }),
      allTimeStale: true,
    });

    expect(markup).toContain('staleNote Nov 30, 2026');
    expect(markup).toContain('href="/bots/alpha"');
    expect(markup).not.toContain('topUnavailable');
    expect(markup).toContain('bg-app-accent-soft');
  });

  it('offers retry instead of bare error text when a board cannot be loaded', async () => {
    const markup = await render({ allTime: null, allTimeUnavailable: true });

    expect(markup).toContain('topUnavailable');
    expect(markup).toContain('data-home-retry');
    expect(markup).toContain('role="status"');
  });

  it('offers retry for a loaded but empty snapshot', async () => {
    const markup = await render({ allTime: boardDto({ ...allTime, items: [], total: 0 }) });

    expect(markup).toContain('topEmpty');
    expect(markup).toContain('data-home-retry');
  });

  it('degrades the new board without touching the all-time board', async () => {
    const markup = await render({
      latest: boardDto({ ...latest, updatedAtUtc: '2026-11-28T00:05:00.000Z' }),
      latestStale: true,
    });

    expect(markup).toContain('staleNote Nov 28, 2026');
    expect(markup).toContain('href="/bots/delta"');
    expect(markup).not.toContain('latestUnavailable');
    expect(markup).toContain('href="/bots/alpha"');
  });

  it('offers retry when the category index is unavailable', async () => {
    const markup = await render({ filtersUnavailable: true });

    expect(markup).toContain('categoriesUnavailable');
    expect(markup).toContain('data-home-retry');
  });
});
