import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';
import { guardAdmin, isAdminPath } from './lib/admin-guard';

// Next.js 16 renamed the middleware file convention to proxy.ts.
// next-intl's handler is still created via createMiddleware.
const intlProxy = createMiddleware(routing);

export default function proxy(request: Parameters<typeof intlProxy>[0]) {
  if (isAdminPath(request.nextUrl.pathname)) {
    return guardAdmin(request);
  }
  return intlProxy(request);
}

// matcher 必须是静态字面量（Next 编译期解析），与 PROXY_MATCHERS 保持一致。
export const config = {
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)', '/api/admin/:path*'],
};
