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

export { CitationConfigurationError } from './config';
export { CitationProviderError } from './errors';

interface XAdapterOptions {
  token: string;
  fetchImpl?: FetchImplementation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function readUsername(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(value)
    ? value
    : null;
}

function usersById(value: unknown): Map<string, string> {
  const users = new Map<string, string>();
  if (!isRecord(value) || !Array.isArray(value.users)) return users;
  for (const user of value.users) {
    if (!isRecord(user) || typeof user.id !== 'string') continue;
    const username = readUsername(user.username);
    if (username) users.set(user.id, username);
  }
  return users;
}

function entityUrls(tweet: Record<string, unknown>): string[] {
  if (!isRecord(tweet.entities) || !Array.isArray(tweet.entities.urls)) return [];
  return tweet.entities.urls.flatMap((entry) =>
    isRecord(entry) && typeof entry.expanded_url === 'string' ? [entry.expanded_url] : [],
  );
}

function recordsFromTweet(
  value: unknown,
  users: ReadonlyMap<string, string>,
  request: NormalizedCitationRequest,
): CitationRecord[] {
  if (!isRecord(value) || typeof value.id !== 'string' || !/^\d+$/.test(value.id)) return [];
  if (typeof value.author_id !== 'string' || typeof value.text !== 'string') return [];

  const username = users.get(value.author_id);
  const citedAt = readDate(value.created_at);
  if (!username || !citedAt || !isWithinCitationWindow(citedAt, request)) return [];

  const candidates = [...extractHttpUrls(value.text), ...entityUrls(value)];
  const seen = new Set<string>();
  const records: CitationRecord[] = [];
  for (const botUrl of candidates) {
    if (!isSupportedBotUrl(botUrl)) continue;
    const identity = botCitationFragment(botUrl);
    if (seen.has(identity)) continue;
    seen.add(identity);
    records.push({
      sourceType: 'x',
      sourceUrl: `https://x.com/${username}/status/${value.id}`,
      citerHandle: username,
      citedAt,
      botUrl,
      rawMeta: { tweetId: value.id, authorId: value.author_id },
    });
  }
  return records;
}

function retryAfterSeconds(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (raw === null || !raw.trim()) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function createXCitationAdapter({
  token,
  fetchImpl = globalThis.fetch,
}: XAdapterOptions): CitationAdapter {
  if (!token.trim()) throw new CitationConfigurationError('x citation token is not set');

  return {
    id: 'x',
    async fetch(request) {
      const normalized = normalizeCitationRequest(request, 100, 100);
      const records: CitationRecord[] = [];
      const seenTokens = new Set<string>();
      let paginationToken: string | undefined;

      while (true) {
        const url = new URL('https://api.x.com/2/tweets/search/recent');
        url.searchParams.set('query', normalized.query);
        url.searchParams.set('start_time', normalized.sinceTime.toISOString());
        if (normalized.untilTime) url.searchParams.set('end_time', normalized.untilTime.toISOString());
        url.searchParams.set('max_results', String(Math.max(10, normalized.maxResults)));
        url.searchParams.set('expansions', 'author_id');
        url.searchParams.set('tweet.fields', 'created_at,text,entities');
        url.searchParams.set('user.fields', 'username');
        if (paginationToken) url.searchParams.set('pagination_token', paginationToken);

        const response = await fetchImpl(url, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          throw new CitationProviderError(
            response.status === 429 ? 'X citation rate limit reached' : 'X citation request failed',
            response.status,
            response.status === 429 ? retryAfterSeconds(response) : undefined,
          );
        }

        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw new CitationProviderError('X returned invalid JSON');
        }
        if (!isRecord(body) || (body.data !== undefined && !Array.isArray(body.data))) {
          throw new CitationProviderError('X returned a malformed response');
        }

        const users = usersById(body.includes);
        const tweets = Array.isArray(body.data) ? body.data : [];
        records.push(...tweets.flatMap((tweet) => recordsFromTweet(tweet, users, normalized)));

        const meta = isRecord(body.meta) ? body.meta : undefined;
        const nextToken =
          meta && typeof meta.next_token === 'string' && meta.next_token ? meta.next_token : undefined;
        if (!nextToken) return records.slice(0, normalized.maxResults);
        if (records.length >= normalized.maxResults) {
          throw new CitationProviderError('X citation result limit reached before pagination completed');
        }
        if (seenTokens.has(nextToken)) {
          throw new CitationProviderError('X returned invalid pagination');
        }
        seenTokens.add(nextToken);
        paginationToken = nextToken;
      }
    },
  };
}
