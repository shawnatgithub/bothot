import { describe, expect, it } from 'vitest';
import { buildSquareViewModel } from '@/components/public/square/square-view-model';
import { boardDto, botItem } from '../../e2e/fixtures/leaderboard';

describe('Square view model', () => {
  it('separates ranked and high-risk entries and sums only supplied public totals', () => {
    const view = buildSquareViewModel(boardDto({
      items: [botItem('ranked-1', 1)],
      collapsedRedItems: [botItem('red-1', null)],
      total: 41,
      collapsedRedTotal: 7,
    }));

    expect(view.items.map((item) => item.slug)).toEqual(['ranked-1']);
    expect(view.highRiskItems.map((item) => item.slug)).toEqual(['red-1']);
    expect(view.total).toBe(48);
    expect(view.normalTotal).toBe(41);
    expect(view.highRiskTotal).toBe(7);
    expect(view.empty).toBe(false);
  });

  it.each([
    { hasMore: true, collapsedRedHasMore: false },
    { hasMore: false, collapsedRedHasMore: true },
    { hasMore: true, collapsedRedHasMore: true },
  ])('uses unified hasMore when either section continues: %j', (flags) => {
    expect(buildSquareViewModel(boardDto(flags)).hasMore).toBe(true);
  });

  it('does not invent next-page availability', () => {
    expect(buildSquareViewModel(boardDto({
      hasMore: false,
      collapsedRedHasMore: false,
    })).hasMore).toBe(false);
  });

  it('reflects a red-only filtered dataset without a fabricated normal total', () => {
    const view = buildSquareViewModel(boardDto({
      items: [],
      collapsedRedItems: [botItem('red-1', null), botItem('red-2', null)],
      total: 0,
      collapsedRedTotal: 12,
      hasMore: false,
      collapsedRedHasMore: true,
    }));

    expect(view.total).toBe(12);
    expect(view.normalTotal).toBe(0);
    expect(view.highRiskItems).toHaveLength(2);
    expect(view.hasMore).toBe(true);
  });

  it('moves any malformed red entry out of the ranked list and removes its rank', () => {
    const view = buildSquareViewModel(boardDto({
      items: [botItem('misplaced-red', 2, 'red'), botItem('ranked-1', 1)],
      collapsedRedItems: [],
      total: 2,
      collapsedRedTotal: 0,
    }));

    expect(view.items.map((item) => item.slug)).toEqual(['ranked-1']);
    expect(view.highRiskItems).toEqual([{ ...botItem('misplaced-red', 2, 'red'), rank: null }]);
  });

  it('deduplicates a red Bot accidentally supplied in both sections', () => {
    const red = botItem('red-1', null);
    const view = buildSquareViewModel(boardDto({
      items: [botItem('ranked-1', 1)],
      collapsedRedItems: [red, red],
    }));

    expect(view.highRiskItems).toHaveLength(1);
    expect(view.highRiskItems[0]?.slug).toBe('red-1');
  });

  it('recognizes a genuine empty dataset but not an empty out-of-range page', () => {
    expect(buildSquareViewModel(boardDto({
      items: [],
      collapsedRedItems: [],
      total: 0,
      collapsedRedTotal: 0,
    })).empty).toBe(true);

    expect(buildSquareViewModel(boardDto({
      items: [],
      collapsedRedItems: [],
      total: 3,
      collapsedRedTotal: 2,
    })).empty).toBe(false);
  });

  it.each([
    { total: undefined, collapsedRedTotal: 1 },
    { total: Number.NaN, collapsedRedTotal: 1 },
    { total: 1, collapsedRedTotal: undefined },
    { total: -1, collapsedRedTotal: 1 },
    { total: 1, collapsedRedTotal: Number.POSITIVE_INFINITY },
  ])('keeps unavailable counts unknown rather than inventing a total: %j', (counts) => {
    const view = buildSquareViewModel(boardDto(counts as never));

    expect(view.total).toBeNull();
  });

  it('does not turn missing data into an empty marketplace', () => {
    const view = buildSquareViewModel(null);

    expect(view).toEqual({
      items: [],
      highRiskItems: [],
      normalTotal: null,
      highRiskTotal: null,
      total: null,
      hasMore: false,
      empty: false,
    });
  });
});
