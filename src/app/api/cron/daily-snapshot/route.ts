import { timingSafeEqual } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { generateDailySnapshot } from '@/lib/ranking';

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

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request.headers.get('authorization'), process.env.CRON_SECRET ?? '')) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const summary = await generateDailySnapshot({ now: new Date() });
    return NextResponse.json({ ok: true, ...summary }, { headers: NO_STORE_HEADERS });
  } catch {
    Sentry.captureException(new Error('Daily snapshot failed'), {
      tags: { job: 'daily-snapshot' },
    });
    return NextResponse.json(
      { error: 'Daily snapshot failed' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
