import { describe, expect, it, beforeEach, vi } from 'vitest';
import { NEWS_NOW } from '../../fixtures/news';

const boundary = vi.hoisted(() => ({
  auditCreate: vi.fn(),
  refresh: vi.fn(),
}));

const database = vi.hoisted(() => ({
  newsSource: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  newsArticle: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    groupBy: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  newsFetchLog: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ prisma: { ...database, adminAuditLog: { create: boundary.auditCreate } } }));
vi.mock('@/lib/rbac', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/rbac')>(),
}));
vi.mock('@/lib/news/store', () => ({ refreshOfficialNews: boundary.refresh }));

import {
  createNewsSource,
  deleteNewsSource,
  listAdminFetchLogs,
  listAdminNewsArticles,
  listAdminNewsSources,
  runManualFetch,
  setNewsArticleStatus,
  updateNewsSource,
} from '@/lib/news/admin';

const sourceRow = {
  id: 'src-1',
  slug: 'openai',
  name: 'OpenAI',
  nameZh: null,
  kind: 'rss',
  feedUrl: 'https://openai.com/news/rss.xml',
  siteUrl: 'https://openai.com/',
  language: 'en',
  topicFocus: null,
  config: null,
  autoApprove: true,
  enabled: true,
  fetchIntervalMin: 30,
  maxItemsPerFetch: 20,
  lastFetchedAt: null,
  lastStatus: null,
  lastError: null,
  createdAt: NEWS_NOW,
  updatedAt: NEWS_NOW,
};

const validPayload = {
  slug: 'techcrunch-ai',
  name: 'TechCrunch AI',
  nameZh: null,
  kind: 'rss',
  feedUrl: 'https://techcrunch.com/category/artificial-intelligence/feed/',
  siteUrl: null,
  language: 'en',
  topicFocus: null,
  config: null,
  autoApprove: true,
  enabled: true,
  fetchIntervalMin: 60,
  maxItemsPerFetch: 20,
};

beforeEach(() => {
  vi.clearAllMocks();
  boundary.auditCreate.mockResolvedValue({});
});

