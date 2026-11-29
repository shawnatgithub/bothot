import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  refresh: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('@/lib/news', () => ({ refreshOfficialNews: boundary.refresh }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { GET, runtime, dynamic } from '../../src/app/api/cron/news/route';

function request(authorization?: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/cron/news', {
    headers: authorization === undefined ? undefined : { authorization },
  });
}

const sourceResults = [
  { sourceId: 'openai', status: 'ok', itemCount: 2 },
  { sourceId: 'github', status: 'error', itemCount: 0, error: 'timeout' },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.refresh.mockResolvedValue({
    ok: true,
    status: 'refreshed',
    stored: true,
    preserved: false,
    itemCount: 2,
    refreshedAt: '2026-11-24T12:00:00.000Z',
    sources: sourceResults,
  });
});

afterEach(() => vi.unstubAllEnvs());

describe('official news cron', () => {
  it('uses the Node runtime and force-dynamic rendering', () => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong scheme', 'Basic cron-test-secret'],
    ['wrong value', 'Bearer wrong-secret-value'],
    ['extra value', 'Bearer cron-test-secret extra'],
  ])('rejects %s authorization before refresh or telemetry', async (_name, authorization) => {
    const response = await GET(request(authorization));

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.refresh).not.toHaveBeenCalled();
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('rejects a missing server secret before refresh', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(401);
    expect(boundary.refresh).not.toHaveBeenCalled();
  });

  it('returns a no-store per-source operational summary', async () => {
    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      status: 'refreshed',
      stored: true,
      preserved: false,
      itemCount: 2,
      refreshedAt: '2026-11-24T12:00:00.000Z',
      sources: sourceResults,
    });
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('reports all-source failure while preserving the prior cache and sanitizing telemetry', async () => {
    boundary.refresh.mockResolvedValue({
      ok: false,
      status: 'preserved',
      stored: false,
      preserved: true,
      itemCount: 7,
      refreshedAt: '2026-11-23T12:00:00.000Z',
      sources: [
        { sourceId: 'openai', status: 'error', itemCount: 0, error: 'network_error' },
        { sourceId: 'github', status: 'error', itemCount: 0, error: 'invalid_xml' },
      ],
    });

    const response = await GET(request('Bearer cron-test-secret'));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body).toMatchObject({ ok: false, preserved: true, itemCount: 7 });
    expect(boundary.captureException).toHaveBeenCalledWith(
      new Error('Official news sources failed'),
      { tags: { job: 'news-refresh' } },
    );
    expect(JSON.stringify(body)).not.toContain('<rss');
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('private');
  });

  it('returns a sanitized 500 for unexpected refresh failures', async () => {
    boundary.refresh.mockRejectedValue(new Error('Redis credential and private feed body'));

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Official news refresh failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(
      new Error('Official news refresh failed'),
      { tags: { job: 'news-refresh' } },
    );
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('Redis credential');
  });
});
