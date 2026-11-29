import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { createSubmission, listSubmissions } from '@/lib/public-api/submission';
import { CreateSubmissionSchema, SubmissionListQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const { userId, role } = await requirePermission('submission.create');
    const payload = CreateSubmissionSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const result = await createSubmission({ userId, role, payload: payload.data });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-submission', error);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = request.nextUrl.searchParams;
    const query = SubmissionListQuerySchema.safeParse({
      page: params.get('page') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
    });
    if (!query.success) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('submission.create');
    const result = await listSubmissions({ userId, ...query.data });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-submissions', error);
  }
}
