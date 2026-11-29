import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { newsItem } from '../../fixtures/news';
import { HomeNewsSection } from '@/components/public/home/home-news';

function renderNews(
  locale: 'en' | 'zh',
  view: {
    status: 'ready' | 'empty' | 'unavailable';
    items: ReturnType<typeof newsItem>[];
    refreshedAt: string | null;
    stale: boolean;
  },
): string {
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale, messages: locale === 'en' ? en : zh, timeZone: 'UTC' },
    createElement(HomeNewsSection, { locale, news: view }),
  ));
}

const ready = {
  status: 'ready' as const,
  items: [
    newsItem(),
    newsItem({
      id: 'news_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFH',
      canonicalUrl: 'https://github.blog/changelog/copilot-agent/',
      articleUrl: 'https://github.blog/changelog/copilot-agent/',
      title: 'GitHub Copilot agent update',
      summary: 'GitHub adds agent workflows for Copilot.',
      sourceName: 'GitHub Changelog',
      sourceUrl: 'https://github.blog/changelog/',
      publishedAt: '2026-11-23T08:30:00.000Z',
    }),
  ],
  refreshedAt: '2026-11-24T12:00:00.000Z',
  stale: false,
};

describe('home official news presentation', () => {
  it('renders real source, date, summary, and direct external article links', () => {
    const markup = renderNews('en', ready);

    expect((markup.match(/<article/g) ?? []).length).toBe(2);
    expect(markup).toContain('New agent automation tools');
    expect(markup).toContain('OpenAI describes new tools for agent automation.');
    expect(markup).toContain('OpenAI');
    expect(markup).toContain('Nov 23, 2026');
    expect(markup).toContain('dateTime="2026-11-23T10:00:00.000Z"');
    expect(markup).toContain('href="https://openai.com/news/agent-automation/"');
    expect(markup).toContain('target="_blank" rel="noopener"');
    expect(markup).toContain('Read article');
    expect(markup).toContain('GitHub Changelog');
    expect(markup).not.toContain('Official-source news collection is being prepared');
  });

  it('keeps English source summaries labelled as source language on the Chinese page', () => {
    const markup = renderNews('zh', ready);

    expect(markup).toContain('英文来源摘要（非中文翻译）');
    expect(markup).toContain('OpenAI describes new tools for agent automation.');
    expect(markup).toContain('2026年11月23日');
    expect(markup).toContain('阅读原文');
    expect(markup).not.toContain('机器翻译');
  });

  it('escapes source-provided markup instead of rendering it', () => {
    const markup = renderNews('en', {
      ...ready,
      items: [newsItem({
        title: '<img src=x onerror="alert(1)">',
        summary: '<script>window.private = true</script>',
      })],
    });

    expect(markup).not.toContain('<script>');
    expect(markup).not.toContain('<img src=x');
    expect(markup).toContain('&lt;script&gt;');
    expect(markup).toContain('&lt;img src=x');
  });

  it('shows distinct honest empty and unavailable states', () => {
    const empty = renderNews('en', {
      status: 'empty', items: [], refreshedAt: null, stale: false,
    });
    const unavailable = renderNews('en', {
      status: 'unavailable', items: [], refreshedAt: null, stale: false,
    });

    expect(empty).toContain('No relevant official-source news is available yet.');
    expect(empty).toContain('role="status"');
    expect(unavailable).toContain(
      'Official-source news is temporarily unavailable. Bot rankings and categories remain available.',
    );
    expect(unavailable).toContain('role="status"');
    expect(unavailable).not.toBe(empty);
  });

  it('keeps cached stories visible with an explicit stale-refresh notice', () => {
    const markup = renderNews('en', {
      ...ready,
      stale: true,
    });

    expect(markup).toContain('Nov 24, 2026');
    expect(markup).toContain('Live collection is delayed.');
    expect(markup).toContain('New agent automation tools');
    expect(markup).toContain('role="status"');
  });

  it('never renders more than the six home stories', () => {
    const markup = renderNews('en', {
      ...ready,
      items: Array.from({ length: 9 }, (_, index) => newsItem({
        id: `news_${String(index).padStart(40, '0')}ABCDEFG`,
        canonicalUrl: `https://openai.com/news/story-${index}/`,
        articleUrl: `https://openai.com/news/story-${index}/`,
        title: `Story ${index}`,
      })),
    });

    expect((markup.match(/<article/g) ?? []).length).toBe(6);
    expect(markup).toContain('Story 5');
    expect(markup).not.toContain('Story 6');
  });
});
