import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, string>) =>
      values ? `${namespace}:${key} ${Object.values(values).join(' ')}` : `${namespace}:${key}`,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));
vi.mock('@/components/public/home/home-state-panel', () => ({
  HomeStatePanel: ({ tone, message, showRetry }: { tone: string; message: string; showRetry: boolean }) =>
    createElement('div', { 'data-tone': tone, 'data-retry': showRetry ? 'yes' : 'no' }, message),
}));

import { NewsList } from '@/components/public/news/news-list';

const item = {
  id: 'news_openai_0000000000000001',
  canonicalUrl: 'https://openai.com/index/a',
  articleUrl: 'https://openai.com/index/a',
  sourceUrl: 'https://openai.com/',
  sourceName: 'OpenAI',
  title: 'New agent tooling',
  summary: 'Announcement summary.',
  publishedAt: '2026-11-30T08:00:00.000Z',
  language: 'en',
};

async function render(view: Record<string, unknown>) {
  return renderToStaticMarkup(
    (await NewsList({ locale: 'en', view: view as never })) as ReactElement,
  );
}

describe('NewsList', () => {
  it('links straight to the publisher without a relay', async () => {
    const markup = await render({
      status: 'ready',
      items: [item],
      refreshedAt: '2026-12-01T00:00:00.000Z',
      stale: false,
    });

    expect(markup).toContain('href="https://openai.com/index/a"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).toContain('news:disclaimer');
    expect(markup).not.toContain('data-tone');
  });

  it('discloses a stale refresh date while keeping the entries', async () => {
    const markup = await render({
      status: 'ready',
      items: [item],
      refreshedAt: '2026-11-30T00:00:00.000Z',
      stale: true,
    });

    expect(markup).toContain('role="status"');
    expect(markup).toContain('news:stale Nov 30, 2026');
    expect(markup).toContain('New agent tooling');
  });

  it('offers a retry when the feeds are empty', async () => {
    const markup = await render({
      status: 'empty',
      items: [],
      refreshedAt: '2026-12-01T00:00:00.000Z',
      stale: false,
    });

    expect(markup).toContain('data-tone="empty"');
    expect(markup).toContain('data-retry="yes"');
    expect(markup).toContain('news:empty');
  });

  it('offers a retry when every feed failed', async () => {
    const markup = await render({ status: 'unavailable', items: [], refreshedAt: null, stale: false });

    expect(markup).toContain('data-tone="unavailable"');
    expect(markup).toContain('news:unavailable');
  });
});
