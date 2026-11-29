import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { loadPublicApiConfig } from '@/lib/public-api/config';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { checkPublicRateLimit } from '@/lib/public-api/rate-limit';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { setVote } from '@/lib/public-api/vote';
import { revalidateRankings } from '@/lib/ranking/cache';
import { VoteRequestSchema } from '@/types/api-contract';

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

    const { userId } = await requirePermission('vote');
    const payload = VoteRequestSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const config = await loadPublicApiConfig();
    const decision = await checkPublicRateLimit(
      `public:vote:${userId}`,
      config.voteRatePerMinute,
      60,
    );
    if (decision === 'limited') throw new PublicApiError('rate_limited', 429);
    if (decision === 'unavailable') throw new PublicApiError('service_unavailable', 503);

    const result = await setVote({
      slug: params.data.slug,
      userId,
      active: payload.data.active,
      navSource: payload.data.navSource,
    });
    revalidateRankings();
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-vote', error);
  }
}
