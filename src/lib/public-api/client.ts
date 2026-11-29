import type { z } from 'zod';
import {
  BookmarkRequestSchema,
  DeveloperFollowRequestSchema,
  InstallationRequestSchema,
  MyBotsQuerySchema,
  PublicApiErrorCodeSchema,
  type BookmarkResponseDTO,
  type BotDetailDTO,
  type DeveloperFollowResponseDTO,
  type InstallationResponseDTO,
  type LeaderboardQuery,
  type LeaderboardResponseDTO,
  type Locale,
  type MyBotsResponseDTO,
  type PublicApiErrorResponse,
  type PublicFiltersDTO,
  type VoteRequestDTO,
  type VoteResponseDTO,
} from '@/types/api-contract';

type PublicApiErrorCode = z.infer<typeof PublicApiErrorCodeSchema>;
export type PublicClientErrorCode = PublicApiErrorCode | 'network';

export class PublicApiClientError extends Error {
  constructor(
    readonly code: PublicClientErrorCode,
    readonly status: number,
    readonly details?: PublicApiErrorResponse['error']['details'],
  ) {
    super(code);
    this.name = 'PublicApiClientError';
  }
}

function fallbackErrorCode(status: number): PublicApiErrorCode {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 422) return 'invalid_rule';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'service_unavailable';
  return 'invalid_request';
}

function projectError(status: number, body: unknown): PublicApiClientError {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const value = error as { code?: unknown; details?: unknown };
      const parsed = PublicApiErrorCodeSchema.safeParse(value.code);
      if (parsed.success) {
        const details: NonNullable<PublicApiErrorResponse['error']['details']> = {};
        if (typeof value.details === 'object' && value.details !== null) {
          const candidate = value.details as { cooldownUntil?: unknown; appealId?: unknown };
          if (typeof candidate.cooldownUntil === 'string') details.cooldownUntil = candidate.cooldownUntil;
          if (typeof candidate.appealId === 'string') details.appealId = candidate.appealId;
        }
        return new PublicApiClientError(
          parsed.data,
          status,
          Object.keys(details).length > 0 ? details : undefined,
        );
      }
    }
    return new PublicApiClientError('internal_error', status);
  }
  if (typeof body === 'object' && body !== null) {
    return new PublicApiClientError('internal_error', status);
  }
  return new PublicApiClientError(fallbackErrorCode(status), status);
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError';
}

function invalidPath(): PublicApiClientError {
  return new PublicApiClientError('invalid_request', 400);
}

function normalizeApiPath(path: string): string {
  if (
    typeof path !== 'string'
    || path.length === 0
    || path.includes('\\')
    || path.includes('#')
    || /[\u0000-\u001f\u007f]/.test(path)
  ) {
    throw invalidPath();
  }

  const rawPath = path.split('?', 1)[0] ?? '';
  const segments = rawPath.split('/');
  if (
    !rawPath.startsWith('/api/v1/')
    || rawPath.includes('//')
    || segments.length < 4
  ) {
    throw invalidPath();
  }

  const isBotRoute = segments[3] === 'bots';
  for (let index = 3; index < segments.length; index += 1) {
    const rawSegment = segments[index];
    if (!rawSegment) throw invalidPath();

    let decodedSegment: string;
    try {
      decodedSegment = decodeURIComponent(rawSegment);
    } catch {
      throw invalidPath();
    }
    if (
      !decodedSegment
      || decodedSegment === '.'
      || decodedSegment === '..'
      || decodedSegment.includes('\\')
      || /[\u0000-\u001f\u007f]/.test(decodedSegment)
    ) {
      throw invalidPath();
    }

    if (decodedSegment.includes('/')) {
      const validBotSuffix = segments.length === 5
        || (segments.length === 6 && (
          segments[5] === 'vote'
          || segments[5] === 'bookmark'
          || segments[5] === 'installation'
        ));
      if (!isBotRoute || index !== 4 || !validBotSuffix) throw invalidPath();
      if (decodedSegment.split('/').some((segment) => (
        !segment || segment === '.' || segment === '..'
      ))) {
        throw invalidPath();
      }
    }
  }

  try {
    const target = new URL(path, 'https://bothot.invalid');
    if (
      target.origin !== 'https://bothot.invalid'
      || target.username
      || target.password
      || target.pathname !== rawPath
      || !target.pathname.startsWith('/api/v1/')
    ) {
      throw invalidPath();
    }
    return `${target.pathname}${target.search}`;
  } catch {
    throw invalidPath();
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const targetPath = normalizeApiPath(path);
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(targetPath, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new PublicApiClientError('network', 0);
  }

  let body: unknown;
  let malformedJson = false;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (error instanceof TypeError) {
      if (response.status === 401) throw new PublicApiClientError('unauthenticated', 401);
      throw new PublicApiClientError('network', 0);
    }
    if (response.ok) throw new PublicApiClientError('internal_error', response.status);
    malformedJson = true;
    body = null;
  }

  if (!response.ok) {
    if (malformedJson) throw new PublicApiClientError('internal_error', response.status);
    throw projectError(response.status, body);
  }
  if (body === null) throw new PublicApiClientError('internal_error', response.status);
  return body as T;
}

