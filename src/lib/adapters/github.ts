import { CitationConfigurationError } from './config';
import { CitationProviderError } from './errors';
import {
  isWithinCitationWindow,
  normalizeCitationRequest,
  type NormalizedCitationRequest,
} from './request';
import type {
  CitationAdapter,
  CitationRecord,
  FetchImplementation,
} from './types';
import { botCitationFragment, extractHttpUrls, isSupportedBotUrl } from './urls';

export { CitationProviderError } from './errors';

interface GitHubAdapterOptions {
  token: string;
  fetchImpl?: FetchImplementation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readHandle(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value)
    ? value
    : null;
}

function readGitHubSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password
      ? value
      : null;
  } catch {
    return null;
  }
}

function readDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function fragments(item: Record<string, unknown>): string[] {
  if (!Array.isArray(item.text_matches)) return [];
  return item.text_matches.flatMap((match) =>
    isRecord(match) && typeof match.fragment === 'string' ? [match.fragment] : [],
  );
}

function recordsFromItem(
  item: unknown,
  request: NormalizedCitationRequest,
): CitationRecord[] {
  if (!isRecord(item) || !isRecord(item.repository) || !isRecord(item.repository.owner)) {
    return [];
  }

  const sourceUrl = readGitHubSourceUrl(item.html_url);
  const citerHandle = readHandle(item.repository.owner.login);
  const citedAt = readDate(item.last_modified_at);
  if (!sourceUrl || !citerHandle || !citedAt || !isWithinCitationWindow(citedAt, request)) {
    return [];
  }

  const rawMeta: Record<string, unknown> = {};
  if (typeof item.repository.full_name === 'string') rawMeta.repository = item.repository.full_name;
  if (typeof item.path === 'string') rawMeta.path = item.path;
  if (typeof item.sha === 'string') rawMeta.sha = item.sha;

  const seen = new Set<string>();
  const records: CitationRecord[] = [];
  for (const fragment of fragments(item)) {
    for (const botUrl of extractHttpUrls(fragment)) {
      if (!isSupportedBotUrl(botUrl)) continue;
      const identity = botCitationFragment(botUrl);
      if (seen.has(identity)) continue;
      seen.add(identity);
      records.push({
        sourceType: 'github',
        sourceUrl: `${sourceUrl}#bot-${identity}`,
        citerHandle,
        citedAt,
        botUrl,
        rawMeta: { ...rawMeta },
      });
    }
  }
  return records;
}

function retryAfterSeconds(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (raw === null || !raw.trim()) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function createGitHubCitationAdapter({
  token,
  fetchImpl = globalThis.fetch,
}: GitHubAdapterOptions): CitationAdapter {
  if (!token.trim()) throw new CitationConfigurationError('github citation token is not set');

  return {
    id: 'github',
    async fetch(request) {
      const normalized = normalizeCitationRequest(request, 100, 100);
      const url = new URL('https://api.github.com/search/code');
      url.searchParams.set('q', normalized.query);
      url.searchParams.set('per_page', String(normalized.maxResults));
      url.searchParams.set('page', '1');

      const response = await fetchImpl(url, {
        headers: {
          accept: 'application/vnd.github.text-match+json',
          authorization: `Bearer ${token}`,
          'user-agent': 'BotHot',
          'x-github-api-version': '2022-11-28',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const remaining = response.headers.get('x-ratelimit-remaining');
        const retryAfter = retryAfterSeconds(response);
        if (
          response.status === 429 ||
          (response.status === 403 && (remaining === '0' || retryAfter !== undefined))
        ) {
          throw new CitationProviderError(
            'GitHub citation rate limit reached',
            429,
            retryAfter,
          );
        }
        throw new CitationProviderError('GitHub citation request failed', response.status);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new CitationProviderError('GitHub returned invalid JSON');
      }
      if (!isRecord(body) || !Array.isArray(body.items)) {
        throw new CitationProviderError('GitHub returned a malformed response');
      }
      if (body.incomplete_results === true) {
        throw new CitationProviderError('GitHub returned incomplete results', 503);
      }

      const records = body.items.flatMap((item) => recordsFromItem(item, normalized));
      return records.slice(0, normalized.maxResults);
    },
  };
}
