import { NextRequest, NextResponse } from 'next/server';
import { getNewsList } from '@/lib/news/queries';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLIC_CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120',
  'X-Content-Type-Options': 'nosniff',
} as const;

const TOPICS = new Set(['bot', 'agent', 'automation', 'general']);

function parseCursor(value: string | null): string | null {
  if (value === null) return null;
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(value)) {
    throw new PublicApiError('invalid_request', 400);
  }
  return value;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    for (const key of ['topic', 'cursor', 'limit']) {
      if (params.getAll(key).length > 1) throw new PublicApiError('invalid_request', 400);
    }
    const topic = params.get('topic');
    if (topic !== null && !TOPICS.has(topic)) throw new PublicApiError('invalid_request', 400);
    const rawLimit = params.get('limit');
    if (rawLimit !== null && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(rawLimit)) {
      throw new PublicApiError('invalid_request', 400);
    }

    const page = await getNewsList({
      topic: topic === null ? null : (topic as 'bot' | 'agent' | 'automation' | 'general'),
      cursor: parseCursor(params.get('cursor')),
      limit: rawLimit === null ? undefined : Number(rawLimit),
    });
    return NextResponse.json(page, { headers: PUBLIC_CACHE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-news-list');
    return toErrorResponse(error);
  }
}
