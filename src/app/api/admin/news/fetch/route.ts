import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { PublicApiError } from '@/lib/public-api/errors';
import { runManualFetch } from '@/lib/news/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const FetchBodySchema = z.object({
  sourceSlug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional(),
}).strict();

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const { userId } = await requirePermission('news.manage');
    const body = await request.json().catch(() => null);
    const parsed = FetchBodySchema.safeParse(body);
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    const result = await runManualFetch(userId, { sourceSlug: parsed.data.sourceSlug ?? null });
    return NextResponse.json(result, {
      status: result.ok ? 200 : 503,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-fetch', error);
  }
}
