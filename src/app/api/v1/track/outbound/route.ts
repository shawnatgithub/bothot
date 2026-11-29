import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { BotNotActiveError, trackOutbound } from '@/lib/tracking/outbound';
import { extractClientIp, requireTrackingHashSecret } from '@/lib/tracking/privacy';
import { OutboundTrackSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function allowedOrigin(request: NextRequest): string | null {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }

  const parsed = OutboundTrackSchema.safeParse(payload);
  if (!parsed.success) return json({ error: 'Invalid request' }, 400);

  const origin = allowedOrigin(request);
  if (!origin) return json({ error: 'Tracking unavailable' }, 503);
  if (
    request.headers.get('origin') !== origin ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return json({ error: 'Forbidden' }, 403);
  }

  const ip = extractClientIp(request.headers);
  if (!ip) return json({ error: 'Invalid request' }, 400);

  try {
    requireTrackingHashSecret();
  } catch {
    return json({ error: 'Tracking unavailable' }, 503);
  }

  try {
    const session = await auth();
    await trackOutbound({
      payload: parsed.data,
      context: {
        ip,
        userAgent: request.headers.get('user-agent'),
        cookieHeader: request.headers.get('cookie'),
        userId: session?.user.id ?? null,
        userRole: session?.user.role ?? null,
        now: new Date(),
      },
    });
    return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof BotNotActiveError) return json({ error: 'Not found' }, 404);
    Sentry.captureException(new Error('Outbound tracking failed'), {
      tags: { job: 'outbound-track' },
    });
    return json({ error: 'Internal server error' }, 500);
  }
}
