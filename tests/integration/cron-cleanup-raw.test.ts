import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  cleanupRawObjects: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@/lib/tracking', () => ({ cleanupRawObjects: boundary.cleanupRawObjects }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { GET } from '../../src/app/api/cron/cleanup-raw/route';

const now = new Date('2026-11-25T00:00:00Z');
const req = (authorization = 'Bearer cron-test-secret') =>
  new NextRequest('http://localhost:3000/api/cron/cleanup-raw', {
    headers: { authorization },
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.cleanupRawObjects.mockResolvedValue({
    scanned: 2,
    deleted: 1,
    skipped: 1,
    failed: 0,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('cleanup raw cron', () => {
  it('rejects invalid authorization before cleanup', async () => {
    const response = await GET(req('Bearer wrong'));

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.cleanupRawObjects).not.toHaveBeenCalled();
  });

  it('rejects requests when the cron secret is not configured', async () => {
    vi.stubEnv('CRON_SECRET', '');

    expect((await GET(req())).status).toBe(401);
    expect(boundary.cleanupRawObjects).not.toHaveBeenCalled();
  });

  it('returns a no-store cleanup summary', async () => {
    const response = await GET(req());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      scanned: 2,
      deleted: 1,
      skipped: 1,
      failed: 0,
    });
    expect(boundary.cleanupRawObjects).toHaveBeenCalledWith({ now });
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('returns a sanitized 500 for partial storage failures', async () => {
    boundary.cleanupRawObjects.mockResolvedValue({
      scanned: 2,
      deleted: 0,
      skipped: 0,
      failed: 2,
    });

    const response = await GET(req());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Raw cleanup failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(
      new Error('Raw cleanup failed'),
      { tags: { job: 'cleanup-raw' }, extra: { failed: 2 } },
    );
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('raw/');
  });

  it('returns a sanitized 500 when the service throws', async () => {
    boundary.cleanupRawObjects.mockRejectedValue(
      new Error('storage key raw/bot/v1 and database detail'),
    );

    const response = await GET(req());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Raw cleanup failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(new Error('Raw cleanup failed'), {
      tags: { job: 'cleanup-raw' },
    });
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('raw/');
  });
});
