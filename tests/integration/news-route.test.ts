import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newsItem } from '../fixtures/news';

const boundary = vi.hoisted(() => ({
  get: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/news', () => ({ getOfficialNews: boundary.get }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));

import { GET, dynamic, runtime } from '../../src/app/api/v1/news/route';

function request(query = ''): NextRequest {
  return new NextRequest(`http://localhost:3000/api/v1/news${query}`);
}

const items = [
  newsItem(),
  newsItem({
    id: 'news_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFH',
    canonicalUrl: 'https://github.blog/changelog/copilot-agent/',
    articleUrl: 'https://github.blog/changelog/copilot-agent/',
    title: 'Copilot agent update',
  }),
  newsItem({
    id: 'news_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFI',
    canonicalUrl: 'https://openai.com/news/research-workflows/',
    articleUrl: 'https://openai.com/news/research-workflows/',
    title: 'Research workflows update',
  }),
];

beforeEach(() => {
  vi.resetAllMocks();
  boundary.get.mockResolvedValue({
    status: 'ready',
    items,
    refreshedAt: '2026-11-24T12:00:00.000Z',
    stale: false,
  });
});

describe('official news public API', () => {
  it('uses the Node runtime and force-dynamic rendering', () => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
  });

  it('returns the default six items with short shared-cache semantics', async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=600',
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(boundary.get).toHaveBeenCalledWith({ limit: 6 });
    await expect(response.json()).resolves.toEqual({
      status: 'ready',
      items,
      refreshedAt: '2026-11-24T12:00:00.000Z',
      stale: false,
    });
  });

  it('bounds an explicit limit and ignores identity or role overrides', async () => {
    const response = await GET(request('?limit=2&userId=other-user&role=admin'));

    expect(boundary.get).toHaveBeenCalledWith({ limit: 2 });
    const body = await response.json();
    expect(body.items).toHaveLength(2);
    expect(body.items.map((item: { id: string }) => item.id)).toEqual(
      items.slice(0, 2).map((item) => item.id),
    );
  });

  it('passes the maximum supported limit without changing item order', async () => {
    const response = await GET(request('?limit=20'));

    expect(response.status).toBe(200);
    expect(boundary.get).toHaveBeenCalledWith({ limit: 20 });
    expect((await response.json()).items).toEqual(items);
  });

  it.each(['0', '-1', '21', 'abc', '1.5', '01', '', ' 2'])(
    'rejects invalid limit %j before reading Redis',
    async (limit) => {
      const response = await GET(request(`?limit=${encodeURIComponent(limit)}`));

      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({
        error: { code: 'invalid_request', message: 'Invalid request' },
      });
      expect(boundary.get).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['empty', { status: 'empty', items: [], refreshedAt: null, stale: false }],
    ['unavailable', { status: 'unavailable', items: [], refreshedAt: null, stale: false }],
    ['stale', {
      status: 'ready',
      items: items.slice(0, 1),
      refreshedAt: '2026-11-22T12:00:00.000Z',
      stale: true,
    }],
  ])('preserves the %s view as a successful cacheable response', async (_name, view) => {
    boundary.get.mockResolvedValue(view);

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=600',
    );
    await expect(response.json()).resolves.toEqual(view);
  });

  it('returns a no-store sanitized error when the service fails', async () => {
    boundary.get.mockRejectedValue(new Error('private Redis credential and feed response'));

    const response = await GET(request());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(boundary.capture).toHaveBeenCalledWith('public-news');
    expect(JSON.stringify(boundary.capture.mock.calls)).not.toContain('private Redis credential');
  });

  it('rejects a malformed service DTO instead of exposing extra private fields', async () => {
    boundary.get.mockResolvedValue({
      status: 'ready',
      items: [{ ...newsItem(), raw_storage_key: 'raw/private/news.xml' }],
      refreshedAt: '2026-11-24T12:00:00.000Z',
      stale: false,
    });

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify(body)).not.toContain('raw_storage_key');
    expect(JSON.stringify(body)).not.toContain('raw/private/news.xml');
    expect(boundary.capture).toHaveBeenCalledWith('public-news');
  });
});
