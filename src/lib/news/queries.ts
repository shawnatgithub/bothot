import 'server-only';
import type { NewsTopic } from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';

export interface NewsListItem {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  imageUrl: string | null;
  author: string | null;
  publishedAt: string;
  language: string;
  topic: NewsTopic;
  sourceName: string;
  sourceNameZh: string | null;
}

export interface NewsListPage {
  items: NewsListItem[];
  nextCursor: string | null;
}

export interface PublicNewsSource {
  slug: string;
  name: string;
  nameZh: string | null;
  kind: 'rss' | 'api';
  language: string;
  topicFocus: NewsTopic | null;
}

const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;
const HOT_WINDOW_DAYS = 7;

function encodeCursor(publishedAt: Date, id: string): string {
  return Buffer.from(`${publishedAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { publishedAt: Date; id: string } | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const separator = raw.lastIndexOf('|');
    if (separator <= 0) return null;
    const publishedAt = new Date(raw.slice(0, separator));
    const id = raw.slice(separator + 1);
    if (!Number.isFinite(publishedAt.getTime()) || !id) return null;
    return { publishedAt, id };
  } catch {
    return null;
  }
}

function toItem(article: {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  imageUrl: string | null;
  author: string | null;
  publishedAt: Date;
  language: string;
  topic: NewsTopic;
  source: { name: string; nameZh: string | null };
}): NewsListItem {
  return {
    id: article.id,
    title: article.title,
    summary: article.summary,
    url: article.url,
    imageUrl: article.imageUrl,
    author: article.author,
    publishedAt: article.publishedAt.toISOString(),
    language: article.language,
    topic: article.topic,
    sourceName: article.source.name,
    sourceNameZh: article.source.nameZh,
  };
}

/**
 * 新闻列表（36Kr 式信息流）：approved 文章按发布时间倒序，
 * (publishedAt, id) 复合 keyset 分页，支持主题过滤。
 */
export async function getNewsList(options: {
  topic?: NewsTopic | null;
  cursor?: string | null;
  limit?: number;
} = {}): Promise<NewsListPage> {
  const requestedLimit = options.limit ?? DEFAULT_LIST_LIMIT;
  const limit = Math.min(Math.max(1, Math.floor(requestedLimit)), MAX_LIST_LIMIT);
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;

  const articles = await prisma.newsArticle.findMany({
    where: {
      status: 'approved',
      ...(options.topic ? { topic: options.topic } : {}),
      ...(cursor
        ? {
            OR: [
              { publishedAt: { lt: cursor.publishedAt } },
              { publishedAt: cursor.publishedAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: { source: { select: { name: true, nameZh: true } } },
  });

  const hasMore = articles.length > limit;
  const page = hasMore ? articles.slice(0, limit) : articles;
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor: hasMore && last ? encodeCursor(last.publishedAt, last.id) : null,
  };
}

/**
 * 热榜（36Kr 式侧边栏）：近 7 天内点击量优先，其次发布时间；
 * 不足时回退为同期最新文章，保证栏目始终有内容。
 */
export async function getHotNews(options: { limit?: number; now?: () => Date } = {}): Promise<NewsListItem[]> {
  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? 10)), 20);
  const now = (options.now ?? (() => new Date()))();
  const windowStart = new Date(now.getTime() - HOT_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const hot = await prisma.newsArticle.findMany({
    where: { status: 'approved', publishedAt: { gte: windowStart } },
    orderBy: [{ clickCount: 'desc' }, { publishedAt: 'desc' }],
    take: limit,
    include: { source: { select: { name: true, nameZh: true } } },
  });
  if (hot.length >= limit) return hot.map(toItem);

  const backfill = await prisma.newsArticle.findMany({
    where: {
      status: 'approved',
      publishedAt: { gte: windowStart },
      ...(hot.length > 0 ? { id: { notIn: hot.map((article) => article.id) } } : {}),
    },
    orderBy: [{ publishedAt: 'desc' }],
    take: limit - hot.length,
    include: { source: { select: { name: true, nameZh: true } } },
  });
  return [...hot, ...backfill].map(toItem);
}

/** 侧边栏「订阅源」面板：仅展示启用源的公开元信息。 */
export async function getPublicNewsSources(): Promise<PublicNewsSource[]> {
  const sources = await prisma.newsSource.findMany({
    where: { enabled: true },
    orderBy: { slug: 'asc' },
    select: { slug: true, name: true, nameZh: true, kind: true, language: true, topicFocus: true },
  });
  return sources;
}

/** 新闻点击埋点：仅对 approved 文章计数，供热榜排序使用。 */
export async function registerNewsClick(articleId: string): Promise<boolean> {
  const result = await prisma.newsArticle.updateMany({
    where: { id: articleId, status: 'approved' },
    data: { clickCount: { increment: 1 } },
  });
  return result.count > 0;
}
