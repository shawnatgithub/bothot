import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  trackOutbound: vi.fn(),
  auth: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@/lib/tracking/outbound', () => ({
  trackOutbound: boundary.trackOutbound,
  BotNotActiveError: class BotNotActiveError extends Error {},
}));
vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { BotNotActiveError } from '../../src/lib/tracking/outbound';
import { POST } from '../../src/app/api/v1/track/outbound/route';

const payload = {
  botId: 'bot-1',
  sourcePage: 'board',
  navSource: 'board',
  locale: 'en',
};

function request(body: unknown = payload, headers: Record<string, string> = {}) {
  return new NextRequest('http://127.0.0.1:3000/api/v1/track/outbound', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:3000', 'x-real-ip': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'));
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
  vi.stubEnv('TRACKING_HASH_SECRET', 'unit-test-secret-that-is-at-least-32-chars');
  boundary.auth.mockResolvedValue(null);
  boundary.trackOutbound.mockResolvedValue({
    recorded: true,
    entryType: 'organic',
    isDuplicate: false,
    isExcluded: false,
    excludeReason: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('outbound tracking route', () => {
  it('returns no-store 204 for a valid anonymous request', async () => {
    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.text()).resolves.toBe('');
    expect(boundary.trackOutbound).toHaveBeenCalledWith({
      payload,
      context: {
        ip: '203.0.113.7',
        userAgent: null,
        cookieHeader: null,
        userId: null,
        userRole: null,
        now: new Date('2026-11-25T12:00:00Z'),
      },
    });
  });

  it('passes authenticated identity and request headers to the service', async () => {
    boundary.auth.mockResolvedValue({ user: { id: 'user-1', role: 'user' } });

    const req = new NextRequest('http://127.0.0.1:3000/api/v1/track/outbound', {
      method: 'POST',
      headers: {
        origin: 'http://127.0.0.1:3000',
        'user-agent': 'Mozilla/5.0',
        cookie: 'theme=dark',
        'x-forwarded-for': '198.51.100.2, 203.0.113.99',
      },
      body: JSON.stringify(payload),
    });

    await POST(req);

    expect(boundary.trackOutbound).toHaveBeenCalledWith({
      payload,
      context: {
        ip: '198.51.100.2',
        userAgent: 'Mozilla/5.0',
        cookieHeader: 'theme=dark',
        userId: 'user-1',
        userRole: 'user',
        now: new Date('2026-11-25T12:00:00Z'),
      },
    });
  });

  it.each([
    ['missing origin', request(payload, { origin: '' }), 403],
    ['cross-site fetch', request(payload, { 'sec-fetch-site': 'cross-site' }), 403],
    ['wrong origin', request(payload, { origin: 'https://evil.example' }), 403],
    ['missing IP', request(payload, { 'x-real-ip': '' }), 400],
    ['invalid IP', request(payload, { 'x-real-ip': 'not-an-ip' }), 400],
    ['invalid schema', request({ ...payload, botId: '' }), 400],
  ])('rejects %s', async (_name, req, status) => {
    const response = await POST(req as NextRequest);

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.trackOutbound).not.toHaveBeenCalled();
  });

  it('returns 400 for invalid JSON', async () => {
    const req = new NextRequest('http://127.0.0.1:3000/api/v1/track/outbound', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:3000', 'x-real-ip': '203.0.113.7' },
      body: '{',
    });

    expect((await POST(req)).status).toBe(400);
  });

  it('uses the request origin when the site URL is not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    const req = new NextRequest('http://localhost:3000/api/v1/track/outbound', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', 'x-real-ip': '203.0.113.7' },
      body: JSON.stringify(payload),
    });

    expect((await POST(req)).status).toBe(204);
  });

  it('returns 503 for an invalid configured site URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'not-a-url');

    expect((await POST(request())).status).toBe(503);
    expect(boundary.trackOutbound).not.toHaveBeenCalled();
  });

  it('returns 503 when the hash secret is unavailable', async () => {
    vi.stubEnv('TRACKING_HASH_SECRET', 'short');

    expect((await POST(request())).status).toBe(503);
    expect(boundary.trackOutbound).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing or inactive bot', async () => {
    boundary.trackOutbound.mockRejectedValue(new BotNotActiveError());

    const response = await POST(request());

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'Not found' });
    expect(boundary.captureException).not.toHaveBeenCalled();
  });

  it('never leaks private service errors', async () => {
    boundary.trackOutbound.mockRejectedValue(new Error('session=private and ip=203.0.113.7'));

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Internal server error' });
    expect(boundary.captureException).toHaveBeenCalledWith(
      new Error('Outbound tracking failed'),
      { tags: { job: 'outbound-track' } },
    );
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('203.0.113.7');
  });
});
