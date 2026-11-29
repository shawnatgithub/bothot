import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_SQUARE_PAGE,
  SQUARE_PAGE_SIZE,
  parseSquareQuery,
  serializeSquareQuery,
  shouldNoindexSquare,
  toSquareLeaderboardQuery,
} from '@/components/public/square/square-query';
import { buildSquareMetadata } from '@/components/public/square/square-metadata';
import { INDEXABLE_ROBOTS, NO_INDEX_ROBOTS } from '@/components/public/seo-url';

afterEach(() => vi.unstubAllEnvs());

describe('Square query', () => {
  it('uses deterministic defaults and serializes a clean base URL', () => {
    const parsed = parseSquareQuery(new URLSearchParams());

    expect(parsed).toEqual({ query: { page: 1 }, valid: true });
    expect(serializeSquareQuery(parsed.query)).toBe('');
    expect(toSquareLeaderboardQuery(parsed.query, 'en')).toEqual({
      board: 'all_time',
      locale: 'en',
      page: 1,
      redPage: 1,
      pageSize: SQUARE_PAGE_SIZE,
    });
  });

  it('trims supported values, uses the first duplicate, and ignores identity overrides', () => {
    const parsed = parseSquareQuery(new URLSearchParams([
      ['q', '  research helper  '],
      ['q', 'ignored duplicate'],
      ['category', ' office '],
      ['safetyLevel', 'green'],
      ['page', '3'],
      ['userId', 'private-user'],
      ['role', 'admin'],
      ['identity', 'other-user'],
      ['onlyLowRisk', 'true'],
      ['redPage', '99'],
      ['pageSize', '50'],
    ]));

    expect(parsed).toEqual({
      query: { q: 'research helper', category: 'office', safetyLevel: 'green', page: 3 },
      valid: true,
    });
    expect(serializeSquareQuery(parsed.query)).toBe('q=research+helper&category=office&safetyLevel=green&page=3');
    expect(toSquareLeaderboardQuery(parsed.query, 'zh')).toEqual({
      board: 'all_time',
      locale: 'zh',
      q: 'research helper',
      category: 'office',
      safetyLevel: 'green',
      page: 3,
      redPage: 3,
      pageSize: SQUARE_PAGE_SIZE,
    });
  });

  it.each([
    ['q', 'x'.repeat(101)],
    ['category', 'x'.repeat(65)],
    ['safetyLevel', 'unknown'],
    ['page', '0'],
    ['page', '1.5'],
    ['page', 'NaN'],
    ['page', String(MAX_SQUARE_PAGE + 1)],
  ])('rejects the invalid %s value without accepting an unsafe override', (key, value) => {
    const parsed = parseSquareQuery(new URLSearchParams(`${key}=${value}`));

    expect(parsed.valid).toBe(false);
    expect(parsed.query).toEqual({ page: 1 });
  });

  it('keeps independently valid filters when one supported value is invalid', () => {
    const parsed = parseSquareQuery(new URLSearchParams('q=helper&page=0&category=research'));

    expect(parsed).toEqual({
      query: { q: 'helper', category: 'research', page: 1 },
      valid: false,
    });
  });

  it('accepts the bounded maximum and treats whitespace-only search as absent', () => {
    const parsed = parseSquareQuery(new URLSearchParams(`q=%20%20&page=${MAX_SQUARE_PAGE}`));

    expect(parsed).toEqual({ query: { page: MAX_SQUARE_PAGE }, valid: true });
    expect(serializeSquareQuery(parsed.query)).toBe(`page=${MAX_SQUARE_PAGE}`);
  });

  it.each([
    'q=helper',
    'category=office',
    'safetyLevel=red',
    'page=2',
    'page=invalid',
    'q=',
    'q=%20',
    'category=',
    'safetyLevel=',
    'page=1',
  ])('marks supported non-base input %j as noindex', (search) => {
    expect(shouldNoindexSquare(new URLSearchParams(search))).toBe(true);
  });

  it('does not let ignored identity parameters create an account-indexing state', () => {
    expect(shouldNoindexSquare(new URLSearchParams('userId=user-1&role=admin'))).toBe(false);
    expect(shouldNoindexSquare(new URLSearchParams())).toBe(false);
  });
});

describe('Square metadata', () => {
  it.each(['en', 'zh'] as const)('canonicalizes indexable %s Square to its localized base with hreflang', (locale) => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = buildSquareMetadata({
      locale,
      searchParams: new URLSearchParams(),
      title: 'Bot Square | BotHot',
      description: 'Discover public Bots.',
      imageAlt: 'Bot Square',
    });

    expect(metadata.robots).toEqual(INDEXABLE_ROBOTS);
    expect(metadata.alternates?.canonical?.toString()).toBe(`https://bothot.test/${locale}/square`);
    expect(metadata.alternates?.languages).toEqual({
      en: 'https://bothot.test/en/square',
      'zh-Hans': 'https://bothot.test/zh/square',
      'x-default': 'https://bothot.test/en/square',
    });
  });

  it('keeps the localized base canonical while making filtered URLs noindex', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = buildSquareMetadata({
      locale: 'zh',
      searchParams: new URLSearchParams('q=helper&page=2'),
      title: 'Bot 广场 | BotHot',
      description: '发现公开 Bot。',
      imageAlt: 'Bot 广场',
    });

    expect(metadata.robots).toEqual(NO_INDEX_ROBOTS);
    expect(metadata.alternates?.canonical?.toString()).toBe('https://bothot.test/zh/square');
    expect(metadata.openGraph?.url?.toString()).toBe('https://bothot.test/zh/square');
  });
});
