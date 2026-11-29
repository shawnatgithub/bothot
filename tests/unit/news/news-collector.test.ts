import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFICIAL_FEEDS } from '@/lib/news/contracts';
import { collectOfficialNews, fetchOfficialFeed } from '@/lib/news/collector';
import { NewsCollectionError } from '@/lib/news/parser';
import { ATOM_FEED, NEWS_NOW, RSS_FEED } from '../../fixtures/news';

const openAI = OFFICIAL_FEEDS.find((source) => source.id === 'openai')!;

function xmlResponse(xml: string, contentType = 'application/rss+xml'): Response {
  return new Response(xml, { status: 200, headers: { 'content-type': contentType } });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('official feed collection', () => {
  it('fetches only exact allowlisted URLs with manual redirects and an injected clock', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => (
      input === openAI.feedUrl ? xmlResponse(RSS_FEED) : xmlResponse(ATOM_FEED, 'application/atom+xml')
    ));
    const now = vi.fn(() => NEWS_NOW);

    const result = await collectOfficialNews({ fetchImpl, now });

    expect(result.collectedAt).toBe('2026-11-24T12:00:00.000Z');
    expect(result.sources).toEqual([
      { sourceId: 'openai', status: 'ok', itemCount: 1 },
      { sourceId: 'github', status: 'ok', itemCount: 1 },
    ]);
    expect(result.items).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const source of OFFICIAL_FEEDS) {
      expect(fetchImpl).toHaveBeenCalledWith(
        source.feedUrl,
        expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) }),
      );
    }
    expect(now).toHaveBeenCalledTimes(1);
  });

  it('keeps healthy source items when another source fails', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      if (input === openAI.feedUrl) return xmlResponse(RSS_FEED);
      throw new Error('private upstream credentials and response body');
    });

    const result = await collectOfficialNews({ fetchImpl, now: () => NEWS_NOW });

    expect(result.items).toHaveLength(1);
    expect(result.sources).toEqual([
      { sourceId: 'openai', status: 'ok', itemCount: 1 },
      { sourceId: 'github', status: 'error', itemCount: 0, error: 'network_error' },
    ]);
    expect(JSON.stringify(result)).not.toContain('private upstream');
    expect(JSON.stringify(result)).not.toContain('credentials');
  });

  it('reports all-source failure without throwing or returning raw errors', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('private feed body and token');
    });

    const result = await collectOfficialNews({ fetchImpl, now: () => NEWS_NOW });

    expect(result.items).toEqual([]);
    expect(result.sources.every((source) => source.status === 'error')).toBe(true);
    expect(JSON.stringify(result)).not.toContain('private feed body');
    expect(JSON.stringify(result)).not.toContain('token');
  });
});

describe('official feed transport boundaries', () => {
  it('rejects an unsafe or non-allowlisted feed URL before fetch', async () => {
    const fetchImpl = vi.fn<typeof fetch>();

    await expect(fetchOfficialFeed(
      { ...openAI, feedUrl: 'http://openai.com/news/rss.xml' },
      fetchImpl,
    )).rejects.toMatchObject({ code: 'invalid_url' });
    await expect(fetchOfficialFeed(
      { ...openAI, feedUrl: 'https://example.com/private-feed.xml' },
      fetchImpl,
    )).rejects.toMatchObject({ code: 'invalid_url' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects redirects instead of following them', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://example.com/private' },
    }));

    await expect(fetchOfficialFeed(openAI, fetchImpl)).rejects.toMatchObject({ code: 'redirect_rejected' });
    expect(fetchImpl).toHaveBeenCalledWith(openAI.feedUrl, expect.objectContaining({ redirect: 'manual' }));
  });

  it('rejects non-2xx responses without exposing the response body', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('private upstream payload', {
      status: 503,
      headers: { 'content-type': 'application/xml' },
    }));

    const promise = fetchOfficialFeed(openAI, fetchImpl);
    const error: unknown = await promise.catch((failure: unknown) => failure);
    expect(error).toMatchObject({ code: 'http_error' });
    expect(error).toBeInstanceOf(NewsCollectionError);
    expect((error as Error).message).not.toContain('private upstream payload');
  });

  it('rejects a wrong content type', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => xmlResponse(RSS_FEED, 'text/html'));

    await expect(fetchOfficialFeed(openAI, fetchImpl)).rejects.toMatchObject({ code: 'invalid_content_type' });
  });

  it('rejects an oversized declared response before reading its body', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(RSS_FEED, {
      status: 200,
      headers: { 'content-type': 'application/rss+xml', 'content-length': '99999999' },
    }));

    await expect(fetchOfficialFeed(openAI, fetchImpl, { maxResponseBytes: 1024 }))
      .rejects.toMatchObject({ code: 'response_too_large' });
  });

  it('bounds streamed responses even when content-length is absent or false', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123'));
        controller.enqueue(new TextEncoder().encode('456'));
        controller.close();
      },
    });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(stream, {
      status: 200,
      headers: { 'content-type': 'application/rss+xml' },
    }));

    await expect(fetchOfficialFeed(openAI, fetchImpl, { maxResponseBytes: 5 }))
      .rejects.toMatchObject({ code: 'response_too_large' });
  });

  it('cancels an oversized stream instead of continuing upstream reads', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123456'));
      },
      cancel,
    });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(stream, {
      status: 200,
      headers: { 'content-type': 'application/rss+xml' },
    }));

    await expect(fetchOfficialFeed(openAI, fetchImpl, { maxResponseBytes: 5 }))
      .rejects.toMatchObject({ code: 'response_too_large' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('aborts a timed-out request and reports a fixed timeout code', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));

    const promise = collectOfficialNews({ fetchImpl, now: () => NEWS_NOW, timeoutMs: 25 });
    const resultPromise = promise.then((result) => result);
    await vi.advanceTimersByTimeAsync(26);
    const result = await resultPromise;

    expect(result.items).toEqual([]);
    expect(result.sources.every((source) => source.error === 'timeout')).toBe(true);
  });

  it('maps invalid XML and network failures to sanitized error codes', async () => {
    const invalidXml = vi.fn<typeof fetch>(async () => xmlResponse('<rss><channel></rss>'));
    const networkFailure = vi.fn<typeof fetch>(async () => {
      throw new Error('private network detail');
    });

    const networkError: unknown = await fetchOfficialFeed(openAI, networkFailure)
      .catch((failure: unknown) => failure);
    await expect(fetchOfficialFeed(openAI, invalidXml)).rejects.toMatchObject({ code: 'invalid_xml' });
    await expect(fetchOfficialFeed(openAI, networkFailure)).rejects.toMatchObject({ code: 'network_error' });
    expect(networkError).toMatchObject({ code: 'network_error' });
    expect((networkError as Error).message).not.toContain('private network detail');
    expect(new NewsCollectionError('invalid_xml').message).not.toContain('<rss>');
  });
});
