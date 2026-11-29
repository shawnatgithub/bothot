import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export function normalizeIp(value: string): string | null {
  const ip = value.trim();
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return null;
  try {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

export function extractClientIp(headers: Headers): string | null {
  const realIp = headers.get('x-real-ip');
  if (realIp !== null) return normalizeIp(realIp);
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0];
  return forwarded ? normalizeIp(forwarded) : null;
}

export function requireTrackingHashSecret(
  secret: string | undefined = process.env.TRACKING_HASH_SECRET,
): string {
  if (!secret || secret.trim().length < 32) {
    throw new Error('TRACKING_HASH_SECRET must be at least 32 characters');
  }
  return secret;
}

function hmac(secret: string, input: string): string {
  return createHmac('sha256', secret).update(input).digest('hex');
}

export function hashDailyIp(ip: string, now: Date, secret: string): string {
  return hmac(secret, `ip\0${now.toISOString().slice(0, 10)}\0${ip}`);
}

export function hashRateLimitIp(ip: string, secret: string): string {
  return hmac(secret, `rate\0${ip}`);
}

export function hashDedup(ip: string, sessionId: string | null, secret: string): string {
  return hmac(secret, `dedup\0${ip}\0${sessionId?.trim() ?? ''}`);
}
