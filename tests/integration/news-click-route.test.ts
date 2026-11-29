import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  registerNewsClick: vi.fn(),
  checkPublicRateLimit: vi.fn(),
  extractClientIp: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/news/queries', () => ({ registerNewsClick: boundary.registerNewsClick }));
vi.mock('@/lib/public-api/rate-limit', () => ({ checkPublicRateLimit: boundary.checkPublicRateLimit }));
vi.mock('@/lib/tracking/privacy', () => ({ extractClientIp: boundary.extractClientIp }));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: boundary.capture }));

import { POST, dynamic, runtime } from '../../src/app/api/v1/news/click/route';

const allowedOrigin = 'https://bothot.test';

function postRequest(body: unknown, headers: Record<string, string> = {}, origin = allowedOrigin): NextRequest {
  return new NextRequest(`${allowedOrigin}/api/v1/news/click`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  boundary.extractClientIp.mockReturnValue('203.0.113.7');
  boundary.checkPublicRateLimit.mockResolvedValue('allowed');
  boundary.registerNewsClick.mockResolvedValue(true);
});

describe('news click beacon API', () => {
  it('uses the Node runtime and force-dynamic rendering', () => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
  });

  it('increments the click counter for same-origin beacons', async () => {
    const response = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(boundary.registerNewsClick).toHaveBeenCalledWith('ckarticle0000000000000000');
    expect(boundary.checkPublicRateLimit).toHaveBeenCalledWith('news-click:203.0.113.7', 30, 60);
  });

  it('rejects cross-site origins and fetch-site headers with 403', async () => {
    const foreign = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }, {}, 'https://evil.example'));
    expect(foreign.status).toBe(403);

    const crossSite = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }, { 'sec-fetch-site': 'cross-site' }));
    expect(crossSite.status).toBe(403);
    expect(boundary.registerNewsClick).not.toHaveBeenCalled();
  });

  it('rate limits repeated clicks per IP with 429', async () => {
    boundary.checkPublicRateLimit.mockResolvedValueOnce('limited');
    const response = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }));
    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'rate_limited' } });
  });

  it('degrades gracefully when Redis is unavailable', async () => {
    boundary.checkPublicRateLimit.mockResolvedValueOnce('unavailable');
    const response = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }));
    expect(response.status).toBe(200);
    expect(boundary.registerNewsClick).toHaveBeenCalled();
  });

  it('returns 400 for malformed bodies and unknown article shapes', async () => {
    const malformed = await POST(postRequest({ articleId: 'x' }));
    expect(malformed.status).toBe(400);

    const wrongType = await POST(postRequest({ articleId: 42 }));
    expect(wrongType.status).toBe(400);
    expect(boundary.registerNewsClick).not.toHaveBeenCalled();
  });

  it('reports ok:false when the article is unknown or not approved', async () => {
    boundary.registerNewsClick.mockResolvedValueOnce(false);
    const response = await POST(postRequest({ articleId: 'ckarticle0000000000000000' }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: false });
  });
});
