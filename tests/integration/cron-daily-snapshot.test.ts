import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  generateDailySnapshot: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@/lib/ranking', () => ({ generateDailySnapshot: boundary.generateDailySnapshot }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { GET } from '../../src/app/api/cron/daily-snapshot/route';

const now = new Date('2026-11-24T00:00:00Z');

function request(authorization?: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/cron/daily-snapshot', {
    headers: authorization === undefined ? undefined : { authorization },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.generateDailySnapshot.mockResolvedValue({
    snapshotDate: '2026-11-24',
    revision: 0,
    boards: { all_time: 2, new: 1, trending: 0, trending_simple: 0 },
    rows: 3,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('daily snapshot cron', () => {
  it('rejects a missing server secret before generating a snapshot', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.generateDailySnapshot).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong scheme', 'Basic cron-test-secret'],
    ['wrong value', 'Bearer wrong-secret-value'],
    ['extra value', 'Bearer cron-test-secret extra'],
  ])('rejects %s authorization before generating a snapshot', async (_name, authorization) => {
    const response = await GET(request(authorization));

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.generateDailySnapshot).not.toHaveBeenCalled();
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('returns a no-store snapshot summary', async () => {
    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.generateDailySnapshot).toHaveBeenCalledWith({ now });
    await expect(response.json()).resolves.toEqual({
      ok: true,
      snapshotDate: '2026-11-24',
      revision: 0,
      boards: { all_time: 2, new: 1, trending: 0, trending_simple: 0 },
      rows: 3,
    });
  });

  it('returns a sanitized 500 and never reports the raw database error', async () => {
    boundary.generateDailySnapshot.mockRejectedValue(
      new Error('DATABASE_URL=secret-host and private payload'),
    );

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ error: 'Daily snapshot failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(
      new Error('Daily snapshot failed'),
      { tags: { job: 'daily-snapshot' } },
    );
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('secret-host');
    expect(JSON.stringify(body)).not.toContain('private payload');
  });
});
