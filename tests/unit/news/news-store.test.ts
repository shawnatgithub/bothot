import { describe, expect, it, vi } from 'vitest';
import type { OfficialNewsCache } from '@/lib/news/contracts';
import {
  getOfficialNews,
  NEWS_CACHE_KEY,
  NEWS_CACHE_TTL_MS,
  NEWS_STALE_AFTER_MS,
  refreshOfficialNews,
  type NewsRedis,
} from '@/lib/news/store';
import { NEWS_NOW, newsItem, newsTestId, RSS_FEED } from '../../fixtures/news';

function cache(overrides: Partial<OfficialNewsCache> = {}): OfficialNewsCache {
  return {
    version: 1,
    refreshedAt: NEWS_NOW.toISOString(),
    items: [newsItem()],
    ...overrides,
  };
}

function redisWith(value: unknown) {
  const get = vi.fn(async () => value);
  const set = vi.fn(async () => 'OK');
  const redis: NewsRedis = { get, set };
  return { redis, get, set };
}

describe('official news cache reads', () => {
  it('returns an explicit unavailable state when Redis is missing or fails', async () => {
    await expect(getOfficialNews({ redis: null, now: () => NEWS_NOW })).resolves.toEqual({
      status: 'unavailable',
      items: [],
      refreshedAt: null,
      stale: false,
    });

    const { redis } = redisWith(cache());
    redis.get = vi.fn(async () => { throw new Error('private Redis credential'); });
    await expect(getOfficialNews({ redis, now: () => NEWS_NOW })).resolves.toMatchObject({
      status: 'unavailable',
      items: [],
      refreshedAt: null,
    });
  });

  it('distinguishes a missing cache from a genuine empty cache', async () => {
    const missing = redisWith(null);
    const empty = redisWith(cache({ items: [] }));

    await expect(getOfficialNews({ redis: missing.redis, now: () => NEWS_NOW }))
      .resolves.toEqual({ status: 'empty', items: [], refreshedAt: null, stale: false });
    await expect(getOfficialNews({ redis: empty.redis, now: () => NEWS_NOW }))
      .resolves.toEqual({ status: 'empty', items: [], refreshedAt: NEWS_NOW.toISOString(), stale: false });
  });

  it('validates cached DTOs, applies the requested limit, and computes stale state from the clock', async () => {
    const items = [newsItem(), newsItem({
      id: newsTestId('second'),
      canonicalUrl: 'https://openai.com/news/second-agent/',
      articleUrl: 'https://openai.com/news/second-agent/',
      publishedAt: '2026-11-22T10:00:00.000Z',
    })];
    const { redis, get } = redisWith(cache({ items }));

    await expect(getOfficialNews({ redis, now: () => NEWS_NOW, limit: 1 })).resolves.toEqual({
      status: 'ready',
      items: [items[0]],
      refreshedAt: NEWS_NOW.toISOString(),
      stale: false,
    });
    expect(get).toHaveBeenCalledWith(NEWS_CACHE_KEY);

    await expect(getOfficialNews({
      redis,
      now: () => new Date(NEWS_NOW.getTime() + NEWS_STALE_AFTER_MS + 1),
    })).resolves.toMatchObject({ status: 'ready', stale: true });
  });

  it('does not expose malformed cached data or raw Redis errors', async () => {
    const { redis } = redisWith({
      version: 1,
      refreshedAt: NEWS_NOW.toISOString(),
      items: [{ ...newsItem(), raw_storage_key: 'raw/private/feed.xml' }],
    });

    const result = await getOfficialNews({ redis, now: () => NEWS_NOW });

    expect(result.status).toBe('unavailable');
    expect(JSON.stringify(result)).not.toContain('raw/private');
  });
});

