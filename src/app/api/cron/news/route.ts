import { timingSafeEqual } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { refreshOfficialNews } from '@/lib/news';
import { NewsRefreshResultSchema } from '@/lib/news/contracts';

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
    const result = NewsRefreshResultSchema.parse(await refreshOfficialNews());
    if (!result.ok) {
      Sentry.captureException(new Error('Official news sources failed'), {
        tags: { job: 'news-refresh' },
      });
    }
    return NextResponse.json(result, {
      status: result.ok ? 200 : 503,
      headers: NO_STORE_HEADERS,
    });
  } catch {
    Sentry.captureException(new Error('Official news refresh failed'), {
      tags: { job: 'news-refresh' },
    });
    return NextResponse.json(
      { error: 'Official news refresh failed' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
