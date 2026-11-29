import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { PublicApiError } from '@/lib/public-api/errors';
import { AdminNewsArticlePatchSchema } from '@/lib/news/contracts';
import { setNewsArticleStatus } from '@/lib/news/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const { userId } = await requirePermission('news.manage');
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new PublicApiError('invalid_request', 400);
    const body = await request.json().catch(() => null);
    const parsed = AdminNewsArticlePatchSchema.safeParse(body);
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    const article = await setNewsArticleStatus(userId, id, parsed.data.status);
    return NextResponse.json({ article }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-articles-patch', error);
  }
}
