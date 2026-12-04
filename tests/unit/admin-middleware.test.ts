import { describe, expect, it } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { guardAdmin, isAdminPath, PROXY_MATCHERS } from '../../src/lib/admin-guard';

function adminRequest(path: string, cookies: string[] = []): NextRequest {
  const request = new NextRequest(`https://bothot.local${path}`);
  for (const cookie of cookies) {
    request.cookies.set(cookie, 'session-value');
  }
  return request;
}

describe('admin edge guard (via proxy)', () => {
  it('guards /admin pages with a redirect home when no session cookie exists', () => {
    const response = guardAdmin(adminRequest('/admin/news'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://bothot.local/?login=required');
  });

  it('returns 401 JSON for /api/admin requests without a session cookie', async () => {
    const response = guardAdmin(adminRequest('/api/admin/news/sources'));
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'unauthenticated', message: 'Authentication required' },
    });
  });

  it('passes through when a session cookie is present', () => {
    const pageResponse = guardAdmin(adminRequest('/admin/news', ['authjs.session-token']));
    expect(pageResponse).toBeInstanceOf(NextResponse);
    expect(pageResponse.headers.get('location')).toBeNull();

    const secureResponse = guardAdmin(adminRequest('/api/admin/news/logs', ['__Secure-authjs.session-token']));
    expect(secureResponse.status).toBe(200);
  });

  it('detects admin paths including the bare /admin route', () => {
    expect(isAdminPath('/admin')).toBe(true);
    expect(isAdminPath('/admin/news')).toBe(true);
    expect(isAdminPath('/api/admin/news/sources')).toBe(true);
    expect(isAdminPath('/api/v1/news')).toBe(false);
    expect(isAdminPath('/news')).toBe(false);
    expect(isAdminPath('/administrator')).toBe(false);
  });

  it('declares proxy matchers covering pages and /api/admin', () => {
    expect(PROXY_MATCHERS).toEqual(['/((?!api|_next|_vercel|.*\\..*).*)', '/api/admin/:path*']);
  });
});
