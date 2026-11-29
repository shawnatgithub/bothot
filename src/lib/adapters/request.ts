import type { CitationRequest } from './types';

export interface NormalizedCitationRequest {
  query: string;
  sinceTime: Date;
  untilTime?: Date;
  maxResults: number;
}

export function normalizeCitationRequest(
  request: CitationRequest,
  defaultMaxResults: number,
  maximumResults: number,
): NormalizedCitationRequest {
  const query = request.query.trim();
  if (!query) throw new Error('Citation query is required');
  if (query.length > 500) throw new Error('Citation query is too long');
  if (/[\u0000-\u001f\u007f]/.test(query)) {
    throw new Error('Citation query must not contain control characters');
  }
  if (!Number.isFinite(request.sinceTime.getTime())) {
    throw new Error('Citation sinceTime is invalid');
  }
  if (request.untilTime && !Number.isFinite(request.untilTime.getTime())) {
    throw new Error('Citation untilTime is invalid');
  }
  if (request.untilTime && request.untilTime < request.sinceTime) {
    throw new Error('Citation untilTime must not precede sinceTime');
  }

  const maxResults = request.maxResults ?? defaultMaxResults;
  if (
    !Number.isInteger(maxResults) ||
    maxResults < 1 ||
    maxResults > maximumResults
  ) {
    throw new Error(`Citation maxResults must be between 1 and ${maximumResults}`);
  }

  return { query, sinceTime: request.sinceTime, untilTime: request.untilTime, maxResults };
}

export function isWithinCitationWindow(
  citedAt: Date,
  request: NormalizedCitationRequest,
): boolean {
  return (
    citedAt >= request.sinceTime &&
    (!request.untilTime || citedAt <= request.untilTime)
  );
}
