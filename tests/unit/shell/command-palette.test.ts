import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}:${key}`,
  useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children?: ReactNode; href: string }) =>
    createElement('a', { href }, children),
  useRouter: () => ({ push: vi.fn(), refresh: () => undefined }),
}));

import {
  CommandPalette,
  detectPlatform,
  filterSuggestions,
  nextActiveIndex,
  paletteKeyAction,
  searchFallbackHref,
  shortcutsFor,
  type Suggestion,
} from '@/components/public/command-palette';
import { SearchEntry } from '@/components/public/search-entry';

const suggestions: Suggestion[] = [
  { kind: 'bot', label: 'Repo Pilot', href: '/bots/repo-pilot' },
  { kind: 'page', label: 'Leaderboard', href: '/leaderboard' },
];

describe('command palette helpers', () => {
  it('matches suggestions on the trimmed, case-insensitive term', () => {
    expect(filterSuggestions('', suggestions)).toHaveLength(2);
    expect(filterSuggestions('  repo ', suggestions)).toHaveLength(1);
    expect(filterSuggestions('leader', suggestions)).toHaveLength(1);
    expect(filterSuggestions('zzz', suggestions)).toHaveLength(0);
  });

  it('shows the command key on Apple platforms and ctrl elsewhere', () => {
    expect(shortcutsFor('mac')).toEqual({ toggle: '⌘K', inline: '/' });
    expect(shortcutsFor('other')).toEqual({ toggle: 'Ctrl K', inline: '/' });
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('mac');
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0)')).toBe('other');
  });

  it('toggles on the modifier shortcut and opens on the slash key', () => {
    expect(paletteKeyAction({ key: 'k', metaKey: true })).toBe('toggle');
    expect(paletteKeyAction({ key: 'K', ctrlKey: true })).toBe('toggle');
    expect(paletteKeyAction({ key: '/' })).toBe('open');
    expect(paletteKeyAction({ key: '/', editable: true })).toBeNull();
    expect(paletteKeyAction({ key: 'a' })).toBeNull();
  });

  it('wraps the active option when arrowing through the list', () => {
    expect(nextActiveIndex('ArrowDown', 1, 3)).toBe(2);
    expect(nextActiveIndex('ArrowDown', 2, 3)).toBe(0);
    expect(nextActiveIndex('ArrowUp', 0, 3)).toBe(2);
    expect(nextActiveIndex('Enter', 0, 3)).toBe(0);
  });

  it('routes an unmatched term to the leaderboard q contract', () => {
    expect(searchFallbackHref('gmail')).toBe('/leaderboard?q=gmail');
    expect(searchFallbackHref('  a b  ')).toBe('/leaderboard?q=a%20b');
    expect(searchFallbackHref('   ')).toBeNull();
  });
});

describe('CommandPalette markup', () => {
  it('lists the quick links as keyboard-selectable options before any query', () => {
    const markup = renderToStaticMarkup(
      createElement(CommandPalette, { onClose: () => undefined, locale: 'en' }),
    );

    expect(markup).toContain('<dialog');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('maxLength="100"');
    expect(markup).toContain('role="listbox"');
    expect((markup.match(/role="option"/g) ?? []).length).toBeGreaterThanOrEqual(5);
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('search:hint');
  });
});

describe('SearchEntry', () => {
  it('advertises the palette shortcuts instead of a bare input', () => {
    const markup = renderToStaticMarkup(createElement(SearchEntry));

    expect(markup).toContain('aria-keyshortcuts="Meta+K Control+K"');
    expect(markup).toContain('<kbd');
    expect(markup).toContain('search:open');
    expect(markup).not.toContain('<form');
    expect(markup).not.toContain('<input');
  });
});
