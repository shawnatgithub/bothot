import { NewsArticleStatus, NewsFetchStatus } from '@/generated/prisma/enums';
import type { NewsSource, PrismaClient } from '@/generated/prisma/client';
import {
  NewsApiSourceConfigSchema,
  type NewsCollectionErrorCode,
  type NewsApiSourceConfig,
  type NewsRefreshResult,
  type NewsSourceResult,
  type OfficialFeedSource,
  type OfficialNewsItem,
} from './contracts';
import { fetchOfficialFeed } from './collector';
import { fetchJsonApiSource } from './api-source';
import { isDuplicateSummary, isNoiseNewsTitle } from './normalize';
import { NewsCollectionError } from './parser';
import { classifyNewsTopic, resolveNewsTopic } from './topics';

export type NewsFetchTrigger = 'cron' | 'manual';

export interface SourceIngestResult {
  readonly slug: string;
  readonly status: 'ok' | 'error';
  readonly fetched: number;
  readonly inserted: number;
  readonly skipped: number;
  readonly error?: NewsCollectionErrorCode;
}

export function toFeedSource(source: NewsSource): OfficialFeedSource {
  return {
    id: source.slug,
    name: source.name,
    sourceUrl: source.siteUrl ?? source.feedUrl,
    feedUrl: source.feedUrl,
    language: source.language,
  };
}

export function parseNewsApiConfig(config: unknown): NewsApiSourceConfig | null {
  const parsed = NewsApiSourceConfigSchema.safeParse(config);
  return parsed.success ? parsed.data : null;
}

export async function fetchNewsItems(
  source: NewsSource,
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number; maxResponseBytes?: number; now?: () => Date } = {},
): Promise<OfficialNewsItem[]> {
  const feedSource = toFeedSource(source);
  if (source.kind === 'api') {
    const config = parseNewsApiConfig(source.config);
    if (!config) throw new NewsCollectionError('invalid_url');
    return fetchJsonApiSource(feedSource, config, fetchImpl, options);
  }
  return fetchOfficialFeed(feedSource, fetchImpl, options);
}

function errorCode(error: unknown): NewsCollectionErrorCode {
  return error instanceof NewsCollectionError ? error.code : 'network_error';
}

function maxErrorLength(value: string): string {
  return value.length > 300 ? `${value.slice(0, 297)}…` : value;
}

/**
 * 单个订阅源的入库流程：抓取 → 相关性过滤（采集器内已完成）→
 * 主题分类 → createMany skipDuplicates（(sourceId, externalId) 与
 * canonicalKey 双重唯一约束去重）→ 写抓取日志并回写源状态。
 * prisma client 由调用方注入（RSC 内传全局 prisma，脚本传本地 client）。
 */
export async function ingestNewsSource(
  client: PrismaClient,
  source: NewsSource,
  options: {
    fetchImpl?: typeof fetch;
    now?: () => Date;
    trigger: NewsFetchTrigger;
    timeoutMs?: number;
    maxResponseBytes?: number;
  },
): Promise<SourceIngestResult> {
  const now = options.now ?? (() => new Date());
  const fetchedAt = now();

  try {
    const items = await fetchNewsItems(source, options.fetchImpl ?? fetch, {
      timeoutMs: options.timeoutMs,
      maxResponseBytes: options.maxResponseBytes,
      now,
    });

    // 噪声过滤（quiz/软文/推广）+ 单源条数上限
    const capped = items.filter((item) => !isNoiseNewsTitle(item.title))
      .slice(0, source.maxItemsPerFetch);
    const rows = capped.map((item) => {
      const classified = classifyNewsTopic(item.title, item.summary);
      const summary = item.summary && !isDuplicateSummary(item.title, item.summary)
        ? item.summary
        : null;
      return {
        sourceId: source.id,
        externalId: item.id,
        canonicalKey: item.canonicalUrl,
        url: item.articleUrl,
        title: item.title,
        summary,
        imageUrl: item.imageUrl ?? null,
        author: item.author ?? null,
        language: item.language,
        topic: resolveNewsTopic(classified.topic, source.topicFocus),
        keywords: classified.keywords,
        status: source.autoApprove ? NewsArticleStatus.approved : NewsArticleStatus.pending,
        publishedAt: new Date(item.publishedAt),
        fetchedAt,
      };
    });

    let inserted = 0;
    if (rows.length > 0) {
      const result = await client.newsArticle.createMany({ data: rows, skipDuplicates: true });
      inserted = result.count;
    }
    const fetched = rows.length;
    const skipped = fetched - inserted;

    await client.newsFetchLog.create({
      data: {
        sourceId: source.id,
        trigger: options.trigger,
        status: NewsFetchStatus.success,
        fetched,
        inserted,
        skipped,
        startedAt: fetchedAt,
        finishedAt: now(),
      },
    });
    await client.newsSource.update({
      where: { id: source.id },
      data: {
        lastFetchedAt: fetchedAt,
        lastStatus: NewsFetchStatus.success,
        lastError: null,
      },
    });

    return { slug: source.slug, status: 'ok', fetched, inserted, skipped };
  } catch (error) {
    const code = errorCode(error);
    await client.newsFetchLog.create({
      data: {
        sourceId: source.id,
        trigger: options.trigger,
        status: NewsFetchStatus.failed,
        error: maxErrorLength(code),
        startedAt: fetchedAt,
        finishedAt: now(),
      },
    }).catch(() => undefined);
    await client.newsSource.update({
      where: { id: source.id },
      data: {
        lastFetchedAt: fetchedAt,
        lastStatus: NewsFetchStatus.failed,
        lastError: maxErrorLength(code),
      },
    }).catch(() => undefined);

    return { slug: source.slug, status: 'error', fetched: 0, inserted: 0, skipped: 0, error: code };
  }
}

