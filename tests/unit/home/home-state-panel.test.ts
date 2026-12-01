import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { resolveHomeState } from '@/components/public/home/home-state';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    createElement('a', { href }, children),
  useRouter: () => ({ refresh: () => undefined }),
}));

import { HomeStatePanel } from '@/components/public/home/home-state-panel';

function renderPanel(
  locale: 'en' | 'zh',
  props: Parameters<typeof HomeStatePanel>[0],
): string {
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale, messages: locale === 'en' ? en : zh, timeZone: 'UTC' },
    createElement(HomeStatePanel, props),
  ));
}

describe('resolveHomeState', () => {
  it('prefers the unavailable tone over an empty list', () => {
    expect(resolveHomeState({
      hasRows: false,
      data: null,
      stale: false,
      unavailable: true,
      labels: { empty: 'empty', unavailable: 'unavailable', stale: 'stale' },
    })).toEqual({ tone: 'unavailable', message: 'unavailable', showRetry: true });
  });

  it('labels a loaded but empty snapshot as empty and still offers retry', () => {
    expect(resolveHomeState({
      hasRows: false,
      data: { updatedAtUtc: '2026-12-01T00:05:00.000Z' },
      stale: false,
      unavailable: false,
      labels: { empty: 'empty', unavailable: 'unavailable', stale: 'stale' },
    })).toEqual({ tone: 'empty', message: 'empty', showRetry: true });
  });

  it('keeps the stale tone informational and carries the delayed date', () => {
    expect(resolveHomeState({
      hasRows: true,
      data: { updatedAtUtc: '2026-12-01T00:05:00.000Z' },
      stale: true,
      unavailable: false,
      labels: { empty: 'empty', unavailable: 'unavailable', stale: '延迟至 {date}' },
      formatDate: () => 'Dec 01, 2026',
    })).toEqual({ tone: 'stale', message: '延迟至 Dec 01, 2026', showRetry: false });
  });

  it('returns none when rows are present and fresh', () => {
    expect(resolveHomeState({
      hasRows: true,
      data: { updatedAtUtc: '2026-12-01T00:05:00.000Z' },
      stale: false,
      unavailable: false,
      labels: { empty: 'empty', unavailable: 'unavailable', stale: 'stale' },
    })).toBeNull();
  });
});

describe('HomeStatePanel', () => {
  it('announces unavailable and empty states through a live region plus a retry button', () => {
    const markup = renderPanel('en', {
      tone: 'unavailable',
      message: en.home.topUnavailable,
      showRetry: true,
    });

    expect(markup).toContain('role="status"');
    expect(markup).toContain('Top Bots could not be loaded from the current snapshot.');
    expect(markup).toContain('data-home-retry');
    expect(markup).toContain('Retry');
    expect(markup).toContain('min-h-');
  });

  it('renders no button when the state is informational', () => {
    const markup = renderPanel('zh', {
      tone: 'stale',
      message: zh.home.staleNote.replace('{date}', '2026年12月01日'),
      showRetry: false,
    });

    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('<button');
    expect(markup).toContain('数据延迟至');
  });

  it('uses the accent treatment for stale so it reads as degraded, not failed', () => {
    const stale = renderPanel('en', { tone: 'stale', message: 'x', showRetry: false });
    const failed = renderPanel('en', { tone: 'unavailable', message: 'x', showRetry: true });

    expect(stale).toContain('bg-app-accent-soft');
    expect(failed).toContain('bg-app-surface-subtle');
    expect(stale).not.toBe(failed);
  });
});
