import 'server-only';
import {
  type NewsRefreshResult,
  type OfficialNewsItem,
  type OfficialNewsView,
} from './contracts';
import { prisma } from '@/lib/db';
import { createNewsId } from './normalize';
import { runNewsRefresh } from './ingest';

export const NEWS_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

function unavailableView(): OfficialNewsView {
  return { status: 'unavailable', items: [], refreshedAt: null, stale: false };
}

function emptyView(refreshedAt: string | null = null): OfficialNewsView {
  return { status: 'empty', items: [], refreshedAt, stale: false };
}

function articleViewSourceUrl(articleUrl: string, siteUrl: string | null): string {
  if (siteUrl) return siteUrl;
  try {
    return new URL(articleUrl).origin;
  } catch {
    return articleUrl;
  }
}

function toOfficialItem(item: {
  canonicalKey: string;
  url: string;
  title: string;
  summary: string | null;
  imageUrl: string | null;
  author: string | null;
  publishedAt: Date;
  fetchedAt: Date;
  language: string;
}, source: { name: string; siteUrl: string | null }): OfficialNewsItem {
  const base: OfficialNewsItem = {
    id: createNewsId(item.canonicalKey),
    canonicalUrl: item.canonicalKey,
    title: item.title,
    summary: item.summary ?? '',
    sourceName: source.name,
    sourceUrl: articleViewSourceUrl(item.url, source.siteUrl),
    articleUrl: item.url,
    publishedAt: item.publishedAt.toISOString(),
    language: item.language,
  };
  return {
    ...base,
    ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
    ...(item.author ? { author: item.author } : {}),
  };
}

/**
 * 首页「官方动态」栏目读取：直接读取已通过审核（approved）的聚合
 * 文章，取最新 limit 条。数据库不可用时返回 unavailable，页面侧
 * 已有兜底展示，不会抛错影响首页渲染。
 */
export async function getOfficialNews(options: {
  now?: () => Date;
  limit?: number;
} = {}): Promise<OfficialNewsView> {
  const requestedLimit = options.limit ?? 6;
  const limit = Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= 20
    ? requestedLimit
    : 6;

  try {
    const articles = await prisma.newsArticle.findMany({
      where: { status: 'approved' },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        canonicalKey: true,
        url: true,
        title: true,
        summary: true,
        imageUrl: true,
        author: true,
        publishedAt: true,
        fetchedAt: true,
        language: true,
        source: { select: { name: true, siteUrl: true } },
      },
    });

    if (articles.length === 0) return emptyView();
    const items = articles.map((article) => toOfficialItem(article, article.source));
    const refreshedAt = articles.reduce<string>((latest, article) => {
      const stamp = article.fetchedAt.toISOString();
      return stamp > latest ? stamp : latest;
    }, articles[0]!.fetchedAt.toISOString());
    const now = (options.now ?? (() => new Date()))().getTime();

    return {
      status: 'ready',
      items,
      refreshedAt,
      stale: now - Date.parse(refreshedAt) > NEWS_STALE_AFTER_MS,
    };
  } catch {
    return unavailableView();
  }
}

/**
 * 聚合刷新编排（服务端入口）：注入全局 prisma 后委托给
 * ingest.runNewsRefresh；定时任务、后台手动抓取共用。
 */
export async function refreshOfficialNews(options: {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  trigger?: 'cron' | 'manual';
  force?: boolean;
  sourceSlug?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
} = {}): Promise<NewsRefreshResult> {
  return runNewsRefresh(prisma, options);
}
