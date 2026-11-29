import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { createAppeal, listAppeals } from '@/lib/public-api/appeal';
import { revalidateRankings } from '@/lib/ranking/cache';
import { AppealListQuerySchema, CreateAppealSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const { userId } = await requirePermission('appeal.create');
    const payload = CreateAppealSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const result = await createAppeal({ userId, payload: payload.data });
    revalidateRankings();
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-appeal', error);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = request.nextUrl.searchParams;
    const query = AppealListQuerySchema.safeParse({
      locale: params.get('locale') ?? undefined,
      page: params.get('page') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
    });
    if (!query.success) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('appeal.create');
    const result = await listAppeals({ userId, ...query.data });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-appeals', error);
  }
}
