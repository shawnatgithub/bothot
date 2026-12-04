import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJsonApiSource } from '@/lib/news/api-source';
import { NEWS_NOW } from '../../fixtures/news';

const SOURCE = {
  id: 'hn-agents',
  name: 'Hacker News (agent search)',
  sourceUrl: 'https://news.ycombinator.com/',
  feedUrl: 'https://hn.algolia.com/api/v1/search_by_date?query=agent&tags=story',
  language: 'en',
};

const CONFIG = {
  listPath: 'hits',
  fields: { url: 'url', title: 'title', publishedAt: 'created_at', author: 'author' },
};

function jsonResponse(payload: unknown, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': contentType } });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchJsonApiSource', () => {
  it('maps configured fields, filters relevance, and canonicalizes urls', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({
      hits: [
        { title: 'Show HN: agent automation toolkit', url: 'https://example.com/toolkit/?utm_campaign=rss', created_at: '2026-11-23T09:30:00Z', author: 'alice' },
        { title: 'My cookie recipes', url: 'https://example.com/cookies', created_at: '2026-11-23T08:00:00Z' },
        { title: 'Missing url story', url: null, created_at: '2026-11-23T07:00:00Z' },
      ],
    }));

    const items = await fetchJsonApiSource(SOURCE, CONFIG, fetchImpl, { now: () => NEWS_NOW });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Show HN: agent automation toolkit',
      canonicalUrl: 'https://example.com/toolkit/',
      articleUrl: 'https://example.com/toolkit/',
      publishedAt: '2026-11-23T09:30:00.000Z',
      sourceName: SOURCE.name,
      language: 'en',
    });
    expect(items[0]?.id).toMatch(/^news_[A-Za-z0-9_-]{16,64}$/);
  });

  it('stamps fetch time when the mapped publishedAt is absent or unparseable', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({
      hits: [{ title: 'Agent automation release', url: 'https://example.com/release' }],
    }));

    const items = await fetchJsonApiSource(SOURCE, CONFIG, fetchImpl, { now: () => NEWS_NOW });
    expect(items[0]?.publishedAt).toBe(NEWS_NOW.toISOString());
  });

  it('supports a root-level array without listPath', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse([
      { title: 'AI agent framework', link: 'https://example.com/framework' },
    ]));
    const items = await fetchJsonApiSource(SOURCE, { fields: { url: 'link', title: 'title' } }, fetchImpl, { now: () => NEWS_NOW });
    expect(items).toHaveLength(1);
    expect(items[0]?.canonicalUrl).toBe('https://example.com/framework');
  });

  it('rejects non-JSON content types', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('<html></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }));
    await expect(fetchJsonApiSource(SOURCE, CONFIG, fetchImpl))
      .rejects.toMatchObject({ code: 'invalid_content_type' });
  });

  it('reports invalid_json for malformed bodies and missing list paths', async () => {
    const malformed = vi.fn<typeof fetch>(async () => new Response('{not json', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    await expect(fetchJsonApiSource(SOURCE, CONFIG, malformed))
      .rejects.toMatchObject({ code: 'invalid_json' });

    const missingList = vi.fn<typeof fetch>(async () => jsonResponse({ meta: {} }));
    await expect(fetchJsonApiSource(SOURCE, CONFIG, missingList))
      .rejects.toMatchObject({ code: 'invalid_json' });
  });

  it('rejects redirects and http errors like the rss transport', async () => {
    const redirect = vi.fn<typeof fetch>(async () => new Response(null, { status: 301, headers: { location: 'https://example.com/private' } }));
    await expect(fetchJsonApiSource(SOURCE, CONFIG, redirect)).rejects.toMatchObject({ code: 'redirect_rejected' });

    const failing = vi.fn<typeof fetch>(async () => new Response('denied', { status: 403, headers: { 'content-type': 'application/json' } }));
    await expect(fetchJsonApiSource(SOURCE, CONFIG, failing)).rejects.toMatchObject({ code: 'http_error' });
  });

  it('does not leak upstream error bodies into error messages', async () => {
    const failing = vi.fn<typeof fetch>(async () => {
      throw new Error('private upstream token detail');
    });
    const error: unknown = await fetchJsonApiSource(SOURCE, CONFIG, failing)
      .catch((failure: unknown) => failure);
    expect(error).toMatchObject({ code: 'network_error' });
    expect((error as Error).message).not.toContain('private upstream token detail');
  });
});
