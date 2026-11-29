import { describe, expect, it } from 'vitest';
import { isInAppBrowser } from '../../src/components/public/browser';

describe('isInAppBrowser', () => {
  it.each([
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 MicroMessenger/8.0.49',
    'Mozilla/5.0 (Linux; Android 14) QQ/9.0.25',
    'Mozilla/5.0 (iPhone) Weibo/14.0.0',
    'Mozilla/5.0 (Linux; Android 14) TwitterAndroid/10.68.0',
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Twitter for iPhone/10.68',
  ])('detects embedded browser User-Agent %j', (userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(true);
  });

  it.each([
    null,
    '',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14) MQQBrowser/14.0.0 Mobile Safari/537.36',
  ])('does not flag ordinary browser User-Agent %j', (userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(false);
  });
});
