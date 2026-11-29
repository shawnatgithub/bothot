import { describe, expect, it } from 'vitest';
import { sanitizeCallbackPath } from '../../src/components/public/callback-path';

describe('sanitizeCallbackPath', () => {
  it.each([
    [undefined, 'en', '/en/'],
    [null, 'zh', '/zh/'],
    ['', 'en', '/en/'],
    ['/en/bots/example', 'en', '/en/bots/example'],
    ['/zh/me?tab=votes', 'zh', '/zh/me?tab=votes'],
    [
      '/zh/bots/%E6%B5%8B%E8%AF%95?tab=audit&tab=evidence#section',
      'zh',
      '/zh/bots/%E6%B5%8B%E8%AF%95?tab=audit&tab=evidence',
    ],
    ['/en/?q=gmail&page=2', 'en', '/en/?q=gmail&page=2'],
    ['/zh/me', 'unsupported', '/en/'],
  ] as const)('normalizes %j for locale %j', (input, locale, expected) => {
    expect(sanitizeCallbackPath(input, locale)).toBe(expected);
  });

  it.each([
    'https://example.test/en/',
    'http://example.test/en/',
    '//example.test/en/',
    '/en',
    '/zh/me',
    '/fr/me',
    '/en/../admin',
    '/en/%2e%2e/admin',
    '/en/..%2fadmin',
    '/en//example.test',
    '/en/\\example.test',
    '/en/%5cexample.test',
    '/en/%0d%0aLocation:%20https://example.test',
    '/en/%0d%0aLocation:evil',
    '/en/%250d%250aLocation:evil',
    '/en/%252e%252e%252fadmin',
    '/en/%252e%252e/admin',
    '/en/%252f%252fexample.test',
    '/en/%zz',
    ' /en/',
    '/en/\n',
    'https://bot@example.test/en/',
  ])('rejects unsafe or out-of-scope path %j', (input) => {
    expect(sanitizeCallbackPath(input, 'en')).toBe('/en/');
  });
});
