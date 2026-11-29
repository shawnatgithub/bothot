import { describe, expect, it } from 'vitest';
import * as boardQuery from '@/components/public/leaderboard/board-query';

const {
  boardHref,
  hasActiveBoardFilters,
  parseBoardQuery,
  serializeBoardQuery,
  shouldNoindexBoard,
  toSearchParams,
} = boardQuery;

describe('board query URLs', () => {
  it('normalizes repeated/comma connectors and applies schema defaults', () => {
    const result = parseBoardQuery(
      new URLSearchParams('connectors=slack,gmail&connectors=,gmail&q=%20Mail%20'),
      'zh',
      'new',
    );

    expect(result).toEqual({
      valid: true,
      query: {
        board: 'new',
        locale: 'zh',
        connectors: ['slack', 'gmail'],
        q: 'Mail',
        page: 1,
        redPage: 1,
        pageSize: 50,
      },
    });
  });

  it('serializes API parameters deterministically and preserves explicit false', () => {
    const { query } = parseBoardQuery(
      new URLSearchParams('connectors=slack&connectors=gmail&hasRoutine=false&page=2&redPage=3'),
      'en',
      'all_time',
    );

    expect(serializeBoardQuery(query)).toBe(
      'board=all_time&locale=en&connectors=gmail&connectors=slack&hasRoutine=false&page=2&redPage=3',
    );
  });

  it('builds localized clean and filtered URLs without duplicating board/locale', () => {
    const { query } = parseBoardQuery(new URLSearchParams('q=mail&page=2'), 'zh', 'trending');
    const { query: allTimeQuery } = parseBoardQuery(
      new URLSearchParams('category=dev&page=2'),
      'en',
      'all_time',
    );

    expect(boardHref('zh', 'trending')).toBe('/zh/trending');
    expect(boardHref('zh', 'trending', query)).toBe('/zh/trending?q=mail&page=2');
    expect(boardHref('en', 'all_time')).toBe('/en/leaderboard');
    expect(boardHref('en', 'all_time', allTimeQuery))
      .toBe('/en/leaderboard?category=dev&page=2');
  });

  it('detects active filters separately from pagination', () => {
    const filtered = parseBoardQuery(new URLSearchParams('hasRoutine=false'), 'en', 'all_time').query;
    const paged = parseBoardQuery(new URLSearchParams('page=2'), 'en', 'all_time').query;

    expect(hasActiveBoardFilters(filtered)).toBe(true);
    expect(hasActiveBoardFilters(paged)).toBe(false);
  });

  it('marks filters and non-first pages noindex but keeps clean first pages indexable', () => {
    expect(shouldNoindexBoard(new URLSearchParams('q=mail'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('onlyLowRisk=false'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('page=2'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('redPage=2'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('page=1&redPage=1'))).toBe(false);
    expect(shouldNoindexBoard(new URLSearchParams('board=all_time'), 'all_time')).toBe(false);
    expect(shouldNoindexBoard(new URLSearchParams('board=new'), 'all_time')).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('board=unknown'), 'all_time')).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('page=not-a-number'), 'all_time')).toBe(true);
  });

  it('keeps normalized local query metadata aligned with direct-request noindex rules', () => {
    const cases = [
      { search: 'q=&page=1&redPage=1', noindex: false },
      { search: 'q=mail', noindex: true },
      { search: 'page=2', noindex: true },
      { search: 'redPage=2', noindex: true },
      { search: 'hasRoutine=false', noindex: true },
    ];

    for (const scenario of cases) {
      const { query } = parseBoardQuery(new URLSearchParams(scenario.search), 'en', 'all_time');
      expect(shouldNoindexBoard(new URLSearchParams(serializeBoardQuery(query)), query.board))
        .toBe(scenario.noindex);
    }
  });

  it('converts Next searchParam records including repeated values', () => {
    expect(toSearchParams({ connectors: ['gmail', 'slack'], q: 'Mail' }).toString())
      .toBe('connectors=gmail&connectors=slack&q=Mail');
  });
});
