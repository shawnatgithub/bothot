import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { loadPublicApiConfig } from '@/lib/public-api/config';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError, requestIpDigest } from '@/lib/public-api/http';
import { getLeaderboard } from '@/lib/public-api/leaderboard';
import { checkPublicRateLimit } from '@/lib/public-api/rate-limit';
import { LeaderboardQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = request.nextUrl.searchParams;
    const connectors = [...new Set(
      params.getAll('connectors')
        .flatMap((value) => value.split(','))
        .map((value) => value.trim())
        .filter(Boolean),
    )];
    const parsed = LeaderboardQuerySchema.safeParse({
      board: params.get('board') ?? undefined,
      locale: params.get('locale') ?? undefined,
      connectors: connectors.length > 0 ? connectors : undefined,
      onlyLowRisk: params.get('onlyLowRisk') ?? undefined,
      hideInsufficient: params.get('hideInsufficient') ?? undefined,
      safetyLevel: params.get('safetyLevel') ?? undefined,
      hasRoutine: params.get('hasRoutine') ?? undefined,
      category: params.get('category') ?? undefined,
      q: params.get('q') ?? undefined,
      page: params.get('page') ?? undefined,
      redPage: params.get('redPage') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
    });
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    if (parsed.data.q) {
      const config = await loadPublicApiConfig();
      const digest = requestIpDigest(request);
      const decision = await checkPublicRateLimit(
        `public:search:${digest}`,
        config.searchRatePerMinute,
        60,
      );
      if (decision === 'limited') throw new PublicApiError('rate_limited', 429);
      if (decision === 'unavailable') throw new PublicApiError('service_unavailable', 503);
    }

    const session = await auth();
    const result = await getLeaderboard({
      query: parsed.data,
      userId: session?.user.id ?? null,
    });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-leaderboard');
    return toErrorResponse(error);
  }
}
