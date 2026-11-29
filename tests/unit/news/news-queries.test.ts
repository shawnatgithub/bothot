import { describe, expect, it, beforeEach, vi } from 'vitest';
import { NEWS_NOW } from '../../fixtures/news';

const boundary = vi.hoisted(() => ({
  article: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  source: {
    findMany: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({
  prisma: {
    newsArticle: boundary.article,
    newsSource: boundary.source,
  },
}));

import {
  getHotNews,
  getNewsList,
  getPublicNewsSources,
  registerNewsClick,
} from '@/lib/news/queries';

function articleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'article-1',
    title: 'Agent automation toolkit ships',
    summary: 'Summary text',
    url: 'https://example.com/toolkit/',
    imageUrl: null,
    author: null,
    publishedAt: new Date('2026-11-23T10:00:00.000Z'),
    language: 'en',
    topic: 'agent',
    source: { name: 'OpenAI', nameZh: null },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('getNewsList', () => {
  it('pages with keyset cursor and returns nextCursor when more rows exist', async () => {
    const rows = Array.from({ length: 3 }, (_, index) => articleRow({ id: `article-${index}` }));
    boundary.article.findMany.mockResolvedValueOnce(rows);

    const page = await getNewsList({ limit: 2 });

    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeTruthy();
    // cursor = base64url(publishedAt|id)
    const decoded = Buffer.from(page.nextCursor!, 'base64url').toString('utf8');
    expect(decoded).toBe('2026-11-23T10:00:00.000Z|article-1');
  });

  it('decodes cursors into a publishedAt/id keyset filter', async () => {
    boundary.article.findMany.mockResolvedValueOnce([]);
    const cursor = Buffer.from('2026-11-23T10:00:00.000Z|article-1', 'utf8').toString('base64url');

    await getNewsList({ topic: 'agent', cursor });

    expect(boundary.article.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'approved',
        topic: 'agent',
        OR: [
          { publishedAt: { lt: new Date('2026-11-23T10:00:00.000Z') } },
          { publishedAt: new Date('2026-11-23T10:00:00.000Z'), id: { lt: 'article-1' } },
        ],
      }),
      take: 21,
    }));
  });

  it('treats malformed cursors as a fresh start', async () => {
    boundary.article.findMany.mockResolvedValueOnce([]);

    await getNewsList({ cursor: 'not-a-cursor-value!!' });

    expect(boundary.article.findMany).toHaveBeenCalledWith(expect.not.objectContaining({
      where: expect.objectContaining({ OR: expect.anything() }),
    }));
  });

  it('clamps the requested limit into 1..50', async () => {
    boundary.article.findMany.mockResolvedValueOnce([]);
    await getNewsList({ limit: 500 });
    expect(boundary.article.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 51 }));

    boundary.article.findMany.mockClear();
    boundary.article.findMany.mockResolvedValueOnce([]);
    await getNewsList({ limit: 0 });
    expect(boundary.article.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 2 }));
  });
});

describe('getHotNews', () => {
  it('orders the hot window by clicks then recency', async () => {
    const rows = [articleRow({ id: 'hot-1' }), articleRow({ id: 'hot-2' })];
    boundary.article.findMany.mockResolvedValueOnce(rows);

    const items = await getHotNews({ limit: 2, now: () => NEWS_NOW });

    expect(items).toHaveLength(2);
    expect(boundary.article.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ status: 'approved', publishedAt: { gte: new Date(NEWS_NOW.getTime() - 7 * 24 * 60 * 60 * 1000) } }),
      orderBy: [{ clickCount: 'desc' }, { publishedAt: 'desc' }],
      take: 2,
    }));
  });

  it('backfills with recent approved articles when clicks are sparse', async () => {
    boundary.article.findMany
      .mockResolvedValueOnce([articleRow({ id: 'hot-1' })])
      .mockResolvedValueOnce([articleRow({ id: 'backfill-1' })]);

    const items = await getHotNews({ limit: 2, now: () => NEWS_NOW });

    expect(items.map((item) => item.id)).toEqual(['hot-1', 'backfill-1']);
    expect(boundary.article.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ id: { notIn: ['hot-1'] } }),
      take: 1,
    }));
  });
});

describe('getPublicNewsSources', () => {
  it('returns enabled sources with public metadata only', async () => {
    boundary.source.findMany.mockResolvedValueOnce([
      { slug: 'openai', name: 'OpenAI', nameZh: null, kind: 'rss', language: 'en', topicFocus: null },
    ]);

    const sources = await getPublicNewsSources();

    expect(sources).toEqual([{ slug: 'openai', name: 'OpenAI', nameZh: null, kind: 'rss', language: 'en', topicFocus: null }]);
    expect(boundary.source.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { enabled: true },
      select: expect.not.objectContaining({ feedUrl: expect.anything() }),
    }));
  });
});

describe('registerNewsClick', () => {
  it('increments only approved articles and reports acceptance', async () => {
    boundary.article.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(registerNewsClick('article-1')).resolves.toBe(true);
    expect(boundary.article.updateMany).toHaveBeenCalledWith({
      where: { id: 'article-1', status: 'approved' },
      data: { clickCount: { increment: 1 } },
    });

    boundary.article.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(registerNewsClick('missing-article')).resolves.toBe(false);
  });
});
