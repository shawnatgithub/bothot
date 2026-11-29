import { NextRequest, NextResponse } from 'next/server';
import { getOfficialNews } from '@/lib/news';
import { OfficialNewsViewSchema } from '@/lib/news/contracts';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLIC_CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    if (params.getAll('limit').length > 1) throw new PublicApiError('invalid_request', 400);
    const rawLimit = params.get('limit');
    if (rawLimit !== null && !/^(?:[1-9]|1[0-9]|20)$/.test(rawLimit)) {
      throw new PublicApiError('invalid_request', 400);
    }
    const limit = rawLimit === null ? 6 : Number(rawLimit);
    const view = await getOfficialNews({ limit });
    const result = OfficialNewsViewSchema.parse({
      ...view,
      items: view.items.slice(0, limit),
    });
    return NextResponse.json(result, { headers: PUBLIC_CACHE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-news');
    return toErrorResponse(error);
  }
}
