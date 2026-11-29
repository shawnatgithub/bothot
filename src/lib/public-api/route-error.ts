import { NextResponse } from 'next/server';
import type { PublicApiErrorResponse } from '@/types/api-contract';
import {
  AuthenticationRequiredError,
  PermissionDeniedError,
} from '@/lib/rbac';
import { PublicApiError, toErrorResponse } from './errors';
import { capturePublicApiError } from './http';

export function handlePublicApiRouteError(
  job: string,
  error: unknown,
): NextResponse<PublicApiErrorResponse> {
  if (error instanceof PublicApiError) return toErrorResponse(error);
  if (error instanceof AuthenticationRequiredError) {
    return toErrorResponse(new PublicApiError('unauthenticated', 401));
  }
  if (error instanceof PermissionDeniedError) {
    return toErrorResponse(new PublicApiError('forbidden', 403));
  }

  capturePublicApiError(job);
  return toErrorResponse(error);
}
