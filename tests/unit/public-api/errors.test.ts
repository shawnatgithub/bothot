import { describe, expect, it } from 'vitest';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import type { PublicApiErrorCode } from '@/lib/public-api/errors';

describe('PublicApiError', () => {
  it('carries the public code, HTTP status, and allowlisted details', () => {
    const error = new PublicApiError('conflict', 409, {
      appealId: 'appeal-1',
      cooldownUntil: '2026-12-25T00:00:00.000Z',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: 'PublicApiError',
      code: 'conflict',
      status: 409,
      details: {
        appealId: 'appeal-1',
        cooldownUntil: '2026-12-25T00:00:00.000Z',
      },
    });
    expect(error.message).toBe('Conflict');
  });
});

describe('toErrorResponse', () => {
  it.each<[PublicApiErrorCode, number]>([
    ['invalid_request', 400],
    ['unauthenticated', 401],
    ['forbidden', 403],
    ['not_found', 404],
    ['conflict', 409],
    ['not_appealable', 422],
    ['invalid_rule', 422],
    ['manual_verification_required', 422],
    ['rate_limited', 429],
    ['snapshot_unavailable', 503],
    ['service_unavailable', 503],
    ['internal_error', 500],
  ])('maps %s to a no-store %i response', async (code, status) => {
    const response = toErrorResponse(new PublicApiError(code, status));

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: { code, message: expect.any(String) },
    });
  });

  it('returns allowlisted conflict details without extra fields', async () => {
    const error = new PublicApiError('conflict', 409, {
      appealId: 'appeal-1',
      rawStorageKey: 'raw/private-configuration',
    } as never);
    Object.assign(error, { requestBody: 'private', ip: '203.0.113.7' });

    const response = toErrorResponse(error);

    expect(await response.json()).toEqual({
      error: { code: 'conflict', message: 'Conflict', details: { appealId: 'appeal-1' } },
    });
  });

  it('uses the fixed public message even if an error message is mutated', async () => {
    const error = new PublicApiError('invalid_request', 400);
    error.message = 'private database detail';

    const response = toErrorResponse(error);

    expect(await response.json()).toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
  });

  it('serializes only string values from the details allowlist', async () => {
    const error = new PublicApiError('conflict', 409, {
      appealId: { private: 'value' },
      cooldownUntil: '2026-12-25T00:00:00.000Z',
    } as never);

    const response = toErrorResponse(error);

    expect(await response.json()).toEqual({
      error: {
        code: 'conflict',
        message: 'Conflict',
        details: { cooldownUntil: '2026-12-25T00:00:00.000Z' },
      },
    });
  });

  it.each([
    new Error('database password=private-detail'),
    'raw/private-configuration',
    { rawStorageKey: 'raw/private-configuration' },
  ])('sanitizes unknown failures without exposing private details', async (failure) => {
    const response = toErrorResponse(failure);

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(JSON.stringify(body)).not.toContain('private');
  });
});
