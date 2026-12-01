import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => {
    const translate = (key: string) => `${namespace}:${key}`;
    return Object.assign(translate, {
      rich: (key: string, tags: Record<string, (chunks: ReactNode) => ReactNode>) =>
        tags.network?.(`${namespace}:${key}`) ?? `${namespace}:${key}`,
    });
  },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));

import { SiteFooter } from '@/components/public/site-footer';

function footer(): string {
  return renderToStaticMarkup(createElement(SiteFooter) as never);
}

describe('SiteFooter navigation', () => {
  it('groups the discover, product and legal entries in one three-column nav', () => {
    const markup = footer();
    const nav = markup.match(/<nav aria-label="footer:discover"[\s\S]*?<\/nav>/)?.[0] ?? '';

    expect(nav).toContain('data-columns="3"');
    for (const href of ['/new', '/trending', '/news', '/methodology']) {
      expect(nav).toContain(`href="${href}"`);
    }
    for (const href of ['/leaderboard', '/my-bots', '/square', '/profile', '/submit']) {
      expect(nav).toContain(`href="${href}"`);
    }
    for (const href of ['/privacy', '/terms', '/disclaimer', '/contact']) {
      expect(nav).toContain(`href="${href}"`);
    }
    expect(nav).not.toContain('href="/"');
  });

  it('keeps the disclaimer, image credits and independence line', () => {
    const markup = footer();

    expect(markup).toContain('footer:disclaimer');
    expect(markup).toContain('footer:imageCredits');
    expect(markup).toContain('footer:independent');
    expect(markup).toContain('https://commons.wikimedia.org/wiki/File:');
  });
});
