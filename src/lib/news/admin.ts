import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { NewsArticleStatus } from '@/generated/prisma/enums';
import type { NewsArticleStatus as NewsArticleStatusValue, NewsTopic } from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import { recordAdminAudit } from '@/lib/rbac';
import { PublicApiError } from '@/lib/public-api/errors';
import {
  AdminNewsSourceInputSchema,
} from './contracts';
import { refreshOfficialNews } from './store';
import type { NewsRefreshResult } from './contracts';

const ADMIN_LIST_LIMIT = 50;

function toArticleStatus(value: 'approved' | 'pending' | 'rejected' | 'hidden'): NewsArticleStatusValue {
  return value as NewsArticleStatusValue;
}

export interface AdminNewsSourceRow {
  id: string;
  slug: string;
  name: string;
  nameZh: string | null;
  kind: string;
  feedUrl: string;
  siteUrl: string | null;
  language: string;
  topicFocus: NewsTopic | null;
  config: unknown;
  autoApprove: boolean;
  enabled: boolean;
  fetchIntervalMin: number;
  maxItemsPerFetch: number;
  lastFetchedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  articleCount: number;
  pendingCount: number;
}

export async function listAdminNewsSources(): Promise<AdminNewsSourceRow[]> {
  const sources = await prisma.newsSource.findMany({
    orderBy: { slug: 'asc' },
    include: {
      _count: { select: { articles: true } },
    },
  });

  const pendingCounts = await prisma.newsArticle.groupBy({
    by: ['sourceId'],
    where: { status: NewsArticleStatus.pending },
    _count: { _all: true },
  });
  const pendingBySource = new Map(pendingCounts.map((row) => [row.sourceId, row._count._all]));

  return sources.map((source) => ({
    id: source.id,
    slug: source.slug,
    name: source.name,
    nameZh: source.nameZh,
    kind: source.kind,
    feedUrl: source.feedUrl,
    siteUrl: source.siteUrl,
    language: source.language,
    topicFocus: source.topicFocus,
    config: source.config,
    autoApprove: source.autoApprove,
    enabled: source.enabled,
    fetchIntervalMin: source.fetchIntervalMin,
    maxItemsPerFetch: source.maxItemsPerFetch,
    lastFetchedAt: source.lastFetchedAt?.toISOString() ?? null,
    lastStatus: source.lastStatus ?? null,
    lastError: source.lastError,
    articleCount: source._count.articles,
    pendingCount: pendingBySource.get(source.id) ?? 0,
  }));
}

export async function createNewsSource(actorId: string, input: unknown): Promise<AdminNewsSourceRow> {
  const parsed = AdminNewsSourceInputSchema.safeParse(input);
  if (!parsed.success) throw new PublicApiError('invalid_request', 400);

  const existing = await prisma.newsSource.findUnique({ where: { slug: parsed.data.slug } });
  if (existing) throw new PublicApiError('conflict', 409);

  const created = await prisma.newsSource.create({
    data: {
      slug: parsed.data.slug,
      name: parsed.data.name,
      nameZh: parsed.data.nameZh ?? null,
      kind: parsed.data.kind,
      feedUrl: parsed.data.feedUrl,
      siteUrl: parsed.data.siteUrl ?? null,
      language: parsed.data.language,
      topicFocus: parsed.data.topicFocus ?? null,
      config: parsed.data.config ? parsed.data.config : Prisma.DbNull,
      autoApprove: parsed.data.autoApprove,
      enabled: parsed.data.enabled,
      fetchIntervalMin: parsed.data.fetchIntervalMin,
      maxItemsPerFetch: parsed.data.maxItemsPerFetch,
    },
  });

  await recordAdminAudit(prisma, {
    actorId,
    action: 'news.manage',
    entityType: 'news_source',
    entityId: created.id,
    after: { slug: created.slug, enabled: created.enabled, trigger: 'manual' },
  });

  return {
    id: created.id,
    slug: created.slug,
    name: created.name,
    nameZh: created.nameZh,
    kind: created.kind,
    feedUrl: created.feedUrl,
    siteUrl: created.siteUrl,
    language: created.language,
    topicFocus: created.topicFocus,
    config: created.config,
    autoApprove: created.autoApprove,
    enabled: created.enabled,
    fetchIntervalMin: created.fetchIntervalMin,
    maxItemsPerFetch: created.maxItemsPerFetch,
    lastFetchedAt: created.lastFetchedAt?.toISOString() ?? null,
    lastStatus: created.lastStatus ?? null,
    lastError: created.lastError,
    articleCount: 0,
    pendingCount: 0,
  };
}

