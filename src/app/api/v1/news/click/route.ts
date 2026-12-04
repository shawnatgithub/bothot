import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { registerNewsClick } from '@/lib/news/queries';
import { checkPublicRateLimit } from '@/lib/public-api/rate-limit';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { extractClientIp } from '@/lib/tracking/privacy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const ClickBodySchema = z.object({
  articleId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
}).strict();

function allowedOrigin(request: NextRequest): string | null {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const origin = allowedOrigin(request);
    if (
      !origin ||
      request.headers.get('origin') !== origin ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    ) {
      throw new PublicApiError('forbidden', 403);
    }

    const body = await request.json().catch(() => null);
    const parsed = ClickBodySchema.safeParse(body);
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    const ip = extractClientIp(request.headers);
    if (ip) {
      const limit = await checkPublicRateLimit(`news-click:${ip}`, 30, 60);
      if (limit === 'limited') throw new PublicApiError('rate_limited', 429);
      // Redis 不可用时降级放行：点击计数非关键路径
    }

    const accepted = await registerNewsClick(parsed.data.articleId);
    return NextResponse.json({ ok: accepted }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-news-click');
    return toErrorResponse(error);
  }
}
