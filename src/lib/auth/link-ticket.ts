import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getRedis } from '@/lib/redis';

export const LINK_TICKET_COOKIE = 'bothot.auth.link';
export const LINK_TICKET_MAX_AGE_SECONDS = 600;

export type LinkProvider = 'github' | 'twitter';
type LinkAuthProvider = 'github' | 'x';

export interface CreateLinkTicketInput {
  userId: string;
  provider: LinkProvider;
  sessionId: string;
  authProvider: LinkAuthProvider;
  github2faCheckedAt: number | null;
}

export interface ResolvedLinkTicket {
  userId: string;
  sessionId: string;
  authProvider: LinkAuthProvider;
  github2faCheckedAt: number | null;
}

interface LinkTicketPayload extends ResolvedLinkTicket {
  provider: LinkProvider;
  nonce: string;
  exp: number;
}

export class LinkTicketStoreUnavailableError extends Error {
  constructor() {
    super('The account-link replay store is unavailable');
    this.name = 'LinkTicketStoreUnavailableError';
  }
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET is not set');
  return secret;
}

function signPayload(payload: string): string {
  return createHmac('sha256', authSecret()).update(payload).digest('base64url');
}

function decodeCanonicalBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.toString('base64url') === value ? decoded : null;
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function isCheckedAt(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  );
}

function parsePayload(token: string): LinkTicketPayload | null {
  if (token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, encodedSignature] = parts;
  const decodedSignature = decodeCanonicalBase64Url(encodedSignature);
  const expectedSignature = Buffer.from(signPayload(encodedPayload), 'base64url');
  if (
    !decodedSignature ||
    expectedSignature.length !== decodedSignature.length ||
    !timingSafeEqual(expectedSignature, decodedSignature)
  ) {
    return null;
  }

  const decodedPayload = decodeCanonicalBase64Url(encodedPayload);
  if (!decodedPayload) return null;

  try {
    const value: unknown = JSON.parse(decodedPayload.toString('utf8'));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;

    const payload = value as Record<string, unknown>;
    if (
      typeof payload.userId !== 'string' ||
      payload.userId.length === 0 ||
      (payload.provider !== 'github' && payload.provider !== 'twitter') ||
      !isSessionId(payload.sessionId) ||
      (payload.authProvider !== 'github' && payload.authProvider !== 'x') ||
      !isCheckedAt(payload.github2faCheckedAt) ||
      typeof payload.nonce !== 'string' ||
      !/^[A-Za-z0-9_-]{22}$/.test(payload.nonce) ||
      typeof payload.exp !== 'number' ||
      !Number.isSafeInteger(payload.exp)
    ) {
      return null;
    }

    return payload as unknown as LinkTicketPayload;
  } catch {
    return null;
  }
}

export function createLinkTicket(
  {
    userId,
    provider,
    sessionId,
    authProvider,
    github2faCheckedAt,
  }: CreateLinkTicketInput,
  now = new Date(),
): string {
  if (!isSessionId(sessionId)) throw new Error('A stable session identifier is required');

  const payload = Buffer.from(
    JSON.stringify({
      userId,
      provider,
      sessionId,
      authProvider,
      github2faCheckedAt,
      nonce: randomBytes(16).toString('base64url'),
      exp: now.getTime() + LINK_TICKET_MAX_AGE_SECONDS * 1000,
    } satisfies LinkTicketPayload),
    'utf8',
  ).toString('base64url');

  return `${payload}.${signPayload(payload)}`;
}

export async function verifyLinkTicket(
  token: string,
  provider: string,
  sessionId: string,
  now = new Date(),
): Promise<ResolvedLinkTicket | null> {
  if (!isSessionId(sessionId)) return null;

  const payload = parsePayload(token);
  if (
    !payload ||
    payload.provider !== provider ||
    payload.sessionId !== sessionId ||
    payload.exp <= now.getTime()
  ) {
    return null;
  }

  const redis = getRedis();
  if (!redis) throw new LinkTicketStoreUnavailableError();

  const claimed = await redis.set(`bothot:auth:link:used:${payload.nonce}`, '1', {
    nx: true,
    px: payload.exp - now.getTime(),
  });

  return claimed === 'OK'
    ? {
        userId: payload.userId,
        sessionId: payload.sessionId,
        authProvider: payload.authProvider,
        github2faCheckedAt: payload.github2faCheckedAt,
      }
    : null;
}

export function linkTicketCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: LINK_TICKET_MAX_AGE_SECONDS,
    secure,
  } as const;
}
