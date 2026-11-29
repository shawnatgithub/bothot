import { prisma } from '@/lib/db';
import { normalizeIp } from './privacy';
import type { TrackingConfig } from './types';

const RATE_KEY = 'tracking.rate_limit_per_minute';
const INTERNAL_IPS_KEY = 'tracking.internal_ips';

export class TrackingConfigError extends Error {}

export function parseTrackingConfig(
  records: { key: string; value: unknown }[],
): TrackingConfig {
  let rateLimitPerMinute = 30;
  let internalIps: string[] = [];

  for (const record of records) {
    if (record.key === RATE_KEY) {
      if (
        typeof record.value !== 'number' ||
        !Number.isInteger(record.value) ||
        record.value < 1 ||
        record.value > 300
      ) {
        throw new TrackingConfigError('Invalid tracking rate limit');
      }
      rateLimitPerMinute = record.value;
    }

    if (record.key === INTERNAL_IPS_KEY) {
      if (
        !Array.isArray(record.value) ||
        record.value.some((value) => typeof value !== 'string')
      ) {
        throw new TrackingConfigError('Invalid internal IP configuration');
      }
      const normalized = record.value.map((value: string) => normalizeIp(value));
      if (normalized.some((ip): ip is null => ip === null)) {
        throw new TrackingConfigError('Invalid internal IP address');
      }
      internalIps = [...new Set(normalized as string[])];
    }
  }

  return { rateLimitPerMinute, internalIps };
}

export async function loadTrackingConfig(): Promise<TrackingConfig> {
  const records = await prisma.systemConfig.findMany({
    where: { key: { in: [RATE_KEY, INTERNAL_IPS_KEY] } },
    select: { key: true, value: true },
  });
  return parseTrackingConfig(records);
}
