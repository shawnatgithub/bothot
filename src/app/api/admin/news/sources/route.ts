import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { createNewsSource, listAdminNewsSources } from '@/lib/news/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function GET(): Promise<NextResponse> {
  try {
    await requirePermission('news.manage');
    const sources = await listAdminNewsSources();
    return NextResponse.json({ sources }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-sources-list', error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const { userId } = await requirePermission('news.manage');
    const body = await request.json().catch(() => null);
    const source = await createNewsSource(userId, body);
    return NextResponse.json({ source }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-sources-create', error);
  }
}
