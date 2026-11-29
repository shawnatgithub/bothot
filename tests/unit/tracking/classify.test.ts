import { describe, expect, it } from 'vitest';
import {
  classifyEntry,
  hasInternalCookie,
  isBotUserAgent,
  isHeadlessBrowser,
  isTeamRole,
  normalizeSessionId,
  sanitizeReferrer,
} from '../../../src/lib/tracking/classify';

const base = {
  botId: 'bot-1',
  sourcePage: 'detail',
  navSource: 'external',
  locale: 'en',
} as const;

describe('tracking classification', () => {
  it.each([
    ['board', 'external', 'organic'],
    ['detail', 'board', 'organic'],
    ['detail', 'search', 'organic'],
    ['detail', 'filter', 'organic'],
    ['detail', 'external', 'direct'],
  ] as const)('classifies %s/%s as %s', (sourcePage, navSource, expected) => {
    expect(classifyEntry({ ...base, sourcePage, navSource })).toBe(expected);
  });

  it('removes query, hash and userinfo from referrers', () => {
    expect(sanitizeReferrer('https://user:pass@example.com/path?q=secret#hash')).toBe(
      'https://example.com/path',
    );
    expect(sanitizeReferrer('javascript:alert(1)')).toBeNull();
    expect(sanitizeReferrer(undefined)).toBeNull();
  });

  it('normalizes sessions and detects automated or internal traffic', () => {
    expect(normalizeSessionId('  session-1  ')).toBe('session-1');
    expect(normalizeSessionId('   ')).toBeNull();
    expect(isHeadlessBrowser(true, 'Mozilla/5.0')).toBe(true);
    expect(isHeadlessBrowser(false, 'Mozilla/5.0 HeadlessChrome/120')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0')).toBe(false);
    expect(hasInternalCookie('theme=dark; bothot_internal=1; other=2')).toBe(true);
    expect(hasInternalCookie('bothot_internal=10')).toBe(false);
    expect(isTeamRole('admin')).toBe(true);
    expect(isTeamRole('user')).toBe(false);
    expect(isTeamRole(null)).toBe(false);
  });
});
