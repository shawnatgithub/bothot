import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { BoardControls } from '@/components/public/leaderboard/board-controls';
import { BoardToolbar } from '@/components/public/leaderboard/board-toolbar';
import { BotCard } from '@/components/public/leaderboard/bot-card';
import { BotRow } from '@/components/public/leaderboard/bot-row';
import { RedGroup } from '@/components/public/leaderboard/red-group';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import type { LeaderboardItemDTO, LeaderboardQuery, Locale } from '@/types/api-contract';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

function render(node: ReturnType<typeof createElement>, locale: Locale = 'en'): string {
  return renderToStaticMarkup(createElement(
    SessionProvider,
    null,
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === 'zh' ? zh : en, timeZone: 'UTC' },
      createElement(LoginDialogProvider, null, node),
    ),
  ));
}

function textContent(markup: string): string {
  return markup.replace(/<[^>]*>/g, '');
}

const item: LeaderboardItemDTO = {
  botId: 'red-1',
  slug: 'red-1',
  name: 'Original Bot Name',
  officialUrl: 'https://x.ai/bot/red-1',
  summary: 'Public summary',
  isSummaryMachineTranslated: true,
  rank: null,
  rankDelta7d: null,
  isNew: true,
  displayScore: 12.3,
  safetyLevel: 'red',
  authorHandle: 'red-author',
  category: { key: 'research', name: 'Research' },
  subTags: ['R-01'],
  connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
  githubCitations: 2,
  xCitations: 3,
  rawUpvotes: 7,
  userUpvoted: false,
  userBookmarked: false,
};