export async function updateNewsSource(
  actorId: string,
  id: string,
  input: unknown,
): Promise<AdminNewsSourceRow> {
  const parsed = AdminNewsSourceInputSchema.safeParse(input);
  if (!parsed.success) throw new PublicApiError('invalid_request', 400);

  const existing = await prisma.newsSource.findUnique({ where: { id } });
  if (!existing) throw new PublicApiError('not_found', 404);
  if (existing.slug !== parsed.data.slug) {
    const slugOwner = await prisma.newsSource.findUnique({ where: { slug: parsed.data.slug } });
    if (slugOwner) throw new PublicApiError('conflict', 409);
  }

  const updated = await prisma.newsSource.update({
    where: { id },
    data: {
      slug: parsed.data.slug,
      name: parsed.data.name,
      nameZh: parsed.data.nameZh ?? null,
      kind: parsed.data.kind,
      feedUrl: parsed.data.feedUrl,
      siteUrl: parsed.data.siteUrl ?? null,
      language: parsed.data.language,
      topicFocus: parsed.data.topicFocus ?? null,
      config: parsed.data.config ? parsed.data.config : Prisma.DbNull,
      autoApprove: parsed.data.autoApprove,
      enabled: parsed.data.enabled,
      fetchIntervalMin: parsed.data.fetchIntervalMin,
      maxItemsPerFetch: parsed.data.maxItemsPerFetch,
    },
  });

  await recordAdminAudit(prisma, {
    actorId,
    action: 'news.manage',
    entityType: 'news_source',
    entityId: updated.id,
    before: { slug: existing.slug, enabled: existing.enabled, autoApprove: existing.autoApprove },
    after: { slug: updated.slug, enabled: updated.enabled, autoApprove: updated.autoApprove },
  });

  return {
    id: updated.id,
    slug: updated.slug,
    name: updated.name,
    nameZh: updated.nameZh,
    kind: updated.kind,
    feedUrl: updated.feedUrl,
    siteUrl: updated.siteUrl,
    language: updated.language,
    topicFocus: updated.topicFocus,
    config: updated.config,
    autoApprove: updated.autoApprove,
    enabled: updated.enabled,
    fetchIntervalMin: updated.fetchIntervalMin,
    maxItemsPerFetch: updated.maxItemsPerFetch,
    lastFetchedAt: updated.lastFetchedAt?.toISOString() ?? null,
    lastStatus: updated.lastStatus ?? null,
    lastError: updated.lastError,
    articleCount: 0,
    pendingCount: 0,
  };
}

export async function deleteNewsSource(actorId: string, id: string): Promise<void> {
  const existing = await prisma.newsSource.findUnique({ where: { id } });
  if (!existing) throw new PublicApiError('not_found', 404);

  await prisma.newsSource.delete({ where: { id } });
  await recordAdminAudit(prisma, {
    actorId,
    action: 'news.manage',
    entityType: 'news_source',
    entityId: id,
    before: { slug: existing.slug, enabled: existing.enabled },
  });
}

export interface AdminNewsArticleRow {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  imageUrl: string | null;
  topic: NewsTopic;
  language: string;
  status: string;
  clickCount: number;
  publishedAt: string;
  fetchedAt: string;
  sourceSlug: string;
  sourceName: string;
}

