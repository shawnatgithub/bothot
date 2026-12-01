import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { boardDto, botItem } from '../../e2e/fixtures/leaderboard';

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => createElement('img', { alt }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href, ...rest }: { children: unknown; href: string } & Record<string, unknown>) =>
    createElement('a', { href, ...rest }, children),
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

const board = boardDto({
  updatedAtUtc: '2026-12-01T00:05:00.000Z',
  items: [botItem('alpha', 1), botItem('bravo', 2), botItem('charlie', 3)],
  collapsedRedItems: [],
});
const filters: PublicFiltersDTO = {
  connectors: [],
  categories: Array.from({ length: 4 }, (_, index) => ({
    key: `c${index}`,
    name: `Cat ${index}`,
    count: index,
  })),
};

function block(markup: string, section: string, tag: string): string {
  return markup.match(new RegExp(`<${tag} data-section="${section}"[\\s\\S]*?</${tag}>`))?.[0] ?? '';
}

function tags(fragment: string, tag: string): string[] {
  return fragment.match(new RegExp(`<${tag}[^>]*>`, 'g')) ?? [];
}

async function render(): Promise<string> {
  const props = {
    locale: 'en',
    allTime: board,
    latest: board,
    filters,
    news: { status: 'ready', items: [], refreshedAt: null, stale: false } as never,
    allTimeUnavailable: false,
    latestUnavailable: false,
    allTimeStale: false,
    latestStale: false,
    filtersUnavailable: false,
  };
  return renderToStaticMarkup(await HomeDashboard(props) as ReactElement);
}

describe('home section craft', () => {
  it('stretches every board card to the full grid cell', async () => {
    const boards = block(await render(), 'boards', 'ol');

    expect(boards).toContain('md:grid-cols-3');
    const cells = tags(boards, 'li');
    expect(cells).toHaveLength(3);
    for (const cell of cells) expect(cell).toContain('h-full');
    for (const anchor of tags(boards, 'a')) expect(anchor).toContain('h-full');
  });

  it('lays four categories out without an island gap', async () => {
    const grid = block(await render(), 'categories', 'ul');

    expect(grid).toContain('sm:grid-cols-2');
    expect(grid).toContain('lg:grid-cols-4');
    expect(grid).toContain('gap-px');
    expect(tags(grid, 'li')).toHaveLength(4);
  });

  it('numbers the five homepage sections in one sequence', async () => {
    const markup = await render();

    expect(
      [...markup.matchAll(/data-index="([^"]+)"/g)].map((hit) => hit[1]),
    ).toEqual(['01 / boards', '02 / top-bots', '03 / latest-bots', '04 / categories', '05 / news']);
  });
});
