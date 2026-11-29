import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { setBookmark } from '@/lib/public-api/bookmark';
import { revalidateRankings } from '@/lib/ranking/cache';
import { BookmarkRequestSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const routeParamsSchema = z.object({
  slug: z.string().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const params = routeParamsSchema.safeParse(await context.params);
    if (!params.success) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('bookmark');
    const payload = BookmarkRequestSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const result = await setBookmark({
      slug: params.data.slug,
      userId,
      active: payload.data.active,
    });
    revalidateRankings();
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-bookmark', error);
  }
}
