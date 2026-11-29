import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CitationProviderError } from '../../src/lib/adapters/errors';

const boundary = vi.hoisted(() => ({
  fetchGitHubCitations: vi.fn(),
  ingestCitations: vi.fn(),
}));

vi.mock('@/lib/adapters', () => ({ fetchGitHubCitations: boundary.fetchGitHubCitations }));
vi.mock('@/lib/adapters/ingest', () => ({ ingestCitations: boundary.ingestCitations }));

import { GET } from '../../src/app/api/cron/github-citations/route';

const now = new Date('2026-11-24T00:00:00.000Z');
const origin = 'http://localhost:3000';

function request(authorization?: string): NextRequest {
  return new NextRequest(`${origin}/api/cron/github-citations`, {
    headers: authorization === undefined ? undefined : { authorization },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  vi.stubEnv('GITHUB_CITATION_QUERY', 'x.ai/bot');
  boundary.fetchGitHubCitations.mockResolvedValue([]);
  boundary.ingestCitations.mockResolvedValue({ received: 0, inserted: 0, bots: 0 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GitHub daily citation cron', () => {
  it('rejects a missing server secret before contacting a provider', async () => {
    vi.stubEnv('CRON_SECRET', '');

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.fetchGitHubCitations).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong scheme', 'Basic cron-test-secret'],
    ['wrong value', 'Bearer wrong-secret-value'],
    ['extra value', 'Bearer cron-test-secret extra'],
  ])('rejects %s authorization before contacting a provider', async (_name, authorization) => {
    const response = await GET(request(authorization));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(boundary.fetchGitHubCitations).not.toHaveBeenCalled();
    expect(boundary.ingestCitations).not.toHaveBeenCalled();
  });

  it('fetches the previous 24 hours and ingests public citation records', async () => {
    const records = [
      {
        sourceType: 'github',
        sourceUrl: 'https://github.com/octo/example/blob/main/README.md#bot-0f5f5ac730fc',
        citerHandle: 'octo',
        citedAt: new Date('2026-11-23T12:00:00.000Z'),
        botUrl: 'https://x.ai/bot/alpha',
        rawMeta: { privatePayload: 'never persisted' },
      },
    ];
    boundary.fetchGitHubCitations.mockResolvedValue(records);
    boundary.ingestCitations.mockResolvedValue({ received: 1, inserted: 1, bots: 1 });

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.fetchGitHubCitations).toHaveBeenCalledWith(
      'x.ai/bot',
      new Date('2026-11-23T00:00:00.000Z'),
      { untilTime: now, maxResults: 100 },
    );
    expect(boundary.ingestCitations).toHaveBeenCalledWith(records, { collectedVia: 'api' });
    const body = await response.json();
    expect(body).toEqual({
      ok: true,
      source: 'github',
      received: 1,
      inserted: 1,
      bots: 1,
      sinceTime: '2026-11-23T00:00:00.000Z',
      untilTime: '2026-11-24T00:00:00.000Z',
    });
    expect(JSON.stringify(body)).not.toContain('privatePayload');
  });

  it('uses the configured query and the default for a blank query', async () => {
    vi.stubEnv('GITHUB_CITATION_QUERY', '  "x.ai/bot" language:markdown  ');
    await GET(request('Bearer cron-test-secret'));
    expect(boundary.fetchGitHubCitations.mock.calls[0][0]).toBe(
      '"x.ai/bot" language:markdown',
    );

    vi.stubEnv('GITHUB_CITATION_QUERY', '   ');
    await GET(request('Bearer cron-test-secret'));
    expect(boundary.fetchGitHubCitations.mock.calls[1][0]).toBe('x.ai/bot');
  });

  it('returns a retryable response without exposing provider error details', async () => {
    boundary.fetchGitHubCitations.mockRejectedValue(
      new CitationProviderError('provider rejected cron-test-secret', 429, 30),
    );

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.text();
    expect(text).toContain('Citation provider rate limited');
    expect(text).not.toContain('cron-test-secret');
    expect(boundary.ingestCitations).not.toHaveBeenCalled();
  });

  it('returns a sanitized gateway response for other provider failures', async () => {
    boundary.fetchGitHubCitations.mockRejectedValue(
      new CitationProviderError('upstream body contains private data', 502),
    );

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: 'Citation provider failed' });
    expect(boundary.ingestCitations).not.toHaveBeenCalled();
  });

  it('returns a sanitized server error when ingestion fails', async () => {
    boundary.ingestCitations.mockRejectedValue(
      new Error('database connection string and private payload'),
    );

    const response = await GET(request('Bearer cron-test-secret'));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Citation ingestion failed' });
  });
});
