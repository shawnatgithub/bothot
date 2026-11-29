import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getSiteUrl,
  publicLanguagePaths,
  publicMetadata,
} from '@/components/public/seo-url';

afterEach(() => vi.unstubAllEnvs());

describe('public SEO URL policy', () => {
  it('uses the local development fallback when the site URL is empty', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(getSiteUrl().toString()).toBe('http://127.0.0.1:3000/');
  });

  it('normalizes a configured site URL and rejects unsafe origins', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', ' https://bothot.test/base/ ');
    expect(getSiteUrl().toString()).toBe('https://bothot.test/base/');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'file:///tmp/bothot');
    expect(() => getSiteUrl()).toThrow();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://user:pass@bothot.test');
    expect(() => getSiteUrl()).toThrow();
  });

  it('requires an explicit site URL in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(() => getSiteUrl()).toThrow(/NEXT_PUBLIC_SITE_URL/);
  });

  it('rejects non-loopback HTTP origins in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://bothot.test');
    expect(() => getSiteUrl()).toThrow(/HTTPS/);
  });

  it('allows explicit loopback HTTP for isolated production builds', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    expect(getSiteUrl().toString()).toBe('http://127.0.0.1:3000/');
  });

  it('builds self-canonical bilingual alternates and an English x-default', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    expect(publicLanguagePaths('/')).toEqual({
      en: '/en/',
      'zh-Hans': '/zh/',
      'x-default': '/en/',
    });
    expect(publicLanguagePaths('/bots/example/')).toEqual({
      en: '/en/bots/example',
      'zh-Hans': '/zh/bots/example',
      'x-default': '/en/bots/example',
    });

    expect(publicMetadata('zh', '/methodology', '方法', '说明', 'BotHot 排行榜与审计预览', '/opengraph-image')).toMatchObject({
      alternates: {
        canonical: 'https://bothot.test/zh/methodology',
        languages: {
          en: 'https://bothot.test/en/methodology',
          'zh-Hans': 'https://bothot.test/zh/methodology',
          'x-default': 'https://bothot.test/en/methodology',
        },
      },
      robots: { index: true, follow: true },
      openGraph: {
        type: 'website',
        siteName: 'BotHot',
        locale: 'zh_CN',
        alternateLocale: ['en_US'],
        images: [{
          url: 'https://bothot.test/zh/opengraph-image',
          alt: 'BotHot 排行榜与审计预览',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
      twitter: {
        card: 'summary_large_image',
        images: [{
          url: 'https://bothot.test/zh/opengraph-image',
          alt: 'BotHot 排行榜与审计预览',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
    });
  });

  it.each(['//evil.test/path', '/en?q=secret', '/en#fragment', '/en\\evil']) (
    'rejects unsafe public path %s',
    (pathname) => {
      expect(() => publicLanguagePaths(pathname)).toThrow();
    },
  );
});
