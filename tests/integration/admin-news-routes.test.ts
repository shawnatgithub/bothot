import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  listSources: vi.fn(),
  createSource: vi.fn(),
  updateSource: vi.fn(),
  deleteSource: vi.fn(),
  listArticles: vi.fn(),
  setArticleStatus: vi.fn(),
  listLogs: vi.fn(),
  runManualFetch: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/rbac', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/rbac')>(),
  requirePermission: boundary.requirePermission,
}));
vi.mock('@/lib/db', () => ({ prisma: { adminAuditLog: { create: vi.fn() } } }));
vi.mock('@/lib/news/admin', () => ({
  listAdminNewsSources: boundary.listSources,
  createNewsSource: boundary.createSource,
  updateNewsSource: boundary.updateSource,
  deleteNewsSource: boundary.deleteSource,
  listAdminNewsArticles: boundary.listArticles,
  setNewsArticleStatus: boundary.setArticleStatus,
  listAdminFetchLogs: boundary.listLogs,
  runManualFetch: boundary.runManualFetch,
}));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capture,
}));

import { GET as GET_SOURCES, POST as POST_SOURCE } from '@/app/api/admin/news/sources/route';
import { PATCH as PATCH_SOURCE, DELETE as DELETE_SOURCE } from '@/app/api/admin/news/sources/[id]/route';
import { PATCH as PATCH_ARTICLE } from '@/app/api/admin/news/articles/[id]/route';
import { GET as GET_ARTICLE_LIST } from '@/app/api/admin/news/articles/route';
import { POST as POST_FETCH } from '@/app/api/admin/news/fetch/route';
import { GET as GET_LOGS } from '@/app/api/admin/news/logs/route';
import { AuthenticationRequiredError, PermissionDeniedError } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';

const base = 'http://localhost:3000';

function request(path: string, init?: RequestInit): NextRequest {
  return new NextRequest(`${base}${path}`, init);
}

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
  articleCount: 0,
  pendingCount: 0,
};

const validSourcePayload = {
  slug: 'techcrunch-ai',
  name: 'TechCrunch AI',
  nameZh: null,
  kind: 'rss',
  feedUrl: 'https://techcrunch.com/category/artificial-intelligence/feed/',
  siteUrl: 'https://techcrunch.com/',
  language: 'en',
  topicFocus: null,
  config: null,
  autoApprove: true,
  enabled: true,
  fetchIntervalMin: 60,
  maxItemsPerFetch: 20,
};

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

beforeEach(() => {
  vi.resetAllMocks();
  boundary.requirePermission.mockResolvedValue({ userId: 'user-ops', role: 'ops' });
  boundary.listSources.mockResolvedValue([sourceRow]);
  boundary.listLogs.mockResolvedValue([]);
  boundary.listArticles.mockResolvedValue([]);
  boundary.capture.mockClear?.();
});

describe('admin news sources API', () => {
  it('lists sources for operators with no-store headers', async () => {
    const response = await GET_SOURCES();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ sources: [sourceRow] });
    expect(boundary.requirePermission).toHaveBeenCalledWith('news.manage');
  });

  it('maps unauthenticated and denied roles to 401/403', async () => {
    boundary.requirePermission.mockRejectedValueOnce(new AuthenticationRequiredError());
    expect((await GET_SOURCES()).status).toBe(401);

    boundary.requirePermission.mockRejectedValueOnce(new PermissionDeniedError());
    expect((await GET_SOURCES()).status).toBe(403);
  });

  it('creates a source with audit and returns 201', async () => {
    boundary.createSource.mockResolvedValueOnce({ ...sourceRow, ...validSourcePayload, id: 'src-9' });

    const response = await POST_SOURCE(request('/api/admin/news/sources', jsonInit('POST', validSourcePayload)));

    expect(response.status).toBe(201);
    expect(boundary.createSource).toHaveBeenCalledWith('user-ops', validSourcePayload);
  });

  it('propagates lib validation failures as 400 with sanitized bodies', async () => {
    boundary.createSource.mockRejectedValueOnce(new PublicApiError('invalid_request', 400));

    const response = await POST_SOURCE(request('/api/admin/news/sources', jsonInit('POST', {
      ...validSourcePayload,
      feedUrl: 'http://insecure.example/feed/',
    })));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'invalid_request' } });
  });

  it('patches and deletes sources by id with params validation', async () => {
    boundary.updateSource.mockResolvedValueOnce({ ...sourceRow, enabled: false });

    const patch = await PATCH_SOURCE(
      request('/api/admin/news/sources/src-1', jsonInit('PATCH', validSourcePayload)),
      { params: Promise.resolve({ id: 'src-1' }) },
    );
    expect(patch.status).toBe(200);
    expect(boundary.updateSource).toHaveBeenCalledWith('user-ops', 'src-1', validSourcePayload);

    const remove = await DELETE_SOURCE(request('/api/admin/news/sources/src-1'), {
      params: Promise.resolve({ id: 'src-1' }),
    });
    expect(remove.status).toBe(200);
    expect(boundary.deleteSource).toHaveBeenCalledWith('user-ops', 'src-1');

    const badId = await DELETE_SOURCE(request('/api/admin/news/sources/bad id!'), {
      params: Promise.resolve({ id: 'bad id!' }),
    });
    expect(badId.status).toBe(400);
    expect(boundary.deleteSource).toHaveBeenCalledTimes(1);
  });
});

