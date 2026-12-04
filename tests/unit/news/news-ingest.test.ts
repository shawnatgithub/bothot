import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@/generated/prisma/client';
import type { NewsSource } from '@/generated/prisma/client';
import { NEWS_NOW, RSS_FEED } from '../../fixtures/news';
import { ingestNewsSource, runNewsRefresh, toSourceResult } from '@/lib/news/ingest';

const XML_HEADERS = { 'content-type': 'application/rss+xml' };
const JSON_HEADERS = { 'content-type': 'application/json' };

function fakeClient(overrides: {
  findMany?: ReturnType<typeof vi.fn>;
  createMany?: ReturnType<typeof vi.fn>;
} = {}) {
  const findMany = overrides.findMany ?? vi.fn(async () => [] as NewsSource[]);
  const createMany = overrides.createMany ?? vi.fn(async () => ({ count: 1 }));
  const fetchLogCreate = vi.fn(async () => ({}));
  const sourceUpdate = vi.fn(async () => ({}));
  const client = {
    newsSource: { findMany, update: sourceUpdate },
    newsArticle: { createMany },
    newsFetchLog: { create: fetchLogCreate },
  } as unknown as PrismaClient;
  return { client, findMany, createMany, fetchLogCreate, sourceUpdate };
}

function sourceRow(overrides: Partial<NewsSource> = {}): NewsSource {
  return {
    id: 'src-1',
    slug: 'openai',
    name: 'OpenAI',
    nameZh: null,
    kind: 'rss',
    feedUrl: 'https://openai.com/news/rss.xml',
    siteUrl: 'https://openai.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
    lastFetchedAt: null,
    lastStatus: null,
    lastError: null,
    createdAt: NEWS_NOW,
    updatedAt: NEWS_NOW,
    articles: [],
    fetchLogs: [],
    ...overrides,
  } as NewsSource;
}

