import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let pathname = '/';

type MockLinkProps = { href: string; children?: ReactNode } & Record<string, unknown>;

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: () => undefined }),
  Link: ({ href, children, ...rest }: MockLinkProps) =>
    createElement('a', { ...rest, href: String(href) }, children),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));
vi.mock('@/components/public/login-dialog-provider', () => ({
  useLoginDialog: () => ({ openLogin: vi.fn() }),
}));
vi.mock('@/components/public/language-switch', () => ({
  LanguageSwitch: () => createElement('span', { 'data-part': 'language' }),
}));

import { AppSidebar } from '@/components/public/app-sidebar';
import { SiteNavbar } from '@/components/public/site-navbar';
import { isActivePath } from '@/components/public/site-header';

const PRIMARY_KEYS = ['home', 'leaderboard', 'myBots', 'botSquare', 'profile'];
const SECONDARY_KEYS = ['new', 'trending', 'news', 'methodology'];

describe('SiteNavbar canvas bar', () => {
  it('exposes every primary and discover entry without a left rail', () => {
    pathname = '/';
    const markup = renderToStaticMarkup(createElement(SiteNavbar));

    for (const key of [...PRIMARY_KEYS, ...SECONDARY_KEYS]) {
      expect(markup).toContain(`>${key}<`);
    }
    expect(markup).not.toContain('w-[var(--app-sidebar-width)]');
    expect(markup).toContain('max-w-[var(--app-content-width)]');
  });

  it('marks the active entry and keeps one palette trigger per bar', () => {
    pathname = '/leaderboard';
    const markup = renderToStaticMarkup(createElement(SiteNavbar));

    expect(markup).toContain('aria-current="page"');
    expect(markup.match(/aria-keyshortcuts="Meta\+K Control\+K"/g)).toHaveLength(1);
    expect(markup).not.toContain('<form');
    expect(markup).toContain('aria-controls="mobile-navigation"');
  });
});

describe('AppSidebar rail', () => {
  it('keeps the rail with both navigation groups', () => {
    pathname = '/leaderboard';
    const markup = renderToStaticMarkup(createElement(AppSidebar));

    expect(markup).toContain('w-[var(--app-sidebar-width)]');
    for (const key of [...PRIMARY_KEYS, ...SECONDARY_KEYS]) {
      expect(markup).toContain(`>${key}<`);
    }
    expect(markup.match(/aria-label="primary"/g)).toHaveLength(1);
    expect(markup.match(/aria-label="discover"/g)).toHaveLength(1);
    expect(markup).toContain('hidden w-[var(--app-sidebar-width)] flex-col');
  });
});

describe('isActivePath', () => {
  it('treats /me as the profile entry', () => {
    expect(isActivePath('/me', '/profile')).toBe(true);
    expect(isActivePath('/square', '/profile')).toBe(false);
    expect(isActivePath('/', '/')).toBe(true);
    expect(isActivePath('/bots/alpha', '/bots')).toBe(true);
  });
});
