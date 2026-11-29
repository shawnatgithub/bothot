import { NextRequest, NextResponse } from 'next/server';
import { auth, signIn } from '@/lib/auth';
import {
  createLinkTicket,
  LINK_TICKET_COOKIE,
  type LinkProvider,
  linkTicketCookieOptions,
} from '@/lib/auth/link-ticket';

interface LinkRouteContext {
  params: Promise<{ provider: string }>;
}

function isLinkProvider(provider: string): provider is LinkProvider {
  return provider === 'github' || provider === 'twitter';
}

export async function POST(request: NextRequest, context: LinkRouteContext) {
  const { provider } = await context.params;
  if (!isLinkProvider(provider)) {
    return NextResponse.json({ error: 'Unsupported provider' }, { status: 404 });
  }

  const requestOrigin = request.headers.get('origin');
  if (requestOrigin !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Cross-origin request denied' }, { status: 403 });
  }

  const session = await auth();
  if (
    !session?.user.id ||
    typeof session.user.sessionId !== 'string' ||
    !session.user.sessionId ||
    (session.user.authProvider !== 'github' && session.user.authProvider !== 'x') ||
    !(
      session.user.github2faCheckedAt === null ||
      (typeof session.user.github2faCheckedAt === 'number' &&
        Number.isSafeInteger(session.user.github2faCheckedAt))
    )
  ) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const ticket = createLinkTicket({
    userId: session.user.id,
    provider,
    sessionId: session.user.sessionId,
    authProvider: session.user.authProvider,
    github2faCheckedAt: session.user.github2faCheckedAt,
  });
  // Server-side signIn skips initiation CSRF; exact Origin and the Lax session cookie protect this POST.
  const authorizationUrl = await signIn(provider, { redirect: false });
  const response = NextResponse.redirect(authorizationUrl, 303);
  response.cookies.set({
    name: LINK_TICKET_COOKIE,
    value: ticket,
    ...linkTicketCookieOptions(request.nextUrl.protocol === 'https:'),
  });
  return response;
}
