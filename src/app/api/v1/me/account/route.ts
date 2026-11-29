import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac';
import { deleteAccount } from '@/lib/public-api/account';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { DeleteAccountSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const AUTH_SESSION_COOKIES = [
  { name: 'authjs.session-token', secure: false },
  { name: '__Secure-authjs.session-token', secure: true },
] as const;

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

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const { userId } = await requirePermission('account.delete');
    const payload = DeleteAccountSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const session = await auth();
    if (!session?.user.id || session.user.sessionId !== payload.data.sessionId) {
      throw new PublicApiError('conflict', 409);
    }

    const result = await deleteAccount({ userId });
    const response = NextResponse.json(result, { headers: NO_STORE_HEADERS });
    clearAuthSessionCookies(response);
    return response;
  } catch (error) {
    return handlePublicApiRouteError('public-account-delete', error);
  }
}
