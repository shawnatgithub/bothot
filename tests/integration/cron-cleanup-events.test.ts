import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  cleanupOutboundEvents: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@/lib/tracking', () => ({ cleanupOutboundEvents: boundary.cleanupOutboundEvents }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { GET } from '../../src/app/api/cron/cleanup-events/route';

const now = new Date('2026-11-25T00:00:00Z');
const req = (authorization = 'Bearer cron-test-secret') =>
  new NextRequest('http://localhost:3000/api/cron/cleanup-events', {
    headers: { authorization },
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.cleanupOutboundEvents.mockResolvedValue({ scanned: 2, deleted: 2 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('cleanup events cron', () => {
  it('rejects invalid authorization before cleanup', async () => {
    const response = await GET(req('Bearer wrong'));

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.cleanupOutboundEvents).not.toHaveBeenCalled();
  });

  it('rejects requests when the cron secret is not configured', async () => {
    vi.stubEnv('CRON_SECRET', '');

    expect((await GET(req())).status).toBe(401);
    expect(boundary.cleanupOutboundEvents).not.toHaveBeenCalled();
  });

  it('returns a no-store cleanup summary', async () => {
    const response = await GET(req());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      scanned: 2,
      deleted: 2,
    });
    expect(boundary.cleanupOutboundEvents).toHaveBeenCalledWith({ now });
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('returns a sanitized 500 when the service throws', async () => {
    boundary.cleanupOutboundEvents.mockRejectedValue(
      new Error('private SQL and event identifier'),
    );

    const response = await GET(req());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Event cleanup failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(new Error('Event cleanup failed'), {
      tags: { job: 'cleanup-events' },
    });
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('private SQL');
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('event identifier');
  });
});
