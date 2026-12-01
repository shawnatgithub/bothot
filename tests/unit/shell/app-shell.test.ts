import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let pathname = '/en';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/components/public/site-navbar', () => ({
  SiteNavbar: () => createElement('div', { 'data-part': 'navbar' }),
}));
vi.mock('@/components/public/app-sidebar', () => ({
  AppSidebar: () => createElement('div', { 'data-part': 'sidebar' }),
}));

import { PublicAppShell } from '@/components/public/app-shell';
import { isCanvasPath } from '@/components/public/nav-mode';

function shell(): string {
  return renderToStaticMarkup(
    createElement(PublicAppShell, null, createElement('main', null, 'page')) as ReactElement,
  );
}

describe('PublicAppShell navigation mode', () => {
  it('drops the left rail and centres a full-width canvas on the homepage', () => {
    for (const route of ['/', '/en', '/zh', '/en/']) {
      pathname = route;
      const markup = shell();

      expect(markup).toContain('data-part="navbar"');
      expect(markup).not.toContain('data-part="sidebar"');
      expect(markup).toContain('max-w-[var(--app-content-width)]');
      expect(markup).not.toContain('lg:pl-[var(--app-sidebar-width)]');
    }
  });

  it('keeps the sidebar shell on workspace routes', () => {
    for (const route of ['/en/leaderboard', '/zh/square', '/en/my-bots', '/en/profile']) {
      pathname = route;
      const markup = shell();

      expect(markup).toContain('data-part="sidebar"');
      expect(markup).not.toContain('data-part="navbar"');
      expect(markup).toContain('lg:pl-[var(--app-sidebar-width)]');
    }
  });

  it('renders the page content exactly once in either mode', () => {
    pathname = '/zh';
    expect(shell().match(/<main>/g)).toHaveLength(1);
    pathname = '/zh/news';
    expect(shell().match(/<main>/g)).toHaveLength(1);
  });
});

describe('isCanvasPath', () => {
  it('only matches the locale root', () => {
    expect(isCanvasPath('/')).toBe(true);
    expect(isCanvasPath('/zh')).toBe(true);
    expect(isCanvasPath('/en/')).toBe(true);
    expect(isCanvasPath('/en/news')).toBe(false);
    expect(isCanvasPath('/zh/leaderboard')).toBe(false);
  });
});