describe('leaderboard presentation', () => {
  it.each([
    { locale: 'en' as const, unavailable: 'Bot count unavailable', zero: '0 bots' },
    { locale: 'zh' as const, unavailable: 'Bot 数量暂不可用', zero: '0 个 Bot' },
  ])('distinguishes an unavailable toolbar total from a genuine zero in $locale', ({
    locale,
    unavailable,
    zero,
  }) => {
    const props = {
      board: 'all_time' as const,
      query: {
        board: 'all_time' as const,
        locale,
        page: 1,
        redPage: 1,
        pageSize: 50,
      } satisfies LeaderboardQuery,
      filters: { connectors: [], categories: [] },
      filtersOpen: false,
      onToggleFilters: () => undefined,
      onChange: () => undefined,
    };

    const missingMarkup = render(createElement(BoardToolbar, { ...props, visibleTotal: null }), locale);
    expect(textContent(missingMarkup)).toContain(unavailable);
    expect(textContent(missingMarkup)).not.toContain(zero);

    const zeroMarkup = render(createElement(BoardToolbar, { ...props, visibleTotal: 0 }), locale);
    expect(textContent(zeroMarkup)).toContain(zero);
    expect(textContent(zeroMarkup)).not.toContain(unavailable);
  });

  it.each(['green', 'yellow', 'gray', 'red'] as const)('renders icon and text for %s', (level) => {
    const markup = render(createElement(RiskBadge, { level }));
    expect(markup).toContain(en.badges[level]);
    expect(markup).toContain(`data-safety-level="${level}"`);
  });

  it('renders an unranked red card with direct install and independent MT label', () => {
    const markup = render(createElement(BotRow, {
      item,
      locale: 'en',
      boardType: 'all_time',
      navSource: 'board',
      interactionScope: 'test',
    }));

    expect(markup).toContain('Not ranked');
    expect(markup).toContain('Machine translation');
    expect(markup).toContain('Original Bot Name');
    expect(markup).toContain('@red-author');
    expect(markup).toContain('Research');
    expect(markup).toContain(en.methodology.levels.red);
    expect(markup).toContain('/en/bots/red-1');
    expect(markup).toContain('View audit report');
    expect(markup).toContain('href="https://x.ai/bot/red-1"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).not.toContain('raw_storage_key');
  });

  it.each([
    { surface: 'card' as const, officialUrl: 'https://example.test/bot/red-1' },
    { surface: 'row' as const, officialUrl: 'https://example.test/bot/red-1' },
    { surface: 'card' as const, officialUrl: 'https://x.ai/bot/red-1?redirect=https://example.test' },
    { surface: 'row' as const, officialUrl: 'https://x.ai.evil.test/bot/red-1' },
  ])('omits the $surface install link for a non-direct URL', ({ surface, officialUrl }) => {
    const props = {
      item: { ...item, officialUrl },
      locale: 'en' as const,
      boardType: 'all_time' as const,
      navSource: 'board' as const,
      interactionScope: 'test',
    };
    const markup = render(surface === 'card'
      ? createElement(BotCard, props)
      : createElement(BotRow, props));

    expect(markup).not.toContain(officialUrl);
    expect(textContent(markup)).not.toContain(en.board.install);
  });

  it('does not render weekly growth outside the formal Trending board', () => {
    const markup = render(createElement(BotRow, {
      item: { ...item, weeklyGrowthRate: 0.5 },
      locale: 'en',
      boardType: 'all_time',
      navSource: 'board',
      interactionScope: 'test',
    }));

    expect(markup).not.toContain('Weekly growth');
    expect(markup).not.toContain('50%');
  });

  it.each([
    ['simple', '4 new citations'],
    ['formal', '+145%'],
  ] as const)('renders only the %s Trending item metric', (trendingMode, expected) => {
    const markup = render(createElement(BotRow, {
      item: { ...item, newCitations7d: 4, weeklyGrowthRate: 1.45 },
      locale: 'en',
      boardType: 'trending',
      trendingMode,
      navSource: 'board',
      interactionScope: 'test',
    }));

    expect(markup).toContain(expected);
    expect(markup).not.toContain('Weekly growth');
  });

  it('keeps search and risk controls available when filter metadata is unavailable', () => {
    const query: LeaderboardQuery = {
      board: 'all_time',
      locale: 'en',
      page: 1,
      redPage: 1,
      pageSize: 50,
    };
    const markup = render(createElement(BoardControls, {
      query,
      filters: { connectors: [], categories: [] },
      filtersUnavailable: true,
      searchValue: '',
      onSearchChange: () => undefined,
      onChange: () => undefined,
    }));

    expect(markup).toContain(en.board.filtersUnavailable);
    expect(markup).toContain('type="search"');
    expect(markup).toContain(en.board.onlyLowRisk);
  });

  it('renders the exact red total and append-more action', () => {
    const markup = render(createElement(RedGroup, {
      items: [item],
      total: 51,
      page: 1,
      pageSize: 50,
      hasMore: true,
      pending: false,
      onLoadMore: () => undefined,
      renderItem: (entry) => createElement('span', { key: entry.botId }, entry.name),
    }));

    expect(markup).toContain('High-risk bots (51)');
    expect(markup).toContain('Show 50 more');
    expect(markup).toContain('50 remaining');
  });

  it('counts preceding rows when red page two is loaded directly', () => {
    const markup = render(createElement(RedGroup, {
      items: [item],
      total: 101,
      page: 2,
      pageSize: 50,
      hasMore: true,
      pending: false,
      onLoadMore: () => undefined,
      renderItem: (entry) => createElement('span', { key: entry.botId }, entry.name),
    }));

    expect(markup).toContain('50 remaining');
    expect(markup).toContain('Show 50 more');
  });

  it('clamps remaining rows to zero for an out-of-range red page', () => {
    const markup = render(createElement(RedGroup, {
      items: [],
      total: 25,
      page: 3,
      pageSize: 50,
      hasMore: false,
      pending: false,
      onLoadMore: () => undefined,
      renderItem: (entry) => createElement('span', { key: entry.botId }, entry.name),
    }));

    expect(markup).toContain('0 remaining');
    expect(markup).not.toContain('Show ');
  });

  it('uses cumulative loaded count after red pages are appended', () => {
    const markup = render(createElement(RedGroup, {
      items: [item],
      total: 101,
      page: 2,
      pageSize: 50,
      loadedCount: 51,
      hasMore: true,
      pending: false,
      onLoadMore: () => undefined,
      renderItem: (entry) => createElement('span', { key: entry.botId }, entry.name),
    }));

    expect(markup).toContain('50 remaining');
    expect(markup).toContain('Show 50 more');
  });
});
