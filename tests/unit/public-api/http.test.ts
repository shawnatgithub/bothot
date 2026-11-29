import * as Sentry from '@sentry/nextjs';
import type { Event } from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privacyDataCollection } from '@/sentry/dataCollection';
import {
  assertSameOrigin,
  capturePublicApiError,
  readJson,
  requestIpDigest,
} from '@/lib/public-api/http';

const secret = 'unit-test-secret-that-is-at-least-32-chars';

function postRequest(headers: HeadersInit = {}, body?: string): NextRequest {
  return new NextRequest('https://bothot.test/api/v1/submissions', {
    method: 'POST',
    headers,
    body,
  });
}

function captureThrown(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  throw new Error('Expected operation to throw');
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
  vi.stubEnv('TRACKING_HASH_SECRET', secret);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('assertSameOrigin', () => {
  it('accepts only the exact configured origin', () => {
    const request = postRequest({ origin: 'https://bothot.test' });
    expect(() => assertSameOrigin(request)).not.toThrow();
  });

  it('uses the configured URL origin rather than its path', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test/application');
    expect(() => assertSameOrigin(postRequest({ origin: 'https://bothot.test' }))).not.toThrow();
  });

  it.each([
    {},
    { origin: 'https://evil.test' },
    { origin: 'http://bothot.test' },
    { origin: 'https://bothot.test:444' },
    { origin: 'null' },
    { origin: 'https://bothot.test', 'sec-fetch-site': 'cross-site' },
  ])('rejects missing, mismatched, or cross-site origin metadata %j', (headers) => {
    expect(captureThrown(() => assertSameOrigin(postRequest(headers)))).toMatchObject({
      code: 'forbidden',
      status: 403,
    });
  });

  it('falls back to the request origin when no canonical URL is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(() => assertSameOrigin(postRequest({ origin: 'https://bothot.test' }))).not.toThrow();
  });

  it('fails closed when the configured site URL is malformed', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'not-a-url');
    expect(
      captureThrown(() => assertSameOrigin(postRequest({ origin: 'https://bothot.test' }))),
    ).toMatchObject({ code: 'service_unavailable', status: 503 });
  });
});

describe('readJson', () => {
  it('returns the parsed JSON body', async () => {
    await expect(readJson(postRequest({}, '{"active":false}'))).resolves.toEqual({ active: false });
  });

  it.each(['{', ''])('rejects malformed or empty JSON %j as invalid_request', async (body) => {
    await expect(readJson(postRequest({}, body))).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
      message: 'Invalid request',
    });
  });
});

describe('requestIpDigest', () => {
  it('prefers x-real-ip and hashes the public namespace without exposing the IP', () => {
    const request = postRequest({
      'x-real-ip': ' 203.0.113.7 ',
      'x-forwarded-for': '198.51.100.4, 203.0.113.8',
    });

    expect(requestIpDigest(request)).toBe(
      'd631709ed653e9ce941346302267a4c428d80943c689e0df8c2db5fb3697312d',
    );
    expect(requestIpDigest(request)).not.toContain('203.0.113.7');
  });

  it('uses the first forwarded address when x-real-ip is absent', () => {
    const request = postRequest({ 'x-forwarded-for': ' 203.0.113.8 , 198.51.100.4' });
    expect(requestIpDigest(request)).toBe(
      '470b11c6d7830112327e7bc97b19abf54050438a8b4c4d0aba3fb833090ed6ff',
    );
  });

  it('accepts a valid IPv6 address', () => {
    expect(requestIpDigest(postRequest({ 'x-real-ip': '2001:db8::1' }))).toBe(
      'ca3647fd25f1a1b74f6794c02376983203515110b5fbe61136c9be235dbba813',
    );
  });

  it.each([
    {},
    { 'x-real-ip': 'not-an-ip', 'x-forwarded-for': '203.0.113.8' },
    { 'x-forwarded-for': 'not-an-ip, 203.0.113.8' },
  ])('rejects missing or invalid client addresses %j', (headers) => {
    expect(captureThrown(() => requestIpDigest(postRequest(headers)))).toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
  });

  it.each([undefined, '', 'too-short'])('rejects a missing or short hash secret %j', (value) => {
    vi.stubEnv('TRACKING_HASH_SECRET', value);
    expect(
      captureThrown(() => requestIpDigest(postRequest({ 'x-real-ip': '203.0.113.7' }))),
    ).toMatchObject({ code: 'service_unavailable', status: 503 });
  });
});

