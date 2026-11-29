import type { OutboundTrackPayload } from '@/types/api-contract';
import type { EntryType } from './types';

export function classifyEntry(payload: OutboundTrackPayload): EntryType {
  return payload.sourcePage === 'board' ||
    (payload.sourcePage === 'detail' && payload.navSource !== 'external')
    ? 'organic'
    : 'direct';
}

export function sanitizeReferrer(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export function normalizeSessionId(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

export function isHeadlessBrowser(
  isWebdriver: boolean | undefined,
  userAgent: string | null,
): boolean {
  return (
    isWebdriver === true ||
    /headlesschrome|phantomjs|selenium|puppeteer|playwright/i.test(userAgent ?? '')
  );
}

export function isBotUserAgent(userAgent: string | null): boolean {
  return /bot|crawler|spider|slurp|bingpreview|facebookexternalhit/i.test(userAgent ?? '');
}

export function hasInternalCookie(cookieHeader: string | null): boolean {
  return (cookieHeader ?? '').split(';').some((part) => {
    const [name, value] = part.trim().split('=');
    return name === 'bothot_internal' && value === '1';
  });
}

export function isTeamRole(role: string | null): boolean {
  return role === 'ops' || role === 'reviewer' || role === 'admin';
}
