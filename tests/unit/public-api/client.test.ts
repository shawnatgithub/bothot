import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PublicApiClientError,
  apiRequest,
  bookmarkBot,
  fetchLeaderboard,
  fetchMyBots,
  fetchPublicFilters,
  getBotDetailClient,
  isAbortError,
  setBotBookmarkClient,
  setBotInstallation,
  setBotVoteClient,
  setDeveloperFollow,
  voteForBot,
} from '@/lib/public-api/client';
import { LeaderboardQuerySchema, MyBotsQuerySchema } from '@/types/api-contract';
import { botDetailFixture } from '../../fixtures/bot-detail';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public API client', () => {
  it('fetches same-origin leaderboard data with no-store and all validated filters', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ items: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchMock);

    await fetchLeaderboard(LeaderboardQuerySchema.parse({
      board: 'new',
      locale: 'zh',
      connectors: ['slack', 'gmail', 'gmail'],
      onlyLowRisk: false,
      hasRoutine: false,
      category: 'dev',
      q: 'Mail',
      page: 2,
      redPage: 3,
      pageSize: 20,
    }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      '/api/v1/leaderboard?board=new&locale=zh&connectors=gmail&connectors=slack'
      + '&category=dev&onlyLowRisk=false&hasRoutine=false&q=Mail&page=2&redPage=3&pageSize=20',
    );
    expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
  });

  it('omits default pagination and absent filters from leaderboard requests', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ items: [] }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);

    await fetchLeaderboard(LeaderboardQuerySchema.parse({}));

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/leaderboard?board=all_time&locale=en');
  });

  it('returns filter data and forwards an abort signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ connectors: [], categories: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(fetchPublicFilters('zh', controller.signal)).resolves.toEqual({
      connectors: [],
      categories: [],
    });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/filters?locale=zh');
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('parses the public error code without exposing the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ error: { code: 'rate_limited', message: 'private detail' } }),
      { status: 429 },
    ))));

    await expect(fetchPublicFilters('en')).rejects.toMatchObject({
      name: 'PublicApiClientError',
      code: 'rate_limited',
      status: 429,
      message: 'rate_limited',
    });
  });

  it('maps unknown codes and malformed error JSON to internal_error', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockImplementationOnce(() => Promise.resolve(new Response(
        JSON.stringify({ error: { code: 'database_error', message: 'private detail' } }),
        { status: 500 },
      )))
      .mockImplementationOnce(() => Promise.resolve(new Response('not-json', { status: 500 })))
      .mockImplementationOnce(() => Promise.resolve(new Response(
        JSON.stringify({ error: null }),
        { status: 500 },
      )))
      .mockImplementationOnce(() => Promise.resolve(new Response(JSON.stringify({}), { status: 500 }))));

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(fetchPublicFilters('en')).rejects.toMatchObject({ code: 'internal_error', status: 500 });
    }
  });

  it('maps network failures to a local network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    const error = await fetchPublicFilters('en').catch((caught: unknown) => caught);
    expect(error).toEqual(expect.objectContaining({ code: 'network', status: 0 }));
    expect(error).toBeInstanceOf(PublicApiClientError);
  });

  it('posts a target vote state and returns the authoritative raw count', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ botId: 'bot-1', active: true, rawUpvotes: 8 }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);
    await expect(voteForBot('bot-1', { active: true, navSource: 'search' })).resolves.toEqual({
      botId: 'bot-1',
      active: true,
      rawUpvotes: 8,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/bot-1/vote');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ active: true, navSource: 'search' }),
    });
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('posts a target bookmark state without sending vote-only fields', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ botId: 'bot-1', active: false }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);
    await expect(bookmarkBot('bot-1', { active: false })).resolves.toEqual({
      botId: 'bot-1',
      active: false,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/bot-1/bookmark');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ active: false }),
    });
  });

  it('uses the shared public error handling for failed writes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ error: { code: 'unauthenticated', message: 'private detail' } }),
      { status: 401 },
    ))));
    await expect(bookmarkBot('bot-1', { active: true })).rejects.toMatchObject({
      name: 'PublicApiClientError',
      code: 'unauthenticated',
      status: 401,
      message: 'unauthenticated',
    });
  });

  it('posts installation state through the normalized Bot suffix and forwards a signal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ botId: 'bot-1', active: true }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(setBotInstallation('example bot/one', { active: true }, controller.signal))
      .resolves.toEqual({ botId: 'bot-1', active: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/example%20bot%2Fone/installation');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ active: true }),
      signal: controller.signal,
    });
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('posts a normalized-shaped developer preference without identity overrides', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      provider: 'github', handle: 'octocat', active: false,
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(setDeveloperFollow({ provider: 'github', handle: 'octocat', active: false }))
      .resolves.toEqual({ provider: 'github', handle: 'octocat', active: false });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/developer-follows');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ provider: 'github', handle: 'octocat', active: false }),
    });
  });

  it('fetches validated MyBots views with defaults and forwards a signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json({
      items: [], total: 0, hasMore: false,
    })));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(fetchMyBots(MyBotsQuerySchema.parse({
      view: 'developers', locale: 'zh', page: 2, pageSize: 5,
    }), controller.signal)).resolves.toEqual({ items: [], total: 0, hasMore: false });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/my-bots?view=developers&locale=zh&page=2&pageSize=5');
    expect(init).toMatchObject({ method: 'GET', signal: controller.signal, cache: 'no-store' });

    await fetchMyBots(MyBotsQuerySchema.parse({}));
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/my-bots?view=installed&locale=en');
  });
});

