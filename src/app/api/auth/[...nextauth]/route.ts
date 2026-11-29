import { NextRequest, NextResponse } from 'next/server';
import { auth, handlers } from '@/lib/auth';
import { LINK_TICKET_COOKIE, linkTicketCookieOptions } from '@/lib/auth/link-ticket';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const AUTH_SESSION_COOKIES = [
  { name: 'authjs.session-token', secure: false },
  { name: '__Secure-authjs.session-token', secure: true },
] as const;

function isAuthProviderPath(pathname: string, action: 'signin' | 'callback'): boolean {
  const basePath = '/api/auth';
  if (!pathname.startsWith(`${basePath}/`)) return false;
  const segments = pathname.slice(basePath.length + 1).split('/').filter(Boolean);
  return segments.length === 2 && segments[0] === action;
}

function clearLinkTicket(response: Response, request: NextRequest): Response {
  const headers = new Headers(response.headers);
  const options = linkTicketCookieOptions(request.nextUrl.protocol === 'https:');
  headers.append(
    'set-cookie',
    `${LINK_TICKET_COOKIE}=; Path=${options.path}; Max-Age=0; HttpOnly; SameSite=Lax${options.secure ? '; Secure' : ''}`,
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function clearAuthSessionCookies(response: NextResponse): void {
  for (const cookie of AUTH_SESSION_COOKIES) {
    response.cookies.set(cookie.name, '', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: cookie.secure,
      maxAge: 0,
      expires: new Date(0),
    });
  }
}

function isSessionPath(pathname: string): boolean {
  return pathname.replace(/\/$/, '') === '/api/auth/session';
}

async function handle(request: NextRequest, handler: (request: NextRequest) => Promise<Response>) {
  const response = await handler(request);
  if (isAuthProviderPath(request.nextUrl.pathname, 'callback')) {
    return clearLinkTicket(response, request);
  }
  return response;
}

export async function GET(request: NextRequest) {
  if (!isSessionPath(request.nextUrl.pathname)) return handle(request, handlers.GET);

  const session = await auth();
  if (!session?.user.id) {
    return NextResponse.json(null, { headers: NO_STORE_HEADERS });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { deletedAt: true },
  });
  if (!user || user.deletedAt) {
    const invalidated = NextResponse.json(null, { headers: NO_STORE_HEADERS });
    clearAuthSessionCookies(invalidated);
    return invalidated;
  }

  return NextResponse.json(session, { headers: NO_STORE_HEADERS });
}

export async function POST(request: NextRequest) {
  if (
    isAuthProviderPath(request.nextUrl.pathname, 'signin') &&
    [...request.nextUrl.searchParams.keys()].some((key) => key !== 'callbackUrl')
  ) {
    return NextResponse.json(
      { error: 'Unsupported authorization parameters' },
      { status: 400 },
    );
  }
  return handle(request, handlers.POST);
}
