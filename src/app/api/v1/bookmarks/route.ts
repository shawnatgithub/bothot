import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { listBookmarks } from '@/lib/public-api/bookmark';
import { BookmarkListQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = request.nextUrl.searchParams;
    const query = BookmarkListQuerySchema.safeParse({
      locale: params.get('locale') ?? undefined,
      page: params.get('page') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
    });
    if (!query.success) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('bookmark');
    const result = await listBookmarks({ userId, ...query.data });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-bookmarks', error);
  }
}