export function toSourceResult(result: SourceIngestResult): NewsSourceResult {
  const base: NewsSourceResult = {
    sourceId: result.slug,
    status: result.status,
    itemCount: Math.min(result.inserted, 100),
  };
  if (result.status === 'error' && result.error) {
    return { ...base, error: result.error };
  }
  return base;
}

function isDue(source: Pick<NewsSource, 'lastFetchedAt' | 'fetchIntervalMin'>, now: Date): boolean {
  if (!source.lastFetchedAt) return true;
  return now.getTime() - source.lastFetchedAt.getTime() >= source.fetchIntervalMin * 60 * 1000;
}

/**
 * 聚合刷新编排：从数据库读取启用中的订阅源，按 fetchIntervalMin
 * 过滤到期源，逐源执行 ingest（单源失败不影响其他源），返回与
 * Vercel Cron 契约兼容的 NewsRefreshResult。client 由调用方注入。
 */
export async function runNewsRefresh(
  client: PrismaClient,
  options: {
    fetchImpl?: typeof fetch;
    now?: () => Date;
    trigger?: NewsFetchTrigger;
    force?: boolean;
    sourceSlug?: string;
    timeoutMs?: number;
    maxResponseBytes?: number;
  } = {},
): Promise<NewsRefreshResult> {
  const now = options.now ?? (() => new Date());
  const trigger: NewsFetchTrigger = options.trigger ?? 'cron';
  const refreshedAt = now().toISOString();

  let sources: NewsSource[];
  try {
    sources = await client.newsSource.findMany({
      where: {
        enabled: true,
        ...(options.sourceSlug ? { slug: options.sourceSlug } : {}),
      },
      orderBy: { slug: 'asc' },
    });
  } catch {
    return {
      ok: false,
      status: 'unavailable',
      stored: false,
      preserved: false,
      itemCount: 0,
      refreshedAt: null,
      sources: [],
    };
  }

  const due = options.force
    ? sources
    : sources.filter((source) => isDue(source, now()));
  if (due.length === 0) {
    return {
      ok: true,
      status: 'empty',
      stored: false,
      preserved: false,
      itemCount: 0,
      refreshedAt,
      sources: [],
    };
  }

  const results = await Promise.all(due.map((source) => ingestNewsSource(client, source, {
    fetchImpl: options.fetchImpl,
    now,
    trigger,
    timeoutMs: options.timeoutMs,
    maxResponseBytes: options.maxResponseBytes,
  })));

  const sourceResults: NewsSourceResult[] = results.map(toSourceResult);
  const anyOk = results.some((result) => result.status === 'ok');
  const inserted = results.reduce((sum, result) => sum + result.inserted, 0);

  return {
    ok: anyOk,
    status: anyOk ? 'refreshed' : 'unavailable',
    stored: anyOk,
    preserved: false,
    itemCount: inserted,
    refreshedAt,
    sources: sourceResults,
  };
}