export async function listAdminNewsArticles(options: {
  status?: 'approved' | 'pending' | 'rejected' | 'hidden' | null;
  topic?: NewsTopic | null;
  sourceSlug?: string | null;
  limit?: number;
}): Promise<AdminNewsArticleRow[]> {
  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? ADMIN_LIST_LIMIT)), 100);
  const articles = await prisma.newsArticle.findMany({
    where: {
      ...(options.status ? { status: toArticleStatus(options.status) } : {}),
      ...(options.topic ? { topic: options.topic } : {}),
      ...(options.sourceSlug ? { source: { slug: options.sourceSlug } } : {}),
    },
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    take: limit,
    include: { source: { select: { slug: true, name: true } } },
  });

  return articles.map((article) => ({
    id: article.id,
    title: article.title,
    summary: article.summary,
    url: article.url,
    imageUrl: article.imageUrl,
    topic: article.topic,
    language: article.language,
    status: article.status,
    clickCount: article.clickCount,
    publishedAt: article.publishedAt.toISOString(),
    fetchedAt: article.fetchedAt.toISOString(),
    sourceSlug: article.source.slug,
    sourceName: article.source.name,
  }));
}

export async function setNewsArticleStatus(
  actorId: string,
  id: string,
  status: 'approved' | 'pending' | 'rejected' | 'hidden',
): Promise<AdminNewsArticleRow> {
  const existing = await prisma.newsArticle.findUnique({
    where: { id },
    include: { source: { select: { slug: true, name: true } } },
  });
  if (!existing) throw new PublicApiError('not_found', 404);

  const updated = await prisma.newsArticle.update({
    where: { id },
    data: { status: toArticleStatus(status) },
    include: { source: { select: { slug: true, name: true } } },
  });

  await recordAdminAudit(prisma, {
    actorId,
    action: 'news.manage',
    entityType: 'news_article',
    entityId: updated.id,
    before: { status: existing.status, topic: existing.topic },
    after: { status: updated.status, topic: updated.topic },
  });

  return {
    id: updated.id,
    title: updated.title,
    summary: updated.summary,
    url: updated.url,
    imageUrl: updated.imageUrl,
    topic: updated.topic,
    language: updated.language,
    status: updated.status,
    clickCount: updated.clickCount,
    publishedAt: updated.publishedAt.toISOString(),
    fetchedAt: updated.fetchedAt.toISOString(),
    sourceSlug: updated.source.slug,
    sourceName: updated.source.name,
  };
}

export interface AdminNewsLogRow {
  id: string;
  sourceSlug: string;
  sourceName: string;
  trigger: string;
  status: string;
  fetched: number;
  inserted: number;
  skipped: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export async function listAdminFetchLogs(limit = 20): Promise<AdminNewsLogRow[]> {
  const capped = Math.min(Math.max(1, Math.floor(limit)), 100);
  const logs = await prisma.newsFetchLog.findMany({
    orderBy: { startedAt: 'desc' },
    take: capped,
    include: { source: { select: { slug: true, name: true } } },
  });
  return logs.map((log) => ({
    id: log.id,
    sourceSlug: log.source.slug,
    sourceName: log.source.name,
    trigger: log.trigger,
    status: log.status,
    fetched: log.fetched,
    inserted: log.inserted,
    skipped: log.skipped,
    error: log.error,
    startedAt: log.startedAt.toISOString(),
    finishedAt: log.finishedAt?.toISOString() ?? null,
  }));
}

export async function runManualFetch(
  actorId: string,
  options: { sourceSlug?: string | null } = {},
): Promise<NewsRefreshResult> {
  const result = await refreshOfficialNews({
    trigger: 'manual',
    force: true,
    sourceSlug: options.sourceSlug ?? undefined,
  });
  await recordAdminAudit(prisma, {
    actorId,
    action: 'news.manage',
    entityType: 'news_source',
    entityId: options.sourceSlug ?? 'all',
    after: { count: Math.min(result.itemCount, 10_000), trigger: 'manual', result: result.ok ? 'success' : 'failure' },
  });
  return result;
}
