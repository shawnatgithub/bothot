import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getBotDetail } from '@/lib/public-api/detail';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { LocaleSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const routeParamsSchema = z.object({
  slug: z.string().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = routeParamsSchema.safeParse(await context.params);
    const locale = LocaleSchema.safeParse(request.nextUrl.searchParams.get('locale') ?? 'en');
    if (!params.success || !locale.success) throw new PublicApiError('invalid_request', 400);

    const session = await auth();
    const result = await getBotDetail({
      slug: params.data.slug,
      locale: locale.data,
      userId: session?.user.id ?? null,
    });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-bot-detail');
    return toErrorResponse(error);
  }
}
