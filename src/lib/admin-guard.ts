import { NextResponse, type NextRequest } from 'next/server';

/**
 * 管理后台边缘防护（T-14）：被 src/proxy.ts（Next 16 的 middleware
 * 约定）调用。
 * - /api/admin/*：无会话 Cookie 直接 401（正式鉴权由路由内
 *   requirePermission 完成，此处仅做低成本前置拦截）；
 * - /admin/*：无会话 Cookie 重定向回首页（登录通过首页登录弹窗完成）。
 * 仅检查 Cookie 存在性，不解析 JWT——保证 Edge 运行时零依赖。
 */
export const SESSION_COOKIE_NAMES = [
  'authjs.session-token',
  '__Secure-authjs.session-token',
] as const;

export const ADMIN_NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin');
}

/** proxy.ts 的 matcher：页面路由 + /api/admin（页面匹配器排除 /api）。 */
export const PROXY_MATCHERS = [
  '/((?!api|_next|_vercel|.*\\..*).*)',
  '/api/admin/:path*',
] as const;

export function guardAdmin(request: NextRequest): NextResponse {
  if (SESSION_COOKIE_NAMES.some((name) => request.cookies.has(name))) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/admin')) {
    return NextResponse.json(
      { error: { code: 'unauthenticated', message: 'Authentication required' } },
      { status: 401, headers: ADMIN_NO_STORE_HEADERS },
    );
  }

  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = '/';
  redirectUrl.search = '?login=required';
  return NextResponse.redirect(redirectUrl);
}
