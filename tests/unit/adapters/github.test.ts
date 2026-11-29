import { describe, expect, it, vi } from 'vitest';
import {
  CitationProviderError,
  createGitHubCitationAdapter,
} from '../../../src/lib/adapters/github';

const sinceTime = new Date('2026-11-23T00:00:00.000Z');
const untilTime = new Date('2026-11-24T00:00:00.000Z');

function searchItem(overrides: Record<string, unknown> = {}) {
  return {
    name: 'README.md',
    path: 'README.md',
    sha: 'abc123',
    url: 'https://api.github.com/repos/octo/example/contents/README.md',
    git_url: 'https://api.github.com/repos/octo/example/git/blobs/abc123',
    html_url: 'https://github.com/octo/example/blob/main/README.md',
    repository: {
      id: 1,
      node_id: 'repo-1',
      name: 'example',
      full_name: 'octo/example',
      private: false,
      html_url: 'https://github.com/octo/example',
      owner: { login: 'octo', id: 2, node_id: 'user-2' },
      pushed_at: '2026-11-23T12:00:00.000Z',
    },
    last_modified_at: '2026-11-23T12:00:00.000Z',
    text_matches: [
      {
        object_url: 'https://api.github.com/repos/octo/example/contents/README.md',
        object_type: 'file',
        property: 'content',
        fragment: 'Try https://x.ai/bot/alpha?utm_source=test).',
        matches: [{ text: 'x.ai/bot/alpha', indices: [4, 18] }],
      },
    ],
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

describe('createGitHubCitationAdapter', () => {
  it('maps a code search hit into the shared citation contract', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({ total_count: 1, incomplete_results: false, items: [searchItem()] }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(
      adapter.fetch({ query: '"x.ai/bot/"', sinceTime, untilTime }),
    ).resolves.toEqual([
      {
        sourceType: 'github',
        sourceUrl: 'https://github.com/octo/example/blob/main/README.md#bot-0f5f5ac730fc',
        citerHandle: 'octo',
        citedAt: new Date('2026-11-23T12:00:00.000Z'),
        botUrl: 'https://x.ai/bot/alpha?utm_source=test',
        rawMeta: {
          repository: 'octo/example',
          path: 'README.md',
          sha: 'abc123',
        },
      },
    ]);
  });

  it('sends one authenticated text-match request with a bounded page size', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ items: [] }));
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await adapter.fetch({ query: '"x.ai/bot/" language:markdown', sinceTime, maxResults: 25 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [input, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const url = new URL(input);
    expect(url.origin).toBe('https://api.github.com');
    expect(url.pathname).toBe('/search/code');
    expect(url.searchParams.get('q')).toBe('"x.ai/bot/" language:markdown');
    expect(url.searchParams.get('per_page')).toBe('25');
    expect(url.searchParams.get('page')).toBe('1');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer github-token');
    expect(new Headers(init.headers).get('accept')).toBe('application/vnd.github.text-match+json');
    expect(new Headers(init.headers).get('x-github-api-version')).toBe('2022-11-28');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('extracts multiple bots from one file and deduplicates normalized URLs', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        items: [
          searchItem({
            text_matches: [
              {
                fragment:
                  'https://x.ai/bot/alpha?utm=1 https://x.ai/bot/beta http://x.ai/bot/alpha/',
              },
            ],
          }),
        ],
      }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime });

    expect(records.map((record) => record.botUrl)).toEqual([
      'https://x.ai/bot/alpha?utm=1',
      'https://x.ai/bot/beta',
    ]);
    expect(new Set(records.map((record) => record.sourceUrl)).size).toBe(2);
  });

  it('filters citations outside the requested time window', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        items: [
          searchItem({ last_modified_at: '2026-11-22T23:59:59.999Z' }),
          searchItem({ last_modified_at: '2026-11-23T00:00:00.000Z' }),
          searchItem({ last_modified_at: untilTime.toISOString() }),
          searchItem({ last_modified_at: 'invalid' }),
        ],
      }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime, untilTime });

    expect(records.map((record) => record.citedAt.toISOString())).toEqual([
      '2026-11-23T00:00:00.000Z',
      '2026-11-24T00:00:00.000Z',
    ]);
  });

  it('caps emitted records at maxResults', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        items: [
          searchItem({
            text_matches: [{ fragment: 'https://x.ai/bot/alpha https://x.ai/bot/beta' }],
          }),
        ],
      }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    const records = await adapter.fetch({ query: 'x.ai/bot', sinceTime, maxResults: 1 });

    expect(records).toHaveLength(1);
  });

  it('skips malformed hits and links outside x.ai/bot', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({
        items: [
          null,
          {},
          searchItem({ html_url: 'https://evil.example/file' }),
          searchItem({ repository: { owner: { login: '' } } }),
          searchItem({ text_matches: [{ fragment: 'https://x.ai/grok' }] }),
          searchItem({ text_matches: [{ fragment: 'https://evil.example/bot/alpha' }] }),
        ],
      }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).resolves.toEqual([]);
  });

  it.each([
    [{ query: '', sinceTime }, /query is required/],
    [{ query: 'x'.repeat(501), sinceTime }, /query is too long/],
    [{ query: 'x.ai/bot\ninvalid', sinceTime }, /control characters/],
    [{ query: 'x.ai/bot', sinceTime: new Date('invalid') }, /sinceTime is invalid/],
    [
      { query: 'x.ai/bot', sinceTime, untilTime: new Date('invalid') },
      /untilTime is invalid/,
    ],
    [
      { query: 'x.ai/bot', sinceTime, untilTime: new Date('2026-11-22T00:00:00.000Z') },
      /untilTime must not precede/,
    ],
    [{ query: 'x.ai/bot', sinceTime, maxResults: 0 }, /maxResults must be between/],
    [{ query: 'x.ai/bot', sinceTime, maxResults: 101 }, /maxResults must be between/],
    [{ query: 'x.ai/bot', sinceTime, maxResults: 1.5 }, /maxResults must be between/],
  ])('rejects an invalid request %#', async (request, message) => {
    const fetchImpl = vi.fn();
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch(request)).rejects.toThrow(message);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('turns a primary rate-limit response into a retryable provider error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(
        { message: 'rate limited' },
        {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'retry-after': '30' },
        },
      ),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: 30,
    });
  });

  it.each([
    ['secondary limit', 403, '5'],
    ['API limit', 429, '5'],
  ])('normalizes a %s response into a retryable provider error', async (_name, status, remaining) => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(
        { message: 'limited' },
        { status, headers: { 'x-ratelimit-remaining': remaining, 'retry-after': '45' } },
      ),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toMatchObject({
      name: 'CitationProviderError',
      status: 429,
      retryAfterSeconds: 45,
    });
  });

  it('rejects incomplete GitHub results instead of reporting a successful import', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response({ total_count: 1, incomplete_results: true, items: [] }),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(/incomplete/);
  });

  it('keeps an ordinary 403 non-retryable when no limit headers are present', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(
        { message: 'private' },
        { status: 403, headers: { 'x-ratelimit-remaining': '5' } },
      ),
    );
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toEqual(
      new CitationProviderError('GitHub citation request failed', 403),
    );
  });

  it('does not expose upstream response bodies for other failures', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(response({ message: 'private provider detail' }, { status: 503 }));
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toEqual(
      new CitationProviderError('GitHub citation request failed', 503),
    );
  });

  it('rejects invalid JSON and malformed top-level responses', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('{', { status: 200 }))
      .mockResolvedValueOnce(response({ total_count: 0 }));
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /invalid JSON/,
    );
    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toThrow(
      /malformed response/,
    );
  });

  it('propagates network failures without retrying automatically', async () => {
    const failure = new Error('network unavailable');
    const fetchImpl = vi.fn().mockRejectedValue(failure);
    const adapter = createGitHubCitationAdapter({ token: 'github-token', fetchImpl });

    await expect(adapter.fetch({ query: 'x.ai/bot', sinceTime })).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
