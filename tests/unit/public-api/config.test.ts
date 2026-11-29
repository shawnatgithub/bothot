import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({ systemConfig: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { loadPublicApiConfig, parsePublicApiConfig } from '@/lib/public-api/config';

function captureThrown(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  throw new Error('Expected operation to throw');
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('parsePublicApiConfig', () => {
  it('uses documented defaults for missing records', () => {
    expect(parsePublicApiConfig([])).toEqual({
      searchRatePerMinute: 60,
      voteRatePerMinute: 10,
      personalizationRatePerMinute: 30,
      submissionDailyLimit: 10,
    });
  });

  it('loads only recognized overrides', () => {
    expect(
      parsePublicApiConfig([
        { key: 'public_api.search_rate_per_minute', value: 45 },
        { key: 'public_api.vote_rate_per_minute', value: 20 },
        { key: 'public_api.personalization_rate_per_minute', value: 45 },
        { key: 'public_api.submission_daily_limit', value: 25 },
        { key: 'unrelated', value: 'private-value' },
      ]),
    ).toEqual({
      searchRatePerMinute: 45,
      voteRatePerMinute: 20,
      personalizationRatePerMinute: 45,
      submissionDailyLimit: 25,
    });
  });

  it.each([
    ['public_api.search_rate_per_minute', 1, 600, 'searchRatePerMinute'],
    ['public_api.vote_rate_per_minute', 1, 120, 'voteRatePerMinute'],
    ['public_api.personalization_rate_per_minute', 1, 120, 'personalizationRatePerMinute'],
    ['public_api.submission_daily_limit', 1, 100, 'submissionDailyLimit'],
  ] as const)('accepts inclusive boundaries for %s', (key, minimum, maximum, field) => {
    expect(parsePublicApiConfig([{ key, value: minimum }])[field]).toBe(minimum);
    expect(parsePublicApiConfig([{ key, value: maximum }])[field]).toBe(maximum);
  });

  it.each([
    ['public_api.search_rate_per_minute', 0],
    ['public_api.search_rate_per_minute', 601],
    ['public_api.vote_rate_per_minute', 0],
    ['public_api.vote_rate_per_minute', 121],
    ['public_api.personalization_rate_per_minute', 0],
    ['public_api.personalization_rate_per_minute', 121],
    ['public_api.personalization_rate_per_minute', 2.5],
    ['public_api.personalization_rate_per_minute', '30'],
    ['public_api.submission_daily_limit', 0],
    ['public_api.submission_daily_limit', 101],
    ['public_api.search_rate_per_minute', 1.5],
    ['public_api.vote_rate_per_minute', '10'],
    ['public_api.submission_daily_limit', null],
  ] as const)('rejects invalid configuration %s=%j as unavailable', (key, value) => {
    expect(captureThrown(() => parsePublicApiConfig([{ key, value }]))).toMatchObject({
      code: 'service_unavailable',
      status: 503,
    });
  });
});

describe('loadPublicApiConfig', () => {
  it('queries only public API configuration keys and parses their values', async () => {
    database.systemConfig.findMany.mockResolvedValue([
      { key: 'public_api.vote_rate_per_minute', value: 12 },
    ]);

    await expect(loadPublicApiConfig()).resolves.toEqual({
      searchRatePerMinute: 60,
      voteRatePerMinute: 12,
      personalizationRatePerMinute: 30,
      submissionDailyLimit: 10,
    });
    expect(database.systemConfig.findMany).toHaveBeenCalledWith({
      where: {
        key: {
          in: [
            'public_api.search_rate_per_minute',
            'public_api.vote_rate_per_minute',
            'public_api.submission_daily_limit',
            'public_api.personalization_rate_per_minute',
          ],
        },
      },
      select: { key: true, value: true },
    });
  });

  it('fails closed without exposing database details when configuration cannot load', async () => {
    database.systemConfig.findMany.mockRejectedValue(new Error('private database detail'));

    await expect(loadPublicApiConfig()).rejects.toMatchObject({
      code: 'service_unavailable',
      status: 503,
      message: 'Service unavailable',
    });
  });
});
