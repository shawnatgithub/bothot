import { NextResponse } from 'next/server';
import type { PublicApiErrorResponse } from '@/types/api-contract';

export type PublicApiErrorCode = PublicApiErrorResponse['error']['code'];
type PublicApiErrorDetails = NonNullable<PublicApiErrorResponse['error']['details']>;

const ERROR_MESSAGES: Record<PublicApiErrorCode, string> = {
  invalid_request: 'Invalid request',
  unauthenticated: 'Authentication required',
  forbidden: 'Forbidden',
  not_found: 'Not found',
  conflict: 'Conflict',
  not_appealable: 'Appeal not allowed',
  invalid_rule: 'Invalid rule',
  manual_verification_required: 'Manual verification required',
  rate_limited: 'Rate limit exceeded',
  snapshot_unavailable: 'Snapshot unavailable',
  service_unavailable: 'Service unavailable',
  internal_error: 'Internal server error',
};

export class PublicApiError extends Error {
  readonly code: PublicApiErrorCode;
  readonly status: number;
  readonly details?: PublicApiErrorDetails;

  constructor(code: PublicApiErrorCode, status: number, details?: PublicApiErrorDetails) {
    super(ERROR_MESSAGES[code]);
    this.name = 'PublicApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function toErrorResponse(error: unknown): NextResponse<PublicApiErrorResponse> {
  const publicError = error instanceof PublicApiError
    ? error
    : new PublicApiError('internal_error', 500);
  const body: PublicApiErrorResponse = {
    error: {
      code: publicError.code,
      message: ERROR_MESSAGES[publicError.code],
    },
  };

  if (publicError.details) {
    const details: PublicApiErrorDetails = {};
    if (typeof publicError.details.cooldownUntil === 'string') {
      details.cooldownUntil = publicError.details.cooldownUntil;
    }
    if (typeof publicError.details.appealId === 'string') {
      details.appealId = publicError.details.appealId;
    }
    body.error.details = details;
  }

  return NextResponse.json(body, {
    status: publicError.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
