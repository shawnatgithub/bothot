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
  CitationSource,
  FetchImplementation,
} from './types';
import { botCitationFragment, isSupportedBotUrl } from './urls';

export { CitationConfigurationError } from './config';
export { CitationProviderError } from './errors';

interface GenericAdapterOptions {
  id: 'backup-a' | 'backup-b';
  source: CitationSource;
  endpoint: string;
  token: string;
  fetchImpl?: FetchImplementation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSourceUrl(value: unknown, source: CitationSource): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    const allowedHosts =
      source === 'github' ? ['github.com'] : ['x.com', 'twitter.com'];
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      allowedHosts.includes(url.hostname)
      ? value
      : null;
  } catch {
    return null;
  }
}

function recordFromValue(
  value: unknown,
  source: CitationSource,
  request: NormalizedCitationRequest,
): CitationRecord | null {
  if (!isRecord(value) || value.source_type !== source) return null;
  const sourceUrl = readSourceUrl(value.source_url, source);
  const citerHandle =
    typeof value.citer_handle === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value.citer_handle)
      ? value.citer_handle
      : null;
  const citedAt =
    typeof value.cited_at === 'string' ? new Date(value.cited_at) : new Date(Number.NaN);
  const botUrl = typeof value.bot_url === 'string' ? value.bot_url : null;
  const rawMeta = value.raw_meta === undefined ? {} : value.raw_meta;

  if (
    !sourceUrl ||
    !citerHandle ||
    !Number.isFinite(citedAt.getTime()) ||
    !isWithinCitationWindow(citedAt, request) ||
    !botUrl ||
    !isSupportedBotUrl(botUrl) ||
    !isRecord(rawMeta)
  ) {
    return null;
  }

  return {
    sourceType: source,
    sourceUrl,
    citerHandle,
    citedAt,
    botUrl,
    rawMeta,
  };
}

function retryAfterSeconds(response: Response): number | undefined {
  const raw = response.headers.get('retry-after');
  if (raw === null || !raw.trim()) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function createGenericCitationAdapter({
  id,
  source,
  endpoint,
  token,
  fetchImpl = globalThis.fetch,
}: GenericAdapterOptions): CitationAdapter {
  if (!token.trim()) throw new CitationConfigurationError('backup citation token is not set');

  return {
    id,
    async fetch(request) {
      const normalized = normalizeCitationRequest(request, 100, 500);
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          source_type: source,
          query: normalized.query,
          since_time: normalized.sinceTime.toISOString(),
          until_time: normalized.untilTime?.toISOString(),
          max_results: normalized.maxResults,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const retryAfter = retryAfterSeconds(response);
        const githubLimit =
          source === 'github' &&
          response.status === 403 &&
          (response.headers.get('x-ratelimit-remaining') === '0' || retryAfter !== undefined);
        if (response.status === 429 || githubLimit) {
          throw new CitationProviderError(
            'Backup citation rate limit reached',
            429,
            retryAfter,
          );
        }
        throw new CitationProviderError('Backup citation request failed', response.status);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new CitationProviderError('Backup citation provider returned invalid JSON');
      }
      if (isRecord(body) && body.incomplete_results === true) {
        throw new CitationProviderError('Backup citation provider returned incomplete results', 503);
      }

      const items = Array.isArray(body)
        ? body
        : isRecord(body) && Array.isArray(body.items)
          ? body.items
          : null;
      if (!items) throw new CitationProviderError('Backup citation provider returned a malformed response');

      const seen = new Set<string>();
      const records: CitationRecord[] = [];
      for (const item of items) {
        const record = recordFromValue(item, source, normalized);
        if (!record) continue;
        const identity = new URL(record.sourceUrl);
        identity.hash = `bot-${botCitationFragment(record.botUrl)}`;
        const key = identity.toString();
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(record);
        if (records.length === normalized.maxResults) break;
      }
      return records;
    },
  };
}
