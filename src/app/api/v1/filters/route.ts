import { NextRequest, NextResponse } from 'next/server';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { getPublicFilters } from '@/lib/public-api/filters';
import { PublicFiltersQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const parsed = PublicFiltersQuerySchema.safeParse({
      locale: request.nextUrl.searchParams.get('locale') ?? undefined,
    });
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    const result = await getPublicFilters(parsed.data.locale);
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-filters');
    return toErrorResponse(error);
  }
}
