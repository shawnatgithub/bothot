import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  unstable_cache: (operation: (...args: unknown[]) => Promise<unknown>) => operation,
}));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: vi.fn() }));

const database = vi.hoisted(() => ({
  connector: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
  botConnector: { groupBy: vi.fn() },
  botCategory: { groupBy: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { GET } from '@/app/api/v1/filters/route';

function request(query = ''): NextRequest {
  return new NextRequest(`https://bothot.test/api/v1/filters${query}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  database.connector.findMany.mockResolvedValue([
    { id: 'conn-gmail', key: 'gmail', name: 'Gmail', icon: 'gmail' },
  ]);
  database.category.findMany.mockResolvedValue([
    { id: 'cat-dev', key: 'dev', nameEn: 'Development', nameZh: '研发' },
  ]);
  database.botConnector.groupBy.mockResolvedValue([
    { connectorId: 'conn-gmail', _count: { _all: 4 } },
  ]);
  database.botCategory.groupBy.mockResolvedValue([]);
});

describe('GET /api/v1/filters', () => {
  it('returns localized no-store public filters', async () => {
    const response = await GET(request('?locale=zh'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail', count: 4 }],
      categories: [{ key: 'dev', name: '研发', count: 0 }],
    });
  });

  it('rejects cross-site requests before database reads', async () => {
    const response = await GET(new NextRequest('https://bothot.test/api/v1/filters', {
      headers: { 'sec-fetch-site': 'cross-site' },
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(database.connector.findMany).not.toHaveBeenCalled();
  });

  it('returns a sanitized 400 for an invalid locale', async () => {
    const response = await GET(request('?locale=fr'));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
  });

  it('maps unexpected failures without exposing database details', async () => {
    database.category.findMany.mockRejectedValue(new Error('private database detail'));

    const response = await GET(request());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(JSON.stringify(body)).not.toContain('private database detail');
  });
});