describe('T-10 browser API client', () => {
  it('gets encoded localized detail with same-origin no-store semantics and a signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify(botDetailFixture()),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(getBotDetailClient('example bot/one', 'zh', controller.signal))
      .resolves.toMatchObject({ slug: 'example-bot' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/example%20bot%2Fone?locale=zh');
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
  });

  it('posts the target vote state with the detail navigation source and signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ botId: 'bot-1', active: false, rawUpvotes: 6 }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(setBotVoteClient('example-bot', false, controller.signal)).resolves.toEqual({
      botId: 'bot-1',
      active: false,
      rawUpvotes: 6,
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/example-bot/vote');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify({ active: false, navSource: 'detail' }),
    });
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('posts only the target bookmark state and forwards a signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ botId: 'bot-1', active: true }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(setBotBookmarkClient('example-bot', true, controller.signal)).resolves.toEqual({
      botId: 'bot-1',
      active: true,
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/bots/example-bot/bookmark');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify({ active: true }),
    });
  });

  it('retains validated public error details without exposing the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({
        error: {
          code: 'not_appealable',
          message: 'private detail',
          details: { cooldownUntil: '2026-12-01T00:00:00.000Z', secret: 'do not expose' },
        },
      }),
      { status: 409 },
    ))));

    const error = await setBotVoteClient('example-bot', true).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PublicApiClientError);
    expect(error).toMatchObject({
      code: 'not_appealable',
      status: 409,
      message: 'not_appealable',
      details: { cooldownUntil: '2026-12-01T00:00:00.000Z' },
    });
    expect((error as Error).message).not.toContain('private detail');
    expect((error as PublicApiClientError).details).not.toHaveProperty('secret');
  });

  it('keeps non-abort network failures mapped to network with status zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private network detail')));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toMatchObject({
      code: 'network',
      status: 0,
      message: 'network',
    });
  });

  it('rethrows the original AbortError so stale requests can be ignored', async () => {
    const abortError = Object.assign(new Error('aborted'), { name: 'AbortError' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toBe(abortError);
  });

  it('rejects malformed successful JSON instead of resolving a null detail', async () => {
    const response = new Response('not-json', { status: 200 });
    vi.spyOn(response, 'json').mockRejectedValue(new SyntaxError('invalid JSON'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toMatchObject({
      code: 'internal_error',
      status: 200,
      message: 'internal_error',
    });
  });

  it.each([200, 500])('rethrows an AbortError raised while reading a %s response body', async (status) => {
    const abortError = Object.assign(new Error('body aborted'), { name: 'AbortError' });
    const response = new Response(null, { status });
    vi.spyOn(response, 'json').mockRejectedValue(abortError);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toBe(abortError);
  });

  it.each([200, 500])('maps a %s response-body stream failure to a local network error', async (status) => {
    const response = new Response(null, { status });
    vi.spyOn(response, 'json').mockRejectedValue(new TypeError('body stream failed'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toMatchObject({
      code: 'network',
      status: 0,
      message: 'network',
    });
  });

  it('preserves a known 401 when the response body stream fails', async () => {
    const response = new Response(null, { status: 401 });
    vi.spyOn(response, 'json').mockRejectedValue(new TypeError('body stream failed'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    await expect(getBotDetailClient('example-bot', 'en')).rejects.toMatchObject({
      name: 'PublicApiClientError',
      code: 'unauthenticated',
      status: 401,
      message: 'unauthenticated',
    });
  });
});

describe('T-11 shared apiRequest', () => {
  it('uses a validated relative same-origin no-store JSON request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ total: 0 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest<{ total: number }>('/api/v1/me', {
      method: 'DELETE',
      body: JSON.stringify({ confirmation: 'DELETE' }),
    })).resolves.toEqual({ total: 0 });

    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe('/api/v1/me');
    expect(init).toMatchObject({ method: 'DELETE', credentials: 'same-origin', cache: 'no-store' });
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it.each([
    'https://attacker.example/api/v1/me',
    'https://bot@bothot.test/api/v1/me',
    '//attacker.example/api/v1/me',
    '/api/v1/../api/auth/session',
    '/api/v1/%2e%2e/api/auth/session',
    '/api/v1/%2e/me',
    '/api/v1//me',
    '/api/v1/me%2f..%2fapi/auth/session',
    '/api/v1/%5cme',
    '/api/v1\\me',
    '/api/v1/me#token',
    '/api/auth/session',
  ])('rejects non-public-API or normalizing path %s before fetch', async (path) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest(path)).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves encoded separators inside a Bot slug segment', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ slug: 'example/bot' }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/v1/bots/example%2Fbot?locale=zh');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/bots/example%2Fbot?locale=zh');
  });

  it('preserves encoded separators inside a Bot installation suffix route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ botId: 'bot-1', active: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/v1/bots/example%2Fbot/installation', { method: 'POST' });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/bots/example%2Fbot/installation');
  });

  it('rejects encoded traversal inside a Bot slug segment', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/api/v1/bots/..%2Fme')).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps encoded separators inside query values', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ items: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/api/v1/leaderboard?q=mail%2Fmerge');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/leaderboard?q=mail%2Fmerge');
  });

  it('projects only documented safe conflict details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      error: {
        code: 'conflict',
        message: 'raw server text',
        details: { cooldownUntil: '2026-12-20T00:00:00.000Z', secret: 'do-not-expose' },
      },
    }, { status: 409 })));

    const error = await apiRequest('/api/v1/appeals', { method: 'POST' })
      .catch((value: unknown) => value);
    expect(error).toBeInstanceOf(PublicApiClientError);
    expect(error).toMatchObject({
      code: 'conflict',
      status: 409,
      details: { cooldownUntil: '2026-12-20T00:00:00.000Z' },
    });
    expect(JSON.stringify(error)).not.toMatch(/raw server text|do-not-expose/);
  });

  it.each([
    [400, 'invalid_request'],
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [422, 'invalid_rule'],
    [429, 'rate_limited'],
    [500, 'service_unavailable'],
  ] as const)('maps malformed %s responses to %s', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json('blocked', { status })));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code, status });
  });

  it('maps network failures to network with status zero without leaking raw errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('DATABASE_URL=private')));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('rejects malformed or null successful JSON', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('not-json', { status: 200 }))
      .mockResolvedValueOnce(Response.json(null)));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'internal_error', status: 200 });
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'internal_error', status: 200 });
  });

  it('preserves DOMException and ordinary Error AbortError values for effect cleanup', async () => {
    const aborts = [
      new DOMException('cancelled', 'AbortError'),
      Object.assign(new Error('cancelled'), { name: 'AbortError' }),
    ];
    for (const abort of aborts) {
      expect(isAbortError(abort)).toBe(true);
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
      await expect(apiRequest('/api/v1/me')).rejects.toBe(abort);
    }
    expect(isAbortError(new Error('other'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  it('retains response-body network and 401 semantics', async () => {
    const streamFailure = new Response(null, { status: 500 });
    vi.spyOn(streamFailure, 'json').mockRejectedValue(new TypeError('body stream failed'));
    const unauthorized = new Response(null, { status: 401 });
    vi.spyOn(unauthorized, 'json').mockRejectedValue(new TypeError('body stream failed'));
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(streamFailure)
      .mockResolvedValueOnce(unauthorized));

    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'network', status: 0 });
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({
      code: 'unauthenticated',
      status: 401,
    });
  });
});
