import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { PublicApiError } from '@/lib/public-api/errors';
import { listAdminNewsArticles } from '@/lib/news/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const STATUSES = new Set(['approved', 'pending', 'rejected', 'hidden']);
const TOPICS = new Set(['bot', 'agent', 'automation', 'general']);

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requirePermission('news.manage');
    const params = request.nextUrl.searchParams;
    const status = params.get('status');
    const topic = params.get('topic');
    const sourceSlug = params.get('source');
    const rawLimit = params.get('limit');
    if (status !== null && !STATUSES.has(status)) throw new PublicApiError('invalid_request', 400);
    if (topic !== null && !TOPICS.has(topic)) throw new PublicApiError('invalid_request', 400);
    if (rawLimit !== null && !/^(?:[1-9][0-9]{0,2})$/.test(rawLimit)) {
      throw new PublicApiError('invalid_request', 400);
    }
    if (sourceSlug !== null && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(sourceSlug)) {
      throw new PublicApiError('invalid_request', 400);
    }

    const articles = await listAdminNewsArticles({
      status: status === null ? null : (status as 'approved' | 'pending' | 'rejected' | 'hidden'),
      topic: topic === null ? null : (topic as 'bot' | 'agent' | 'automation' | 'general'),
      sourceSlug,
      limit: rawLimit === null ? undefined : Number(rawLimit),
    });
    return NextResponse.json({ articles }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('admin-news-articles-list', error);
  }
}