export function fetchLeaderboard(
  query: LeaderboardQuery,
  signal?: AbortSignal,
): Promise<LeaderboardResponseDTO> {
  const params = new URLSearchParams();
  params.set('board', query.board);
  params.set('locale', query.locale);
  for (const connector of [...new Set(query.connectors ?? [])].sort()) {
    params.append('connectors', connector);
  }
  if (query.category) params.set('category', query.category);
  if (query.onlyLowRisk !== undefined) params.set('onlyLowRisk', String(query.onlyLowRisk));
  if (query.hideInsufficient !== undefined) params.set('hideInsufficient', String(query.hideInsufficient));
  if (query.safetyLevel) params.set('safetyLevel', query.safetyLevel);
  if (query.hasRoutine !== undefined) params.set('hasRoutine', String(query.hasRoutine));
  if (query.q) params.set('q', query.q);
  if (query.page !== 1) params.set('page', String(query.page));
  if (query.redPage !== 1) params.set('redPage', String(query.redPage));
  if (query.pageSize !== 50) params.set('pageSize', String(query.pageSize));
  return apiRequest(`/api/v1/leaderboard?${params.toString()}`, { signal });
}

export function fetchPublicFilters(
  locale: Locale,
  signal?: AbortSignal,
): Promise<PublicFiltersDTO> {
  return apiRequest(`/api/v1/filters?locale=${locale}`, { signal });
}

export function voteForBot(
  slug: string,
  payload: VoteRequestDTO,
  signal?: AbortSignal,
): Promise<VoteResponseDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export function bookmarkBot(
  slug: string,
  payload: z.infer<typeof BookmarkRequestSchema>,
  signal?: AbortSignal,
): Promise<BookmarkResponseDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}/bookmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export function setBotInstallation(
  slug: string,
  payload: z.infer<typeof InstallationRequestSchema>,
  signal?: AbortSignal,
): Promise<InstallationResponseDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}/installation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export function setDeveloperFollow(
  payload: z.infer<typeof DeveloperFollowRequestSchema>,
  signal?: AbortSignal,
): Promise<DeveloperFollowResponseDTO> {
  return apiRequest('/api/v1/developer-follows', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchMyBots(
  query: z.infer<typeof MyBotsQuerySchema>,
  signal?: AbortSignal,
): Promise<MyBotsResponseDTO> {
  const params = new URLSearchParams();
  params.set('view', query.view);
  params.set('locale', query.locale);
  if (query.page !== 1) params.set('page', String(query.page));
  if (query.pageSize !== 50) params.set('pageSize', String(query.pageSize));
  return apiRequest(`/api/v1/my-bots?${params.toString()}`, { method: 'GET', signal });
}

export function getBotDetailClient(
  slug: string,
  locale: Locale,
  signal?: AbortSignal,
): Promise<BotDetailDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}?locale=${locale}`, {
    method: 'GET',
    signal,
  });
}

export function setBotVoteClient(
  slug: string,
  active: boolean,
  signal?: AbortSignal,
): Promise<VoteResponseDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active, navSource: 'detail' }),
    signal,
  });
}

export function setBotBookmarkClient(
  slug: string,
  active: boolean,
  signal?: AbortSignal,
): Promise<BookmarkResponseDTO> {
  return apiRequest(`/api/v1/bots/${encodeURIComponent(slug)}/bookmark`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active }),
    signal,
  });
}
