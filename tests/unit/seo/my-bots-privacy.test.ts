import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ getPublicSitemapSlugs: vi.fn() }));
vi.mock('@/lib/public-api/sitemap', () => boundary);
vi.mock('next/server', () => ({ connection: vi.fn(async () => undefined) }));

import robots from '@/app/robots';
import sitemap from '@/app/sitemap';

beforeEach(() => {
  vi.resetAllMocks();
  boundary.getPublicSitemapSlugs.mockResolvedValue(['public-bot']);
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
});

describe('MyBots crawler privacy', () => {
  it('disallows exact and child EN/ZH MyBots boundaries without blocking public prefixes', () => {
    const result = robots();
    const rules = Array.isArray(result.rules) ? [] : result.rules.disallow ?? [];
    const blocks = (path: string) => rules.some((rule) => rule.endsWith('$')
      ? path === rule.slice(0, -1)
      : path.startsWith(rule));
    for (const path of ['/en/my-bots', '/en/my-bots/', '/en/my-bots/child', '/zh/my-bots', '/zh/my-bots/child']) {
      expect(blocks(path), path).toBe(true);
    }
    expect(blocks('/en/methodology')).toBe(false);
    expect(blocks('/zh/my-botshelf')).toBe(false);
  });

  it('keeps every MyBots URL out of the sitemap', async () => {
    const entries = await sitemap();
    expect(entries.some((entry) => /\/my-bots(?:\/|\?|$)/.test(entry.url))).toBe(false);
    expect(entries.some((entry) => entry.url.endsWith('/en/bots/public-bot'))).toBe(true);
  });
});
