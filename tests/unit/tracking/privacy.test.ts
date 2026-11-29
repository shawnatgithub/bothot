import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  extractClientIp,
  hashDailyIp,
  hashDedup,
  hashRateLimitIp,
  normalizeIp,
  requireTrackingHashSecret,
} from '../../../src/lib/tracking/privacy';

const secret = 'unit-test-secret-that-is-at-least-32-chars';

describe('tracking privacy', () => {
  it('extracts and normalizes proxy IP headers', () => {
    expect(normalizeIp(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(normalizeIp('not-an-ip')).toBeNull();
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7, 198.51.100.2' });
    expect(extractClientIp(headers)).toBe('203.0.113.7');
    expect(extractClientIp(new Headers({ 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2');
    expect(extractClientIp(new Headers())).toBeNull();
  });

  it('requires a sufficiently long hash secret', () => {
    expect(requireTrackingHashSecret(secret)).toBe(secret);
    expect(() => requireTrackingHashSecret('short')).toThrow('TRACKING_HASH_SECRET');
    expect(() => requireTrackingHashSecret(undefined)).toThrow('TRACKING_HASH_SECRET');
  });

  it('uses domain-separated HMAC-SHA256 values', () => {
    const now = new Date('2026-11-25T23:59:59.000Z');
    const expected = (input: string) => createHmac('sha256', secret).update(input).digest('hex');
    expect(hashDailyIp('203.0.113.7', now, secret)).toBe(
      expected(['ip', '2026-11-25', '203.0.113.7'].join('\0')),
    );
    expect(hashRateLimitIp('203.0.113.7', secret)).toBe(
      expected(['rate', '203.0.113.7'].join('\0')),
    );
    expect(hashDedup('203.0.113.7', ' session-1 ', secret)).toBe(
      expected(['dedup', '203.0.113.7', 'session-1'].join('\0')),
    );
    expect(hashDedup('203.0.113.7', null, secret)).toBe(
      expected(['dedup', '203.0.113.7', ''].join('\0')),
    );
  });

  it('rotates the database IP hash at UTC midnight', () => {
    expect(hashDailyIp('203.0.113.7', new Date('2026-11-25T23:59:59Z'), secret)).not.toBe(
      hashDailyIp('203.0.113.7', new Date('2026-11-26T00:00:00Z'), secret),
    );
    expect(hashRateLimitIp('203.0.113.7', secret)).toBe(
      hashRateLimitIp('203.0.113.7', secret),
    );
  });
});
