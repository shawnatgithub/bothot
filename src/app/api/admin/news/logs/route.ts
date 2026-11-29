import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { PublicApiError } from '@/lib/public-api/errors';
import { listAdminFetchLogs } from '@/lib/news/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requirePermission('news.manage');
    const rawLimit = request.nextUrl.searchParams.get('limit');
    if (rawLimit !== null && !/^(?:[1-9][0-9]{0,2})$/.test(rawLimit)) {
      throw new PublicApiError('invalid_request', 400);
    }
    const logs = await listAdminFetchLogs(rawLimit === null ? 20 : Number(rawLimit));
    return NextResponse.json({ logs }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-logs', error);
  }
}