describe('news source CRUD', () => {
  it('creates a source, records audit, and returns counts', async () => {
    database.newsSource.findUnique.mockResolvedValueOnce(null);
    database.newsSource.create.mockResolvedValueOnce({ ...sourceRow, ...validPayload, id: 'src-9' });

    const created = await createNewsSource('user-1', validPayload);

    expect(created.slug).toBe('techcrunch-ai');
    expect(created.articleCount).toBe(0);
    expect(boundary.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'news.manage', entityType: 'news_source' }),
    }));
  });

  it('rejects invalid payloads and duplicate slugs', async () => {
    await expect(createNewsSource('user-1', { ...validPayload, feedUrl: 'http://insecure.example/' }))
      .rejects.toMatchObject({ code: 'invalid_request' });

    database.newsSource.findUnique.mockResolvedValueOnce(sourceRow);
    await expect(createNewsSource('user-1', validPayload))
      .rejects.toMatchObject({ code: 'conflict' });
  });

  it('updates a source with before/after audit snapshots', async () => {
    database.newsSource.findUnique
      .mockResolvedValueOnce(sourceRow)
      .mockResolvedValueOnce(null);
    database.newsSource.update.mockResolvedValueOnce({ ...sourceRow, ...validPayload, enabled: false });

    const updated = await updateNewsSource('user-1', 'src-1', { ...validPayload, enabled: false });

    expect(updated.enabled).toBe(false);
    expect(boundary.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        before: { slug: 'openai', enabled: true, autoApprove: true },
        after: { slug: 'techcrunch-ai', enabled: false, autoApprove: true },
      }),
    }));
  });

  it('rejects updates that move a slug onto an existing source', async () => {
    database.newsSource.findUnique
      .mockResolvedValueOnce(sourceRow)
      .mockResolvedValueOnce({ id: 'other' });

    await expect(updateNewsSource('user-1', 'src-1', validPayload))
      .rejects.toMatchObject({ code: 'conflict' });
  });

  it('deletes a source and audits the removed slug', async () => {
    database.newsSource.findUnique.mockResolvedValueOnce(sourceRow);
    database.newsSource.delete.mockResolvedValueOnce(sourceRow);

    await deleteNewsSource('user-1', 'src-1');

    expect(database.newsSource.delete).toHaveBeenCalledWith({ where: { id: 'src-1' } });
    expect(boundary.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ before: { slug: 'openai', enabled: true } }),
    }));
  });

  it('throws not_found for unknown ids', async () => {
    database.newsSource.findUnique.mockResolvedValueOnce(null);
    await expect(deleteNewsSource('user-1', 'missing')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('admin article moderation', () => {
  it('lists sources with total and pending counts', async () => {
    database.newsSource.findMany.mockResolvedValueOnce([
      { ...sourceRow, _count: { articles: 12 } },
      { ...sourceRow, id: 'src-2', slug: 'hn-agents', _count: { articles: 3 } },
    ]);
    database.newsArticle.groupBy.mockResolvedValueOnce([
      { sourceId: 'src-2', _count: { _all: 2 } },
    ]);

    const sources = await listAdminNewsSources();

    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({ slug: 'openai', articleCount: 12, pendingCount: 0 });
    expect(sources[1]).toMatchObject({ slug: 'hn-agents', articleCount: 3, pendingCount: 2 });
  });

  it('lists articles with source metadata and ISO timestamps', async () => {
    database.newsArticle.findMany.mockResolvedValueOnce([
      {
        id: 'article-1',
        title: 't',
        summary: null,
        url: 'https://example.com/',
        imageUrl: null,
        topic: 'bot',
        language: 'en',
        status: 'pending',
        clickCount: 3,
        publishedAt: new Date('2026-11-23T10:00:00.000Z'),
        fetchedAt: new Date('2026-11-24T10:00:00.000Z'),
        source: { slug: 'openai', name: 'OpenAI' },
      },
    ]);

    const articles = await listAdminNewsArticles({ status: 'pending', topic: 'bot', sourceSlug: 'openai', limit: 10 });

    expect(database.newsArticle.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'pending', topic: 'bot', source: { slug: 'openai' } },
      take: 10,
    }));
    expect(articles[0]).toMatchObject({ status: 'pending', sourceSlug: 'openai', publishedAt: '2026-11-23T10:00:00.000Z' });
  });

  it('moves an article status with before/after audit', async () => {
    database.newsArticle.findUnique.mockResolvedValueOnce({
      id: 'article-1',
      status: 'pending',
      topic: 'bot',
      source: { slug: 'openai', name: 'OpenAI' },
    });
    database.newsArticle.update.mockResolvedValueOnce({
      id: 'article-1',
      title: 't',
      summary: null,
      url: 'https://example.com/',
      imageUrl: null,
      topic: 'bot',
      language: 'en',
      status: 'approved',
      clickCount: 0,
      publishedAt: new Date('2026-11-23T10:00:00.000Z'),
      fetchedAt: new Date('2026-11-24T10:00:00.000Z'),
      source: { slug: 'openai', name: 'OpenAI' },
    });

    const article = await setNewsArticleStatus('user-1', 'article-1', 'approved');

    expect(article.status).toBe('approved');
    expect(boundary.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entityType: 'news_article',
        before: { status: 'pending', topic: 'bot' },
        after: { status: 'approved', topic: 'bot' },
      }),
    }));
  });

  it('rejects status changes for unknown articles', async () => {
    database.newsArticle.findUnique.mockResolvedValueOnce(null);
    await expect(setNewsArticleStatus('user-1', 'missing', 'approved'))
      .rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('admin fetch logs and manual run', () => {
  it('maps recent logs to public rows', async () => {
    database.newsFetchLog.findMany.mockResolvedValueOnce([
      {
        id: 'log-1',
        source: { slug: 'openai', name: 'OpenAI' },
        trigger: 'cron',
        status: 'success',
        fetched: 5,
        inserted: 4,
        skipped: 1,
        error: null,
        startedAt: new Date('2026-11-30T10:00:00.000Z'),
        finishedAt: new Date('2026-11-30T10:00:01.000Z'),
      },
    ]);

    const logs = await listAdminFetchLogs(5);

    expect(database.newsFetchLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }));
    expect(logs[0]).toMatchObject({
      sourceSlug: 'openai',
      trigger: 'cron',
      status: 'success',
      inserted: 4,
      startedAt: '2026-11-30T10:00:00.000Z',
      finishedAt: '2026-11-30T10:00:01.000Z',
    });
  });

  it('runs a manual fetch and audits the outcome', async () => {
    boundary.refresh.mockResolvedValueOnce({
      ok: true,
      status: 'refreshed',
      stored: true,
      preserved: false,
      itemCount: 6,
      refreshedAt: NEWS_NOW.toISOString(),
      sources: [{ sourceId: 'openai', status: 'ok', itemCount: 6 }],
    });

    const result = await runManualFetch('user-1', { sourceSlug: 'openai' });

    expect(result.ok).toBe(true);
    expect(boundary.refresh).toHaveBeenCalledWith({
      trigger: 'manual',
      force: true,
      sourceSlug: 'openai',
    });
    expect(boundary.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ after: { count: 6, trigger: 'manual', result: 'success' } }),
    }));
  });
});