describe('ingestNewsSource', () => {
  it('fetches, classifies, and inserts approved articles, then logs success', async () => {
    const { client, createMany, fetchLogCreate, sourceUpdate } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(RSS_FEED, { status: 200, headers: XML_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow(), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    expect(result).toMatchObject({ slug: 'openai', status: 'ok', fetched: 1, inserted: 1, skipped: 0 });
    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({
      externalId: expect.stringMatching(/^news_[A-Za-z0-9_-]+$/),
      canonicalKey: 'https://openai.com/news/agent-automation/',
      status: 'approved',
      language: 'en',
    });
    expect(rows[0]?.keywords).toContain('agent');
    expect(fetchLogCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ trigger: 'cron', status: 'success', fetched: 1, inserted: 1 }),
    }));
    expect(sourceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lastStatus: 'success', lastError: null }),
    }));
  });

  it('records skipped duplicates from the createMany count', async () => {
    const { client } = fakeClient({ createMany: vi.fn(async () => ({ count: 0 })) });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(RSS_FEED, { status: 200, headers: XML_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow(), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });
    expect(result).toMatchObject({ status: 'ok', fetched: 1, inserted: 0, skipped: 1 });
  });

  it('marks pending status when the source requires manual moderation', async () => {
    const { client, createMany } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(RSS_FEED, { status: 200, headers: XML_HEADERS }));

    await ingestNewsSource(client, sourceRow({ autoApprove: false }), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]?.status).toBe('pending');
  });

  it('caps fetched items to maxItemsPerFetch', async () => {
    const manyItems = Array.from({ length: 6 }, (_, index) => `
      <item>
        <title>Agent automation update ${index}</title>
        <link>https://openai.com/news/agent-${index}/</link>
        <description>Agent automation release ${index}.</description>
        <pubDate>Mon, 23 Nov 2026 10:0${index}:00 GMT</pubDate>
      </item>`).join('');
    const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${manyItems}</channel></rss>`;
    const { client, createMany } = fakeClient({ createMany: vi.fn(async () => ({ count: 4 })) });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(feed, { status: 200, headers: XML_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow({ maxItemsPerFetch: 4 }), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    expect(result).toMatchObject({ status: 'ok', fetched: 4, inserted: 4, skipped: 0 });
    expect((createMany.mock.calls[0]?.[0]?.data as unknown[]).length).toBe(4);
  });

  it('falls back to the topic focus when classification yields general', async () => {
    const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
      <item>
        <title>Model Context Protocol ships new tool bindings</title>
        <link>https://openai.com/news/mcp-tools/</link>
        <description>Model context protocol tool bindings.</description>
        <pubDate>Mon, 23 Nov 2026 11:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
    const { client, createMany } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(feed, { status: 200, headers: XML_HEADERS }));

    await ingestNewsSource(client, sourceRow({ topicFocus: 'agent' }), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]?.topic).toBe('agent');
  });

  it('writes a failed fetch log and source error without throwing', async () => {
    const { client, fetchLogCreate, sourceUpdate } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('down', { status: 503, headers: XML_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow(), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    expect(result).toMatchObject({ status: 'error', error: 'http_error' });
    expect(fetchLogCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'failed', error: 'http_error' }),
    }));
    expect(sourceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lastStatus: 'failed', lastError: 'http_error' }),
    }));
  });
});

describe('api source kind (JSON search endpoints)', () => {
describe('noise and duplicate-summary filtering (audit P1)', () => {
  it('drops quiz and sponsored entries before capping', async () => {
    const items = [
      {
        title: 'YourStory weekly quiz on AI',
        link: 'https://openai.com/news/quiz/',
        description: 'A quiz.',
        pubDate: 'Mon, 23 Nov 2026 10:00:00 GMT',
      },
      {
        title: 'Agent automation release 2',
        link: 'https://openai.com/news/release-2/',
        description: 'Agent automation description 2.',
        pubDate: 'Mon, 23 Nov 2026 11:00:00 GMT',
      },
    ];
    const feedItems = items.map((item) =>
      `<item><title>${item.title}</title><link>${item.link}</link><description>${item.description}</description><pubDate>${item.pubDate}</pubDate></item>`,
    ).join('');
    const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${feedItems}</channel></rss>`;
    const { client, createMany } = fakeClient({ createMany: vi.fn(async () => ({ count: 1 })) });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(feed, { status: 200, headers: XML_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow(), { fetchImpl, now: () => NEWS_NOW, trigger: 'cron' });

    expect(result).toMatchObject({ status: 'ok', fetched: 1, inserted: 1 });
    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]?.title).toContain('Agent automation release');
  });

  it('nulls summaries that merely repeat the title', async () => {
    const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
      <item>
        <title>Cyber Monday AI agent deals</title>
        <link>https://openai.com/news/cyber-monday/</link>
        <description><![CDATA[<p>Cyber Monday AI agent deals</p>]]></description>
        <pubDate>Mon, 23 Nov 2026 12:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
    const { client, createMany } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(feed, { status: 200, headers: XML_HEADERS }));

    await ingestNewsSource(client, sourceRow(), { fetchImpl, now: () => NEWS_NOW, trigger: 'cron' });

    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]?.summary).toBeNull();
  });
});

  it('maps configured JSON fields into candidates', async () => {
    const { client, createMany } = fakeClient();
    const payload = {
      hits: [
        { title: 'Show HN: agent automation toolkit', url: 'https://example.com/agent-toolkit/?utm_source=x', created_at: '2026-11-23T09:30:00Z', author: 'alice', story_text: 'A toolkit for agent automation.' },
        { title: 'Unrelated cookie recipes', url: 'https://example.com/cookies', created_at: '2026-11-23T09:00:00Z' },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(payload), { status: 200, headers: JSON_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow({
      kind: 'api',
      slug: 'hn-agents',
      config: { listPath: 'hits', fields: { url: 'url', title: 'title', publishedAt: 'created_at', summary: 'story_text', author: 'author' } },
    }), { fetchImpl, now: () => NEWS_NOW, trigger: 'cron' });

    expect(result).toMatchObject({ status: 'ok', fetched: 1, inserted: 1 });
    const rows = createMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({
      canonicalKey: 'https://example.com/agent-toolkit/',
      publishedAt: new Date('2026-11-23T09:30:00.000Z'),
      topic: 'agent',
    });
  });

  it('reports invalid_json when the mapped list path is missing', async () => {
    const { client } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ hits: null }), { status: 200, headers: JSON_HEADERS }));

    const result = await ingestNewsSource(client, sourceRow({
      kind: 'api',
      config: { listPath: 'hits', fields: { url: 'url', title: 'title' } },
    }), { fetchImpl, now: () => NEWS_NOW, trigger: 'cron' });

    expect(result).toMatchObject({ status: 'error', error: 'invalid_json' });
  });

  it('rejects an api source without a valid mapping config', async () => {
    const { client } = fakeClient();
    const fetchImpl = vi.fn<typeof fetch>();

    const result = await ingestNewsSource(client, sourceRow({ kind: 'api', config: { foo: 1 } }), {
      fetchImpl,
      now: () => NEWS_NOW,
      trigger: 'cron',
    });

    expect(result).toMatchObject({ status: 'error', error: 'invalid_url' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('runNewsRefresh', () => {
  it('skips sources that are not yet due and reports an empty run', async () => {
    const { client, findMany } = fakeClient();
    findMany.mockResolvedValueOnce([
      sourceRow({ lastFetchedAt: new Date(NEWS_NOW.getTime() - 10 * 60 * 1000), fetchIntervalMin: 60 }),
    ]);

    const result = await runNewsRefresh(client, { now: () => NEWS_NOW });

    expect(result).toMatchObject({ ok: true, status: 'empty', itemCount: 0, sources: [] });
  });

  it('refreshes due sources in parallel and aggregates inserted counts', async () => {
    const { client, findMany, createMany } = fakeClient();
    findMany.mockResolvedValueOnce([
      sourceRow(),
      sourceRow({ id: 'src-2', slug: 'techcrunch-ai', name: 'TechCrunch AI', feedUrl: 'https://techcrunch.com/feed/' }),
    ]);
    createMany.mockImplementation(async () => ({ count: 2 }));
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(RSS_FEED, { status: 200, headers: XML_HEADERS }));

    const result = await runNewsRefresh(client, { fetchImpl, now: () => NEWS_NOW });

    expect(result.ok).toBe(true);
    expect(result.status).toBe('refreshed');
    expect(result.itemCount).toBe(4);
    expect(result.sources).toEqual([
      { sourceId: 'openai', status: 'ok', itemCount: 2 },
      { sourceId: 'techcrunch-ai', status: 'ok', itemCount: 2 },
    ]);
  });

  it('keeps healthy sources when one fails and reports ok', async () => {
    const { client, findMany, createMany } = fakeClient();
    findMany.mockResolvedValueOnce([
      sourceRow(),
      sourceRow({ id: 'src-2', slug: 'broken', name: 'Broken', feedUrl: 'https://broken.example/feed/' }),
    ]);
    createMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const fetchImpl = vi.fn<typeof fetch>(async (input) => (
      String(input).includes('broken')
        ? new Response('down', { status: 500, headers: XML_HEADERS })
        : new Response(RSS_FEED, { status: 200, headers: XML_HEADERS })
    ));

    const result = await runNewsRefresh(client, { fetchImpl, now: () => NEWS_NOW });

    expect(result.ok).toBe(true);
    expect(result.sources).toContainEqual({ sourceId: 'broken', status: 'error', itemCount: 0, error: 'http_error' });
    expect(result.sources).toContainEqual({ sourceId: 'openai', status: 'ok', itemCount: 1 });
  });

  it('returns unavailable when the database cannot list sources', async () => {
    const { client, findMany } = fakeClient();
    findMany.mockRejectedValueOnce(new Error('db down'));

    const result = await runNewsRefresh(client, {});

    expect(result).toMatchObject({ ok: false, status: 'unavailable', refreshedAt: null });
  });

  it('honors force and sourceSlug options', async () => {
    const { client, findMany } = fakeClient();
    findMany.mockResolvedValueOnce([sourceRow({ lastFetchedAt: NEWS_NOW })]);

    const result = await runNewsRefresh(client, { now: () => NEWS_NOW, force: true, sourceSlug: 'openai' });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { enabled: true, slug: 'openai' },
    }));
    expect(result.status).toBe('refreshed');
  });
});

describe('toSourceResult', () => {
  it('clamps inserted counts to the cron contract maximum', () => {
    expect(toSourceResult({ slug: 'openai', status: 'ok', fetched: 500, inserted: 500, skipped: 0 }))
      .toEqual({ sourceId: 'openai', status: 'ok', itemCount: 100 });
    expect(toSourceResult({ slug: 'x', status: 'error', fetched: 0, inserted: 0, skipped: 0, error: 'timeout' }))
      .toEqual({ sourceId: 'x', status: 'error', itemCount: 0, error: 'timeout' });
  });
});
