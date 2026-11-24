import { describe, expect, it } from 'vitest';
import { resolveLocale } from '../../src/i18n/routing';

describe('resolveLocale', () => {
  it('prefers an explicitly supported locale over the request segment', () => {
    expect(resolveLocale('zh', 'en')).toBe('zh');
  });

  it('uses the request segment when no explicit locale is provided', () => {
    expect(resolveLocale(undefined, 'zh')).toBe('zh');
  });

  it('falls back to the default locale when neither value is provided', () => {
    expect(resolveLocale(undefined, undefined)).toBe('en');
  });

  it('falls back to the default locale for an unsupported explicit locale', () => {
    expect(resolveLocale('fr', 'zh')).toBe('en');
  });
});