describe('admin news articles API', () => {
  it('validates status/topic/source filters', async () => {
    const ok = await GET_ARTICLE_LIST(request('/api/admin/news/articles?status=pending&topic=bot&source=openai&limit=10'));
    expect(ok.status).toBe(200);
    expect(boundary.listArticles).toHaveBeenCalledWith({ status: 'pending', topic: 'bot', sourceSlug: 'openai', limit: 10 });

    const badStatus = await GET_ARTICLE_LIST(request('/api/admin/news/articles?status=weird'));
    expect(badStatus.status).toBe(400);

    const badTopic = await GET_ARTICLE_LIST(request('/api/admin/news/articles?topic=everything'));
    expect(badTopic.status).toBe(400);
  });

  it('patches article status with audit and validates the payload', async () => {
    boundary.setArticleStatus.mockResolvedValueOnce({
      id: 'art-1',
      title: 't',
      summary: null,
      url: 'https://example.com/',
      imageUrl: null,
      topic: 'bot',
      language: 'en',
      status: 'approved',
      clickCount: 0,
      publishedAt: '2026-11-23T10:00:00.000Z',
      fetchedAt: '2026-11-24T10:00:00.000Z',
      sourceSlug: 'openai',
      sourceName: 'OpenAI',
    });

    const ok = await PATCH_ARTICLE(
      request('/api/admin/news/articles/art-1', jsonInit('PATCH', { status: 'approved' })),
      { params: Promise.resolve({ id: 'art-1' }) },
    );
    expect(ok.status).toBe(200);
    expect(boundary.setArticleStatus).toHaveBeenCalledWith('user-ops', 'art-1', 'approved');

    const bad = await PATCH_ARTICLE(
      request('/api/admin/news/articles/art-1', jsonInit('PATCH', { status: 'deleted' })),
      { params: Promise.resolve({ id: 'art-1' }) },
    );
    expect(bad.status).toBe(400);
    expect(boundary.setArticleStatus).toHaveBeenCalledTimes(1);
  });
});

describe('admin news fetch trigger API', () => {
  it('runs a manual fetch and returns the cron-compatible result', async () => {
    boundary.runManualFetch.mockResolvedValueOnce({
      ok: true,
      status: 'refreshed',
      stored: true,
      preserved: false,
      itemCount: 7,
      refreshedAt: '2026-11-30T12:00:00.000Z',
      sources: [{ sourceId: 'openai', status: 'ok', itemCount: 7 }],
    });

    const response = await POST_FETCH(request('/api/admin/news/fetch', jsonInit('POST', { sourceSlug: 'openai' })));

    expect(response.status).toBe(200);
    expect(boundary.runManualFetch).toHaveBeenCalledWith('user-ops', { sourceSlug: 'openai' });
    await expect(response.json()).resolves.toMatchObject({ ok: true, itemCount: 7 });
  });

  it('returns 503 when the run reports failure', async () => {
    boundary.runManualFetch.mockResolvedValueOnce({
      ok: false,
      status: 'unavailable',
      stored: false,
      preserved: false,
      itemCount: 0,
      refreshedAt: null,
      sources: [],
    });

    const response = await POST_FETCH(request('/api/admin/news/fetch', jsonInit('POST', {})));
    expect(response.status).toBe(503);
  });

  it('rejects unknown slug params with 400', async () => {
    const response = await POST_FETCH(request('/api/admin/news/fetch', jsonInit('POST', { sourceSlug: 'BAD SLUG!' })));
    expect(response.status).toBe(400);
    expect(boundary.runManualFetch).not.toHaveBeenCalled();
  });
});

describe('admin news logs API', () => {
  it('returns recent logs with validated limits', async () => {
    const ok = await GET_LOGS(request('/api/admin/news/logs?limit=5'));
    expect(ok.status).toBe(200);
    expect(boundary.listLogs).toHaveBeenCalledWith(5);

    const bad = await GET_LOGS(request('/api/admin/news/logs?limit=0'));
    expect(bad.status).toBe(400);
  });
});
