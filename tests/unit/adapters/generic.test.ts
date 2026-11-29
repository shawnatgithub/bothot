import { describe, expect, it, vi } from 'vitest';
import {
  CitationConfigurationError,
  CitationProviderError,
  createGenericCitationAdapter,
} from '../../../src/lib/adapters/generic';

const sinceTime = new Date('2026-11-23T00:00:00.000Z');
const untilTime = new Date('2026-11-24T00:00:00.000Z');

function citation(overrides: Record<string, unknown> = {}) {
  return {
    source_type: 'x',
    source_url: 'https://x.com/alice/status/123',
    citer_handle: 'alice',
    cited_at: '2026-11-23T12:00:00.000Z',
    bot_url: 'https://x.ai/bot/alpha',
    raw_meta: { vendor: 'fixture' },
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

function adapter(fetchImpl: ReturnType<typeof vi.fn>, source: 'github' | 'x' = 'x') {
  return createGenericCitationAdapter({
    id: 'backup-a',
    source,
    endpoint: 'https://provider.example/citations',
    token: 'provider-token',
    fetchImpl,
  });
}

describe('createGenericCitationAdapter', () => {
  it('posts the normalized request and maps a backup provider response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ items: [citation()] }));

    await expect(
      adapter(fetchImpl).fetch({ query: 'x.ai/bot', sinceTime, untilTime, maxResults: 20 }),
    ).resolves.toEqual([
      {
        sourceType: 'x',
        sourceUrl: 'https://x.com/alice/status/123',
        citerHandle: 'alice',
        citedAt: new Date('2026-11-23T12:00:00.000Z'),
        botUrl: 'https://x.ai/bot/alpha',
        rawMeta: { vendor: 'fixture' },
      },
    ]);

    const [input, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(input).toBe('https://provider.example/citations');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer provider-token');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      source_type: 'x',
      query: 'x.ai/bot',
      since_time: sinceTime.toISOString(),
      until_time: untilTime.toISOString(),
      max_results: 20,
    });
  });

  it('accepts a top-level array and defaults missing raw metadata', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response([citation({ raw_meta: undefined })]));

    const records = await adapter(fetchImpl).fetch({ query: 'x.ai/bot', sinceTime });

    expect(records[0]?.rawMeta).toEqual({});
  });

  it('accepts GitHub provenance from a configurable backup provider', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response([
        citation({
          source_type: 'github',
          source_url: 'https://github.com/octo/example/blob/main/README.md',
          citer_handle: 'octo',
        }),
      ]),
    );

    const records = await adapter(fetchImpl, 'github').fetch({ query: 'x.ai/bot', sinceTime });

    expect(records[0]?.sourceType).toBe('github');
  });

  it('skips malformed or mismatched records', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response([
        null,
        citation({ source_type: 'github' }),
        citation({ source_url: 'http://x.com/alice/status/123' }),
        citation({ source_url: 'https://user:password@x.com/alice/status/123' }),
        citation({ source_url: 'https://evil.example/status/123' }),
        citation({ citer_handle: 'bad handle' }),
        citation({ cited_at: 'invalid' }),
        citation({ bot_url: 'https://x.ai/grok' }),
        citation({ raw_meta: [] }),
      ]),
    );

    await expect(adapter(fetchImpl).fetch({ query: 'x.ai/bot', sinceTime })).resolves.toEqual([]);
  });

  it('keeps distinct bots from one source while deduplicating normalized repeats', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response([
        citation(),
        citation({ bot_url: 'http://x.ai/bot/alpha/?utm_source=backup' }),
        citation({ bot_url: 'https://x.ai/bot/beta' }),
      ]),
    );

    const records = await adapter(fetchImpl).fetch({ query: 'x.ai/bot', sinceTime });

    expect(records.map((record) => record.botUrl)).toEqual([
      'https://x.ai/bot/alpha',
      'https://x.ai/bot/beta',
    ]);
  });

  it('filters by time, deduplicates source and bot pairs, and caps results', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response([
        citation({ cited_at: '2026-11-22T23:59:59.999Z' }),
        citation({ cited_at: sinceTime.toISOString() }),
        citation({ cited_at: untilTime.toISOString() }),
        citation({ cited_at: '2026-11-24T00:00:00.001Z' }),
        citation({ cited_at: sinceTime.toISOString() }),
      ]),
    );

    const records = await adapter(fetchImpl).fetch({
      query: 'x.ai/bot',
      sinceTime,
      untilTime,
      maxResults: 1,
    });

    expect(records).toHaveLength(1);
    expect(records[0]?.citedAt).toEqual(sinceTime);
  });

  it('rejects invalid JSON and malformed item collections', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('{', { status: 200 }))
      .mockResolvedValueOnce(response({ items: {} }));
    const provider = adapter(fetchImpl);

    await expect(provider.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(/invalid JSON/);
    await expect(provider.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /malformed response/,
    );
  });

  it('reports rate limits and other failures without exposing response bodies', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        response({ detail: 'private' }, { status: 429, headers: { 'retry-after': '15' } }),
      )
      .mockResolvedValueOnce(response({ detail: 'private' }, { status: 502 }));
    const provider = adapter(fetchImpl);

    await expect(provider.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: 15,
    });
    await expect(provider.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toEqual(
      new CitationProviderError('Backup citation request failed', 502),
    );
  });

  it('keeps an ordinary GitHub 403 non-retryable when no limit headers are present', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({ detail: 'private' }, { status: 403, headers: { 'x-ratelimit-remaining': '5' } }),
    );

    await expect(adapter(fetchImpl, 'github').fetch({ query: 'x.ai/bot', sinceTime })).rejects.toEqual(
      new CitationProviderError('Backup citation request failed', 403),
    );
  });

  it('normalizes GitHub-style secondary limits from a backup provider', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(
        { detail: 'private' },
        { status: 403, headers: { 'x-ratelimit-remaining': '5', 'retry-after': '30' } },
      ),
    );

    await expect(adapter(fetchImpl, 'github').fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: 30,
    });
  });

  it('rejects incomplete backup results instead of returning a partial import', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        incomplete_results: true,
        items: [
          citation({
            source_type: 'github',
            source_url: 'https://github.com/octo/example/blob/main/README.md',
            citer_handle: 'octo',
          }),
        ],
      }),
    );

    await expect(adapter(fetchImpl, 'github').fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /incomplete/,
    );
  });

  it('rejects empty credentials before making a request', () => {
    expect(() =>
      createGenericCitationAdapter({
        id: 'backup-a',
        source: 'x',
        endpoint: 'https://provider.example/citations',
        token: ' ',
      }),
    ).toThrow(CitationConfigurationError);
  });

  it('propagates network failures without retrying automatically', async () => {
    const failure = new Error('network unavailable');
    const fetchImpl = vi.fn().mockRejectedValue(failure);

    await expect(adapter(fetchImpl).fetch({ query: 'x.ai/bot', sinceTime })).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
