import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { loadPublicApiConfig } from '@/lib/public-api/config';
import { normalizeDeveloperHandle } from '@/lib/public-api/developer-handle';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { checkPublicRateLimit } from '@/lib/public-api/rate-limit';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { setDeveloperFollow } from '@/lib/public-api/my-bots';
import { DeveloperFollowRequestSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const payload = DeveloperFollowRequestSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);
    const handle = normalizeDeveloperHandle(payload.data.provider, payload.data.handle);
    if (!handle) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('developer.follow');
    const config = await loadPublicApiConfig();
    const decision = await checkPublicRateLimit(
      `public:developer-follow:${userId}`,
      config.personalizationRatePerMinute,
      60,
    );
    if (decision === 'limited') throw new PublicApiError('rate_limited', 429);
    if (decision === 'unavailable') throw new PublicApiError('service_unavailable', 503);

    const result = await setDeveloperFollow({
      userId,
      provider: payload.data.provider,
      handle,
      active: payload.data.active,
    });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-developer-follow', error);
  }
}
