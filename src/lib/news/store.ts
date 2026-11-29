import 'server-only';
import { getRedis } from '@/lib/redis';
import {
  OfficialNewsCacheSchema,
  type NewsRefreshResult,
  type OfficialNewsCache,
  type OfficialNewsView,
} from './contracts';
import { collectOfficialNews } from './collector';
import { mergeNewsItems, sortNewsItems } from './normalize';

export const NEWS_CACHE_KEY = 'news:official:v1';
export const NEWS_CACHE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const NEWS_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export interface NewsRedis {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options: { px: number }): Promise<unknown>;
}

function unavailableView(): OfficialNewsView {
  return { status: 'unavailable', items: [], refreshedAt: null, stale: false };
}

function emptyView(refreshedAt: string | null = null): OfficialNewsView {
  return { status: 'empty', items: [], refreshedAt, stale: false };
}

async function readCache(redis: NewsRedis): Promise<{
  cache: OfficialNewsCache | null;
  failed: boolean;
  unavailable: boolean;
}> {
  try {
    const value = await redis.get(NEWS_CACHE_KEY);
    if (value === null || value === undefined) {
      return { cache: null, failed: false, unavailable: false };
    }
    const parsed = OfficialNewsCacheSchema.safeParse(value);
    return parsed.success
      ? { cache: parsed.data, failed: false, unavailable: false }
      : { cache: null, failed: true, unavailable: false };
  } catch {
    return { cache: null, failed: true, unavailable: true };
  }
}

export async function getOfficialNews(options: {
  redis?: NewsRedis | null;
  now?: () => Date;
  limit?: number;
} = {}): Promise<OfficialNewsView> {
  const redis = options.redis === undefined ? getRedis() : options.redis;
  if (!redis) return unavailableView();
  const previous = await readCache(redis);
  if (previous.failed) return unavailableView();
  if (!previous.cache) return emptyView();

  const cache = previous.cache;
  const now = (options.now ?? (() => new Date()))().getTime();
  const requestedLimit = options.limit ?? 6;
  const limit = Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= 20
    ? requestedLimit
    : 6;
  const items = sortNewsItems(cache.items).slice(0, limit);
  return {
    status: items.length > 0 ? 'ready' : 'empty',
    items,
    refreshedAt: cache.refreshedAt,
    stale: now - Date.parse(cache.refreshedAt) > NEWS_STALE_AFTER_MS,
  };
}

export async function refreshOfficialNews(options: {
  redis?: NewsRedis | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  maxResponseBytes?: number;
} = {}): Promise<NewsRefreshResult> {
  const redis = options.redis === undefined ? getRedis() : options.redis;
  if (!redis) {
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

  const previous = await readCache(redis);
  if (previous.unavailable) {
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
  const now = options.now ?? (() => new Date());
  const refreshedAt = now().toISOString();
  const collection = await collectOfficialNews({
    fetchImpl: options.fetchImpl,
    now,
    timeoutMs: options.timeoutMs,
    maxResponseBytes: options.maxResponseBytes,
  });
  const healthySources = collection.sources.some((source) => source.status === 'ok');
  if (!healthySources) {
    if (previous.cache) {
      return {
        ok: false,
        status: 'preserved',
        stored: false,
        preserved: true,
        itemCount: previous.cache.items.length,
        refreshedAt: previous.cache.refreshedAt,
        sources: collection.sources,
      };
    }
    return {
      ok: false,
      status: previous.failed ? 'unavailable' : 'empty',
      stored: false,
      preserved: false,
      itemCount: 0,
      refreshedAt: null,
      sources: collection.sources,
    };
  }

  const items = mergeNewsItems(previous.cache?.items ?? [], collection.items);
  const allSourcesHealthy = collection.sources.every((source) => source.status === 'ok');
  const cacheRefreshedAt = allSourcesHealthy ? refreshedAt : previous.cache?.refreshedAt ?? refreshedAt;
  const cache = OfficialNewsCacheSchema.parse({ version: 1, refreshedAt: cacheRefreshedAt, items });
  try {
    await redis.set(NEWS_CACHE_KEY, cache, { px: NEWS_CACHE_TTL_MS });
  } catch {
    return {
      ok: false,
      status: 'unavailable',
      stored: false,
      preserved: false,
      itemCount: items.length,
      refreshedAt: null,
      sources: collection.sources,
    };
  }

  return {
    ok: true,
    status: 'refreshed',
    stored: true,
    preserved: false,
    itemCount: items.length,
    refreshedAt: cacheRefreshedAt,
    sources: collection.sources,
  };
}
