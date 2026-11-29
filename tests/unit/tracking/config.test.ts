import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({ systemConfig: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import {
  loadTrackingConfig,
  parseTrackingConfig,
  TrackingConfigError,
} from '../../../src/lib/tracking/config';

describe('tracking config', () => {
  beforeEach(() => vi.resetAllMocks());

  it('uses defaults for missing records', () => {
    expect(parseTrackingConfig([])).toEqual({ rateLimitPerMinute: 30, internalIps: [] });
  });

  it('loads overrides and normalizes internal IPs', async () => {
    database.systemConfig.findMany.mockResolvedValue([
      { key: 'tracking.rate_limit_per_minute', value: 45 },
      { key: 'tracking.internal_ips', value: ['127.0.0.1', '::1', '127.0.0.1'] },
    ]);

    await expect(loadTrackingConfig()).resolves.toEqual({
      rateLimitPerMinute: 45,
      internalIps: ['127.0.0.1', '::1'],
    });
    expect(database.systemConfig.findMany).toHaveBeenCalledWith({
      where: { key: { in: ['tracking.rate_limit_per_minute', 'tracking.internal_ips'] } },
      select: { key: true, value: true },
    });
  });

  it.each([
    { key: 'tracking.rate_limit_per_minute', value: 0 },
    { key: 'tracking.rate_limit_per_minute', value: 301 },
    { key: 'tracking.rate_limit_per_minute', value: 1.5 },
    { key: 'tracking.rate_limit_per_minute', value: '30' },
    { key: 'tracking.internal_ips', value: '127.0.0.1' },
    { key: 'tracking.internal_ips', value: ['not-an-ip'] },
    { key: 'tracking.internal_ips', value: [123] },
  ])('rejects malformed configuration instead of widening it', (record) => {
    expect(() => parseTrackingConfig([record])).toThrow(TrackingConfigError);
  });

  it('ignores unrelated system configuration keys', () => {
    expect(parseTrackingConfig([{ key: 'unrelated', value: 'private-value' }])).toEqual({
      rateLimitPerMinute: 30,
      internalIps: [],
    });
  });
});
