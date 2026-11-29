import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  getNewsList: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/news/queries', () => ({ getNewsList: boundary.getNewsList }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));

import { GET, dynamic, runtime } from '../../src/app/api/v1/news/articles/route';

function request(query = ''): NextRequest {
  return new NextRequest(`http://localhost:3000/api/v1/news/articles${query}`);
}

const page = {
  items: [
    {
      id: 'ckarticle0000000000000000',
      title: 'Agent automation toolkit ships',
      summary: 'Toolkit summary',
      url: 'https://example.com/toolkit/',
      imageUrl: null,
      author: null,
      publishedAt: '2026-11-23T10:00:00.000Z',
      language: 'en',
      topic: 'agent',
      sourceName: 'OpenAI',
      sourceNameZh: null,
    },
  ],
  nextCursor: 'MjAyNi0xMS0yM1QxMDowMDowMC4wMDBafGNrYXJ0aWNsZTAwMDAwMDAwMDAwMDAwMDA',
};

beforeEach(() => {
  vi.resetAllMocks();
  boundary.getNewsList.mockResolvedValue(page);
});

describe('public news articles list API', () => {
  it('uses the Node runtime and force-dynamic rendering', () => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
  });

  it('returns the first page with short shared-cache semantics', async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=120');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(boundary.getNewsList).toHaveBeenCalledWith({ topic: null, cursor: null, limit: undefined });
    await expect(response.json()).resolves.toEqual(page);
  });

  it('forwards topic, cursor and limit filters', async () => {
    await GET(request('?topic=agent&cursor=abcdefghij123456&limit=50'));
    expect(boundary.getNewsList).toHaveBeenCalledWith({ topic: 'agent', cursor: 'abcdefghij123456', limit: 50 });
  });

  it('rejects invalid topic, cursor, limit, and duplicated params with 400', async () => {
    for (const query of [
      '?topic=everything',
      '?cursor=short',
      '?limit=0',
      '?limit=51',
      '?topic=bot&topic=agent',
      '?limit=5&limit=6',
    ]) {
      const response = await GET(request(query));
      expect(response.status, query).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ error: { code: 'invalid_request' } });
    }
    expect(boundary.getNewsList).toHaveBeenCalledTimes(0);
  });

  it('maps unexpected failures to sanitized internal errors', async () => {
    boundary.getNewsList.mockRejectedValueOnce(new Error('private database credentials'));
    const response = await GET(request());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'internal_error' } });
    expect(JSON.stringify(await response.json().catch(() => null))).not.toContain('credentials');
    expect(boundary.capture).toHaveBeenCalledWith('public-news-list');
  });
});
