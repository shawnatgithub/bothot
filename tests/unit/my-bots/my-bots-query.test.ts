import { describe, expect, it } from 'vitest';
import {
  MY_BOTS_PAGE_SIZE,
  MY_BOTS_VIEWS,
  myBotsHref,
  parseMyBotsQuery,
  serializeMyBotsQuery,
  toMyBotsApiQuery,
} from '@/components/public/my-bots/my-bots-query';

describe('MyBots query', () => {
  it('defines exactly four views and a fixed private page size of 20', () => {
    expect(MY_BOTS_VIEWS).toEqual(['created', 'installed', 'bookmarked', 'developers']);
    expect(MY_BOTS_PAGE_SIZE).toBe(20);
    expect(toMyBotsApiQuery({ view: 'installed', page: 1 }, 'zh')).toEqual({
      view: 'installed', locale: 'zh', page: 1, pageSize: 20,
    });
  });

  it('defaults to installed page one and ignores identity or page-size overrides', () => {
    expect(parseMyBotsQuery(new URLSearchParams('userId=private&role=admin&pageSize=50'))).toEqual({
      query: { view: 'installed', page: 1 }, valid: true,
    });
  });

  it('accepts each supported view and a page greater than one', () => {
    for (const view of MY_BOTS_VIEWS) {
      expect(parseMyBotsQuery(new URLSearchParams({ view, page: '3' }))).toEqual({
        query: { view, page: 3 }, valid: true,
      });
    }
  });

  it.each(['?view=unknown', '?page=0', '?page=-2', '?page=1.5', '?page=nope']) (
    'falls back deterministically for invalid input %s',
    (search) => {
      expect(parseMyBotsQuery(new URLSearchParams(search))).toEqual({
        query: { view: 'installed', page: 1 }, valid: false,
      });
    },
  );

  it('serializes shareable view/page URLs without account data', () => {
    expect(serializeMyBotsQuery({ view: 'bookmarked', page: 2 })).toBe('view=bookmarked&page=2');
    expect(myBotsHref('en', { view: 'installed', page: 1 })).toBe('/en/my-bots?view=installed');
    expect(myBotsHref('zh', { view: 'developers', page: 1 })).toBe('/zh/my-bots?view=developers');
  });

  it('uses the first record value and strips unknown parameters during normalization', () => {
    const parsed = parseMyBotsQuery({
      view: ['created', 'installed'], page: ['2', '9'], userId: ['private-user'], callbackUrl: '/profile',
    });
    expect(parsed).toEqual({ query: { view: 'created', page: 2 }, valid: true });
    expect(serializeMyBotsQuery(parsed.query)).not.toMatch(/userId|callbackUrl|role/);
  });
});
