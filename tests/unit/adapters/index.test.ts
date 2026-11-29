import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchGitHubCitations,
  fetchXCitations,
} from '../../../src/lib/adapters';

const sinceTime = new Date('2026-11-23T00:00:00.000Z');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('citation adapter registry', () => {
  it('routes the GitHub wrapper to the official provider by default', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchImpl);

    await fetchGitHubCitations('x.ai/bot', sinceTime, {
      env: { GITHUB_CITATION_TOKEN: 'github-token' },
    });

    const [input, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(input.origin).toBe('https://api.github.com');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer github-token');
  });

  it('routes the X wrapper to the official provider without OAuth credentials', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ meta: { result_count: 0 } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchImpl);

    await fetchXCitations('x.ai/bot', sinceTime, {
      env: { X_DATA_BEARER_TOKEN: 'x-data-token' },
    });

    const [input, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(input.origin).toBe('https://api.x.com');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer x-data-token');
  });

  it('switches both sources to reserved backup providers through configuration', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchImpl);
    const env = {
      CITATION_GITHUB_PROVIDER: 'backup-a',
      CITATION_BACKUP_A_URL: 'https://github-backup.example/citations',
      CITATION_BACKUP_A_TOKEN: 'github-backup-token',
      CITATION_X_PROVIDER: 'backup-b',
      CITATION_BACKUP_B_URL: 'https://x-backup.example/citations',
      CITATION_BACKUP_B_TOKEN: 'x-backup-token',
    };

    await fetchGitHubCitations('x.ai/bot', sinceTime, { env });
    await fetchXCitations('x.ai/bot', sinceTime, { env });

    expect(fetchImpl.mock.calls[0][0]).toBe('https://github-backup.example/citations');
    expect(fetchImpl.mock.calls[1][0]).toBe('https://x-backup.example/citations');
  });

  it('fails before fetching when the selected provider is not configured', async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);

    await expect(
      fetchXCitations('x.ai/bot', sinceTime, { env: {} }),
    ).rejects.toThrow(/token is not set/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