describe('capturePublicApiError', () => {
  const events: Event[] = [];
  const envelopes: unknown[] = [];

  beforeEach(() => {
    events.length = 0;
    envelopes.length = 0;
    Sentry.init({
      dsn: 'https://public@example.test/1',
      defaultIntegrations: false,
      integrations: [Sentry.requestDataIntegration()],
      dataCollection: privacyDataCollection,
      tracesSampleRate: 0,
      transport: () => ({
        send: async (envelope) => {
          envelopes.push(envelope);
          for (const [header, payload] of envelope[1]) {
            if (header.type !== 'event') continue;
            events.push(payload as Event);
          }
          return { statusCode: 200 };
        },
        flush: async () => true,
      }),
    });
    const scope = Sentry.getCurrentScope();
    scope.setPropagationContext({
      ...scope.getPropagationContext(),
      dsc: {
        public_key: 'private-baggage-public-key',
        user_id: 'private-baggage-user',
        email: 'private-baggage@example.test',
      },
    });
    scope.setUser({ id: 'private-user', email: 'private@example.test', ip_address: '203.0.113.7' });
    scope.setExtras({ requestBody: '{"token":"private-body"}' });
    scope.addBreadcrumb({
      category: 'http',
      message: 'private request',
      data: { url: 'https://bothot.test/api/v1/leaderboard?q=secret-search' },
    });
    scope.setSDKProcessingMetadata({
      normalizedRequest: {
        url: 'https://bothot.test/api/v1/leaderboard?q=secret-search',
        method: 'GET',
        query_string: 'q=secret-search',
        headers: { authorization: 'Bearer private-token', 'x-real-ip': '203.0.113.7' },
        cookies: { session: 'private-session' },
        data: '{"token":"private-body"}',
      },
      ipAddress: '203.0.113.7',
    });
  });

  afterEach(async () => {
    await Sentry.close(1000);
    Sentry.getCurrentScope().setUser(null);
    Sentry.getCurrentScope().clearBreadcrumbs();
  });

  it('removes request, user, and baggage data from the final envelope', async () => {
    Sentry.captureException(new Error('Unsensitized control'));
    await Sentry.flush(1000);

    expect(events[0].request).toMatchObject({
      url: 'https://bothot.test/api/v1/leaderboard?q=secret-search',
      query_string: 'q=secret-search',
      headers: { authorization: '[Filtered]' },
      data: '{"token":"private-body"}',
    });
    expect(events[0].user).toMatchObject({ email: 'private@example.test' });
    expect(envelopes).toHaveLength(1);
    expect(envelopes[0]).toEqual([
      expect.objectContaining({
        trace: expect.objectContaining({
          public_key: 'private-baggage-public-key',
          user_id: 'private-baggage-user',
          email: 'private-baggage@example.test',
        }),
      }),
      expect.any(Array),
    ]);

    capturePublicApiError('public-leaderboard');
    await Sentry.flush(1000);

    expect(events).toHaveLength(2);
    expect(envelopes).toHaveLength(2);
    expect(events[1]).toMatchObject({
      exception: { values: [{ value: 'Public API request failed' }] },
      tags: { job: 'public-leaderboard' },
    });
    expect(events[1].request).toBeUndefined();
    expect(events[1].user).toBeUndefined();
    expect(events[1].breadcrumbs).toBeUndefined();
    expect(events[1].extra).toBeUndefined();
    const serialized = JSON.stringify(envelopes[1]);
    for (const privateValue of [
      'secret-search',
      'private-token',
      'private-session',
      'private-body',
      'private@example.test',
      '203.0.113.7',
      'private-baggage-public-key',
      'private-baggage-user',
      'private-baggage@example.test',
    ]) {
      expect(serialized).not.toContain(privateValue);
    }
  });
});
