import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { fetchGitHubCitations } from '@/lib/adapters';
import { CitationProviderError } from '@/lib/adapters/errors';
import { ingestCitations } from '@/lib/adapters/ingest';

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

function json(body: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(body, { ...init, headers: { ...NO_STORE_HEADERS, ...init?.headers } });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET ?? '';
  if (!authorized(request.headers.get('authorization'), secret)) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }

  const untilTime = new Date();
  const sinceTime = new Date(untilTime.getTime() - 24 * 60 * 60 * 1000);
  const query = process.env.GITHUB_CITATION_QUERY?.trim() || 'x.ai/bot';

  let records: Awaited<ReturnType<typeof fetchGitHubCitations>>;
  try {
    records = await fetchGitHubCitations(query, sinceTime, { untilTime, maxResults: 100 });
  } catch (error) {
    if (error instanceof CitationProviderError && error.status === 429) {
      const retryAfter = error.retryAfterSeconds;
      return json(
        { error: 'Citation provider rate limited' },
        {
          status: 503,
          headers: retryAfter === undefined ? undefined : { 'Retry-After': String(retryAfter) },
        },
      );
    }
    return json({ error: 'Citation provider failed' }, { status: 502 });
  }

  try {
    const result = await ingestCitations(records, { collectedVia: 'api' });
    return json({
      ok: true,
      source: 'github',
      ...result,
      sinceTime: sinceTime.toISOString(),
      untilTime: untilTime.toISOString(),
    });
  } catch {
    return json({ error: 'Citation ingestion failed' }, { status: 500 });
  }
}
