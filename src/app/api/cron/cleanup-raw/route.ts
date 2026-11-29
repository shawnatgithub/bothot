import { timingSafeEqual } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { cleanupRawObjects } from '@/lib/tracking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

function authorized(header: string | null, secret: string): boolean {
  const prefix = 'Bearer ';
  if (!header?.startsWith(prefix) || !secret) return false;
  const supplied = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request.headers.get('authorization'), process.env.CRON_SECRET ?? '')) {
    return json({ error: 'Unauthorized' }, 401);
  }

  try {
    const summary = await cleanupRawObjects({ now: new Date() });
    if (summary.failed > 0) {
      Sentry.captureException(new Error('Raw cleanup failed'), {
        tags: { job: 'cleanup-raw' },
        extra: { failed: summary.failed },
      });
      return json({ error: 'Raw cleanup failed' }, 500);
    }
    return json({ ok: true, ...summary }, 200);
  } catch {
    Sentry.captureException(new Error('Raw cleanup failed'), {
      tags: { job: 'cleanup-raw' },
    });
    return json({ error: 'Raw cleanup failed' }, 500);
  }
}
