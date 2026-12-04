import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { PublicApiError } from '@/lib/public-api/errors';
import { deleteNewsSource, updateNewsSource } from '@/lib/news/admin';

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
    const source = await updateNewsSource(userId, id, body);
    return NextResponse.json({ source }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-sources-update', error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const { userId } = await requirePermission('news.manage');
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new PublicApiError('invalid_request', 400);
    await deleteNewsSource(userId, id);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-sources-delete', error);
  }
}