describe('official news cache refresh', () => {
  it('writes a versioned, expiring, normalized cache with the injected refresh time', async () => {
    const { redis, set } = redisWith(null);
    const fetchImpl = vi.fn<typeof fetch>(async (input) => new Response(
      input === 'https://openai.com/news/rss.xml' ? RSS_FEED : '<feed xmlns="http://www.w3.org/2005/Atom"></feed>',
      { status: 200, headers: { 'content-type': 'application/xml' } },
    ));

    const result = await refreshOfficialNews({ redis, fetchImpl, now: () => NEWS_NOW });

    expect(result).toMatchObject({
      ok: true,
      status: 'refreshed',
      stored: true,
      preserved: false,
      itemCount: 1,
      refreshedAt: NEWS_NOW.toISOString(),
    });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(NEWS_CACHE_KEY, expect.objectContaining({
      version: 1,
      refreshedAt: NEWS_NOW.toISOString(),
      items: [expect.objectContaining({ canonicalUrl: 'https://openai.com/news/agent-automation/' })],
    }), { px: NEWS_CACHE_TTL_MS });
    expect(NEWS_CACHE_TTL_MS).toBe(90 * 24 * 60 * 60 * 1000);
    expect(JSON.stringify(set.mock.calls)).not.toContain('raw_storage_key');
    expect(JSON.stringify(set.mock.calls)).not.toContain('<rss');
  });

  it('preserves the last good cache without rewriting it when every source fails', async () => {
    const previous = cache({ refreshedAt: '2026-11-23T12:00:00.000Z' });
    const { redis, set } = redisWith(previous);
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('private feed payload');
    });

    const result = await refreshOfficialNews({ redis, fetchImpl, now: () => NEWS_NOW });

    expect(result).toMatchObject({
      ok: false,
      status: 'preserved',
      stored: false,
      preserved: true,
      itemCount: 1,
      refreshedAt: '2026-11-23T12:00:00.000Z',
    });
    expect(result.sources.every((source) => source.status === 'error')).toBe(true);
    expect(set).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private feed payload');
  });

  it('keeps prior entries and adds healthy-source items during a partial refresh', async () => {
    const oldOpenAI = newsItem({
      id: newsTestId('old-openai'),
      canonicalUrl: 'https://openai.com/news/old-agent/',
      articleUrl: 'https://openai.com/news/old-agent/',
      publishedAt: '2026-11-20T10:00:00.000Z',
    });
    const oldGitHub = newsItem({
      id: newsTestId('old-github'),
      sourceName: 'GitHub Changelog',
      sourceUrl: 'https://github.blog/changelog/',
      canonicalUrl: 'https://github.blog/changelog/old-copilot-agent/',
      articleUrl: 'https://github.blog/changelog/old-copilot-agent/',
      publishedAt: '2026-11-21T10:00:00.000Z',
    });
    const previousRefreshedAt = '2026-11-23T12:00:00.000Z';
    const { redis, set } = redisWith(cache({
      refreshedAt: previousRefreshedAt,
      items: [oldGitHub, oldOpenAI],
    }));
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      if (input === 'https://openai.com/news/rss.xml') {
        return new Response(RSS_FEED, { headers: { 'content-type': 'application/rss+xml' } });
      }
      throw new Error('GitHub feed unavailable');
    });

    const result = await refreshOfficialNews({ redis, fetchImpl, now: () => NEWS_NOW });
    const stored = set.mock.calls[0]?.[1] as OfficialNewsCache;

    expect(result).toMatchObject({
      ok: true,
      status: 'refreshed',
      itemCount: 3,
      refreshedAt: previousRefreshedAt,
    });
    expect(result.sources[1]).toMatchObject({ sourceId: 'github', status: 'error' });
    expect(stored.refreshedAt).toBe(previousRefreshedAt);
    expect(stored.items.map((item) => item.canonicalUrl)).toEqual([
      'https://openai.com/news/agent-automation/',
      'https://github.blog/changelog/old-copilot-agent/',
      'https://openai.com/news/old-agent/',
    ]);
    const view = await getOfficialNews({
      redis: redisWith(stored).redis,
      now: () => NEWS_NOW,
    });
    expect(view).toMatchObject({ status: 'ready', refreshedAt: previousRefreshedAt, stale: true });
  });

  it('returns empty or unavailable instead of fabricating data when no cache can be used', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => { throw new Error('offline'); });
    const missing = redisWith(null);

    await expect(refreshOfficialNews({ redis: missing.redis, fetchImpl, now: () => NEWS_NOW }))
      .resolves.toMatchObject({ ok: false, status: 'empty', itemCount: 0, preserved: false });
    await expect(refreshOfficialNews({ redis: null, fetchImpl, now: () => NEWS_NOW }))
      .resolves.toMatchObject({ ok: false, status: 'unavailable', itemCount: 0, preserved: false });
  });

  it('does not overwrite an unknown prior cache when the Redis read fails', async () => {
    const { redis, set } = redisWith(null);
    redis.get = vi.fn(async () => { throw new Error('private Redis credential'); });
    const fetchImpl = vi.fn<typeof fetch>();

    const result = await refreshOfficialNews({ redis, fetchImpl, now: () => NEWS_NOW });

    expect(result).toMatchObject({ ok: false, status: 'unavailable', stored: false });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private Redis credential');
  });

  it('reports Redis write failure without leaking provider details', async () => {
    const { redis, set } = redisWith(null);
    set.mockRejectedValue(new Error('UPSTASH token and private payload'));
    const fetchImpl = vi.fn<typeof fetch>(async (input) => new Response(
      input === 'https://openai.com/news/rss.xml' ? RSS_FEED : '<feed xmlns="http://www.w3.org/2005/Atom"></feed>',
      { headers: { 'content-type': 'application/xml' } },
    ));

    const result = await refreshOfficialNews({ redis, fetchImpl, now: () => NEWS_NOW });

    expect(result).toMatchObject({ ok: false, status: 'unavailable', stored: false });
    expect(JSON.stringify(result)).not.toContain('UPSTASH');
    expect(JSON.stringify(result)).not.toContain('private payload');
  });
});
