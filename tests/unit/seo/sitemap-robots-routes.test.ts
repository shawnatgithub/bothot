import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sitemapBoundary = vi.hoisted(() => ({ getPublicSitemapSlugs: vi.fn() }));
const requestBoundary = vi.hoisted(() => ({ connection: vi.fn<() => Promise<void>>() }));
vi.mock('@/lib/public-api/sitemap', () => sitemapBoundary);
vi.mock('next/server', () => ({ connection: requestBoundary.connection }));

import sitemap from '@/app/sitemap';
import robots from '@/app/robots';

beforeEach(() => {
  vi.resetAllMocks();
  requestBoundary.connection.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

function blocksPath(pathname: string, rules: string[]): boolean {
  return rules.some((rule) => rule.endsWith('$')
    ? pathname === rule.slice(0, -1)
    : pathname.startsWith(rule));
}

describe('root sitemap and robots', () => {
  it('defers sitemap data loading until the request boundary', async () => {
    let releaseRequest!: () => void;
    const pendingRequest = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    requestBoundary.connection.mockReturnValue(pendingRequest);
    sitemapBoundary.getPublicSitemapSlugs.mockResolvedValue([]);

    const result = sitemap();

    expect(requestBoundary.connection).toHaveBeenCalledOnce();
    expect(sitemapBoundary.getPublicSitemapSlugs).not.toHaveBeenCalled();

    releaseRequest();
    await expect(result).resolves.toHaveLength(22);
  });

  it('blocks the account center without prefix-blocking methodology', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const result = robots();
    const rules = Array.isArray(result.rules) ? [] : result.rules.disallow ?? [];

    expect(blocksPath('/en/me', rules)).toBe(true);
    expect(blocksPath('/en/me/tab', rules)).toBe(true);
    expect(blocksPath('/zh/me', rules)).toBe(true);
    expect(blocksPath('/en/profile', rules)).toBe(true);
    expect(blocksPath('/en/profile/tab', rules)).toBe(true);
    expect(blocksPath('/zh/profile', rules)).toBe(true);
    expect(blocksPath('/en/my-bots', rules)).toBe(true);
    expect(blocksPath('/en/my-bots/child', rules)).toBe(true);
    expect(blocksPath('/zh/my-bots', rules)).toBe(true);
    expect(blocksPath('/zh/my-bots/child', rules)).toBe(true);
    expect(blocksPath('/zh/my-botshelf', rules)).toBe(false);
    expect(blocksPath('/en/methodology', rules)).toBe(false);
    expect(blocksPath('/zh/methodology', rules)).toBe(false);
  });

  it('emits bilingual static pages and indexable detail alternates only', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    sitemapBoundary.getPublicSitemapSlugs.mockResolvedValue(['example-bot']);

    const entries = await sitemap();
    expect(entries).toHaveLength(24);
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/en/news',
      changeFrequency: 'daily',
      alternates: {
        languages: {
          en: 'https://bothot.test/en/news',
          'zh-Hans': 'https://bothot.test/zh/news',
          'x-default': 'https://bothot.test/en/news',
        },
      },
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/en/',
      alternates: {
        languages: {
          en: 'https://bothot.test/en/',
          'zh-Hans': 'https://bothot.test/zh/',
          'x-default': 'https://bothot.test/en/',
        },
      },
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/en/leaderboard',
      alternates: {
        languages: {
          en: 'https://bothot.test/en/leaderboard',
          'zh-Hans': 'https://bothot.test/zh/leaderboard',
          'x-default': 'https://bothot.test/en/leaderboard',
        },
      },
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/en/square',
      changeFrequency: 'daily',
      alternates: {
        languages: {
          en: 'https://bothot.test/en/square',
          'zh-Hans': 'https://bothot.test/zh/square',
          'x-default': 'https://bothot.test/en/square',
        },
      },
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/zh/square',
      changeFrequency: 'daily',
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/zh/bots/example-bot',
      alternates: {
        languages: {
          en: 'https://bothot.test/en/bots/example-bot',
          'zh-Hans': 'https://bothot.test/zh/bots/example-bot',
          'x-default': 'https://bothot.test/en/bots/example-bot',
        },
      },
    }));
    expect(entries.some((entry) => /[?]|\/api\/|\/admin\/|\/submit(?:\/|$)|\/appeal\/|\/(?:me|profile|my-bots)(?:\/|$)/.test(entry.url))).toBe(false);
  });

  it('allows public pages, blocks private/API routes, and advertises an absolute sitemap', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    expect(robots()).toEqual({
      rules: {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/admin/',
          '/en/me$',
          '/en/me/',
          '/zh/me$',
          '/zh/me/',
          '/en/profile$',
          '/en/profile/',
          '/zh/profile$',
          '/zh/profile/',
          '/en/my-bots$',
          '/en/my-bots/',
          '/zh/my-bots$',
          '/zh/my-bots/',
          '/en/submit',
          '/zh/submit',
          '/en/appeal/',
          '/zh/appeal/',
        ],
      },
      sitemap: 'https://bothot.test/sitemap.xml',
    });
  });
});
