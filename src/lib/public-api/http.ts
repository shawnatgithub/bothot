import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import * as Sentry from '@sentry/nextjs';
import type { Event } from '@sentry/nextjs';
import { PublicApiError } from './errors';

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new PublicApiError('invalid_request', 400);
  }
}

export function assertSameOrigin(request: Request): void {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new PublicApiError('forbidden', 403);
  }

  let allowedOrigin: string;
  try {
    allowedOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  } catch {
    throw new PublicApiError('service_unavailable', 503);
  }

  if (request.headers.get('origin') !== allowedOrigin) {
    throw new PublicApiError('forbidden', 403);
  }
}

export function requestIpDigest(request: Request): string {
  const secret = process.env.TRACKING_HASH_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new PublicApiError('service_unavailable', 503);
  }

  const realIp = request.headers.get('x-real-ip');
  const forwardedIp = request.headers.get('x-forwarded-for')?.split(',')[0];
  const ip = (realIp ?? forwardedIp ?? '').trim();
  if (!isIP(ip)) {
    throw new PublicApiError('invalid_request', 400);
  }

  return createHmac('sha256', secret).update(`public\0${ip}`).digest('hex');
}

export function capturePublicApiError(job: string): void {
  Sentry.withScope((scope) => {
    scope.setPropagationContext({ ...scope.getPropagationContext(), dsc: undefined });
    scope.setTag('job', job);
    scope.clearBreadcrumbs();
    scope.clearAttachments();
    scope.addEventProcessor((event: Event) => {
      const sanitized = { ...event };
      delete sanitized.request;
      delete sanitized.user;
      delete sanitized.breadcrumbs;
      delete sanitized.extra;
      return sanitized;
    });
    Sentry.captureException(new Error('Public API request failed'));
  });
}
