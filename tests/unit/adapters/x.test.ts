import { describe, expect, it, vi } from 'vitest';
import {
  CitationConfigurationError,
  CitationProviderError,
  createXCitationAdapter,
} from '../../../src/lib/adapters/x';

const sinceTime = new Date('2026-11-23T00:00:00.000Z');
const untilTime = new Date('2026-11-24T00:00:00.000Z');

function tweet(overrides: Record<string, unknown> = {}) {
  return {
    id: '1234567890',
    text: 'Try https://x.ai/bot/alpha?utm_source=x',
    created_at: '2026-11-23T12:00:00.000Z',
    author_id: 'user-1',
    entities: { urls: [] },
    ...overrides,
  };
}

function response(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

describe('createXCitationAdapter', () => {
  it('maps tweets and expanded authors into the shared citation contract', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        data: [tweet()],
        includes: { users: [{ id: 'user-1', username: 'alice' }] },
      }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(
      adapter.fetch({ query: 'x.ai/bot', sinceTime, untilTime }),
    ).resolves.toEqual([
      {
        sourceType: 'x',
        sourceUrl: 'https://x.com/alice/status/1234567890',
        citerHandle: 'alice',
        citedAt: new Date('2026-11-23T12:00:00.000Z'),
        botUrl: 'https://x.ai/bot/alpha?utm_source=x',
        rawMeta: { tweetId: '1234567890', authorId: 'user-1' },
      },
    ]);
  });

  it('sends a bounded recent-search request with separate data credentials', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ meta: { result_count: 0 } }));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await adapter.fetch({ query: 'x.ai/bot', sinceTime, untilTime, maxResults: 25 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [input, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    const url = input;
    expect(url.origin).toBe('https://api.x.com');
    expect(url.pathname).toBe('/2/tweets/search/recent');
    expect(url.searchParams.get('query')).toBe('x.ai/bot');
    expect(url.searchParams.get('start_time')).toBe(sinceTime.toISOString());
    expect(url.searchParams.get('end_time')).toBe(untilTime.toISOString());
    expect(url.searchParams.get('max_results')).toBe('25');
    expect(url.searchParams.get('expansions')).toBe('author_id');
    expect(url.searchParams.get('tweet.fields')).toBe('created_at,text,entities');
    expect(url.searchParams.get('user.fields')).toBe('username');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer x-data-token');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('uses the API minimum page size while capping emitted records', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        data: [
          tweet({
            text: 'https://x.ai/bot/alpha https://x.ai/bot/beta',
          }),
        ],
        includes: { users: [{ id: 'user-1', username: 'alice' }] },
      }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime, maxResults: 1 });

    const url = fetchImpl.mock.calls[0][0] as URL;
    expect(url.searchParams.get('max_results')).toBe('10');
    expect(records).toHaveLength(1);
  });

  it('follows X pagination until the requested window is exhausted', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          data: [tweet({ id: '1' })],
          includes: { users: [{ id: 'user-1', username: 'alice' }] },
          meta: { next_token: 'next-page' },
        }),
      )
      .mockResolvedValueOnce(
        response({
          data: [tweet({ id: '2' })],
          includes: { users: [{ id: 'user-1', username: 'alice' }] },
          meta: { result_count: 1 },
        }),
      );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime, untilTime });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect((fetchImpl.mock.calls[0][0] as URL).searchParams.has('pagination_token')).toBe(false);
    expect((fetchImpl.mock.calls[1][0] as URL).searchParams.get('pagination_token')).toBe(
      'next-page',
    );
    expect(records.map((record) => record.sourceUrl)).toEqual([
      'https://x.com/alice/status/1',
      'https://x.com/alice/status/2',
    ]);
  });

  it('rejects a capped result when X still has another page', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        data: [tweet({ id: '1' }), tweet({ id: '2' })],
        includes: { users: [{ id: 'user-1', username: 'alice' }] },
        meta: { next_token: 'more-results' },
      }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(
      adapter.fetch({ query: 'x.ai/bot', sinceTime, maxResults: 1 }),
    ).rejects.toThrow(/result limit/);
  });

  it('rejects repeated pagination tokens instead of reporting a partial import', async () => {
    const body = {
      data: [tweet({ id: '1' })],
      includes: { users: [{ id: 'user-1', username: 'alice' }] },
      meta: { next_token: 'repeated-page' },
    };
    const fetchImpl = vi.fn().mockImplementation(async () => response(body));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(/pagination/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('combines text and entity URLs and deduplicates normalized bot links', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        data: [
          tweet({
            text: 'https://x.ai/bot/alpha?utm=1',
            entities: {
              urls: [
                { expanded_url: 'http://x.ai/bot/alpha/' },
                { expanded_url: 'https://x.ai/bot/beta' },
              ],
            },
          }),
        ],
        includes: { users: [{ id: 'user-1', username: 'alice' }] },
      }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime });

    expect(records.map((record) => record.botUrl)).toEqual([
      'https://x.ai/bot/alpha?utm=1',
      'https://x.ai/bot/beta',
    ]);
  });

  it('filters tweets outside the time window and skips malformed records', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        data: [
          null,
          tweet({ id: 'not-numeric' }),
          tweet({ author_id: 'missing-user' }),
          tweet({ created_at: 'invalid' }),
          tweet({ created_at: '2026-11-22T23:59:59.999Z' }),
          tweet({ created_at: sinceTime.toISOString(), id: '1' }),
          tweet({ created_at: untilTime.toISOString(), id: '2' }),
          tweet({ created_at: '2026-11-24T00:00:00.001Z', id: '3' }),
          tweet({ text: 'https://x.ai/grok', id: '4' }),
        ],
        includes: { users: [{ id: 'user-1', username: 'alice' }] },
      }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime, untilTime });

    expect(records.map((record) => record.sourceUrl)).toEqual([
      'https://x.com/alice/status/1',
      'https://x.com/alice/status/2',
    ]);
  });

  it('returns no records when X reports an empty result set', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ meta: { result_count: 0 } }));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).resolves.toEqual([]);
  });

  it('rejects invalid JSON and malformed top-level responses', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('{', { status: 200 }))
      .mockResolvedValueOnce(response([]));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /invalid JSON/,
    );
    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /malformed response/,
    );
  });

  it('reports X rate limits as retryable provider errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({ title: 'Too Many Requests' }, { status: 429, headers: { 'retry-after': '60' } }),
    );
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: 60,
    });
  });

  it('does not invent a zero retry delay when the rate-limit header is missing', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ detail: 'private' }, { status: 429 }));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: undefined,
    });
  });

  it('does not expose upstream error bodies', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(response({ detail: 'private provider detail' }, { status: 403 }));
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toEqual(
      new CitationProviderError('X citation request failed', 403),
    );
  });

  it('rejects an empty data token before making a request', () => {
    expect(() => createXCitationAdapter({ token: ' ' })).toThrow(CitationConfigurationError);
  });

  it('propagates network failures without retrying automatically', async () => {
    const failure = new Error('network unavailable');
    const fetchImpl = vi.fn().mockRejectedValue(failure);
    const adapter = createXCitationAdapter({ token: 'x-data-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
