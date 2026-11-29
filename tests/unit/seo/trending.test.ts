import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LeaderboardItemDTO } from '@/types/api-contract';
import { TrendingModePanel, trendingItemText } from '@/components/public/trending';

const item = {
  newCitations7d: 4,
  weeklyGrowthRate: 1.45,
} as LeaderboardItemDTO;

const labels = {
  simpleLabel: (count: number) => `${count} new citations`,
  unavailableLabel: 'Not available',
};

describe('Trending presentation', () => {
  it('renders no per-item metric while closed', () => {
    expect(trendingItemText({ item, mode: 'closed', locale: 'en', ...labels })).toBeNull();
  });

  it('uses new citation counts in simple mode', () => {
    expect(trendingItemText({ item, mode: 'simple', locale: 'en', ...labels })).toBe('4 new citations');
  });

  it('uses signed weekly growth in formal mode', () => {
    expect(trendingItemText({ item, mode: 'formal', locale: 'en', ...labels })).toBe('+145%');
    expect(trendingItemText({
      item: { ...item, weeklyGrowthRate: -0.2 },
      mode: 'formal',
      locale: 'zh',
      ...labels,
    })).toBe('-20%');
    expect(trendingItemText({
      item: { ...item, weeklyGrowthRate: 0 },
      mode: 'formal',
      locale: 'en',
      ...labels,
    })).toBe('0%');
  });

  it('does not fabricate zero for missing metrics', () => {
    expect(trendingItemText({
      item: { ...item, newCitations7d: undefined },
      mode: 'simple',
      locale: 'en',
      ...labels,
    })).toBe('Not available');
    expect(trendingItemText({
      item: { ...item, weeklyGrowthRate: null },
      mode: 'formal',
      locale: 'zh',
      ...labels,
    })).toBe('Not available');
  });

  it('renders a closed state with an empty message and submission link', () => {
    const html = renderToStaticMarkup(createElement(TrendingModePanel, {
      mode: 'closed',
      locale: 'en',
      title: 'Trending is not open yet',
      description: 'Availability comes from the latest snapshot.',
      emptyText: 'No Trending rows are available.',
      submitHref: '/en/submit',
      submitLabel: 'Submit a Bot',
    }));

    expect(html).toContain('data-trending-mode="closed"');
    expect(html).toContain('Trending is not open yet');
    expect(html).toContain('No Trending rows are available.');
    expect(html).toContain('href="/en/submit"');
  });

  it.each(['simple', 'formal'] as const)('renders the %s state without a closed-only submission link', (mode) => {
    const html = renderToStaticMarkup(createElement(TrendingModePanel, {
      mode,
      locale: 'en',
      title: `${mode} board`,
      description: 'Snapshot-provided mode.',
      emptyText: 'Closed only',
      submitHref: '/en/submit',
      submitLabel: 'Submit a Bot',
    }));

    expect(html).toContain(`data-trending-mode="${mode}"`);
    expect(html).toContain(`${mode} board`);
    expect(html).not.toContain('Closed only');
    expect(html).not.toContain('href="/en/submit"');
  });
});
