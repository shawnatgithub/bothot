import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let sessionStatus: 'authenticated' | 'unauthenticated' | 'loading' = 'unauthenticated';
const openLogin = vi.fn();

vi.mock('next-auth/react', () => ({
  useSession: () => ({
    data: sessionStatus === 'authenticated' ? { user: { id: 'u1' } } : null,
    status: sessionStatus,
  }),
}));
vi.mock('@/components/public/login-dialog-provider', () => ({
  useLoginDialog: () => ({ openLogin }),
}));
vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}:${key}`,
  useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href, ...rest }: { children?: unknown; href: string } & Record<string, unknown>) =>
    createElement('a', { href, ...rest }, children),
  usePathname: () => '/en',
}));

import { InlinePrimaryNav } from '@/components/public/site-nav-parts';
import {
  PRIMARY_NAV_ITEMS,
  loginCallbackPath,
  needsLoginPrompt,
} from '@/components/public/site-header';

function nav(): string {
  return renderToStaticMarkup(createElement(InlinePrimaryNav));
}

describe('gated navigation entries', () => {
  it('renders a login prompt instead of a link to the account pages when signed out', () => {
    sessionStatus = 'unauthenticated';
    const markup = nav();

    expect(markup).not.toContain('href="/my-bots"');
    expect(markup).not.toContain('href="/profile"');
    expect(markup.match(/<button/g)).toHaveLength(2);
    expect(markup).toContain('nav:myBots');
    expect(markup).toContain('nav:profile');
    expect(markup).toContain('href="/leaderboard"');
  });

  it('renders real links once the session is authenticated', () => {
    sessionStatus = 'authenticated';
    const markup = nav();

    expect(markup).not.toContain('<button');
    for (const href of ['/leaderboard', '/my-bots', '/square', '/profile']) {
      expect(markup).toContain(`href="${href}"`);
    }
  });

  it('keeps every entry navigable while the session is still loading', () => {
    sessionStatus = 'loading';
    const markup = nav();

    expect(markup).toContain('href="/my-bots"');
    expect(markup).toContain('href="/profile"');
  });

  it('only gates entries that declare a session requirement', () => {
    for (const item of PRIMARY_NAV_ITEMS) {
      const gated = needsLoginPrompt(item, 'unauthenticated');
      expect(gated).toBe(item.href === '/my-bots' || item.href === '/profile');
    }
    expect(needsLoginPrompt({ key: 'myBots', href: '/my-bots' }, 'authenticated')).toBe(false);
    expect(needsLoginPrompt({ key: 'myBots', href: '/my-bots' }, 'loading')).toBe(false);
  });

  it('sends the login dialog back to the localized target page', () => {
    expect(loginCallbackPath('en', '/my-bots')).toBe('/en/my-bots');
    expect(loginCallbackPath('zh', '/profile')).toBe('/zh/profile');
    expect(loginCallbackPath('en', '/')).toBe('/en');
  });
});
