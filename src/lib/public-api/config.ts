import { prisma } from '@/lib/db';
import { PublicApiError } from './errors';

export interface PublicApiConfig {
  searchRatePerMinute: number;
  voteRatePerMinute: number;
  submissionDailyLimit: number;
  personalizationRatePerMinute: number;
}

const CONFIG_KEYS = [
  'public_api.search_rate_per_minute',
  'public_api.vote_rate_per_minute',
  'public_api.submission_daily_limit',
  'public_api.personalization_rate_per_minute',
] as const;

function readLimit(
  records: readonly { key: string; value: unknown }[],
  key: string,
  defaultValue: number,
  maximum: number,
): number {
  const record = records.find((candidate) => candidate.key === key);
  if (!record) return defaultValue;

  const { value } = record;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw new PublicApiError('service_unavailable', 503);
  }
  return value;
}

export function parsePublicApiConfig(
  records: readonly { key: string; value: unknown }[],
): PublicApiConfig {
  return {
    searchRatePerMinute: readLimit(
      records,
      'public_api.search_rate_per_minute',
      60,
      600,
    ),
    voteRatePerMinute: readLimit(
      records,
      'public_api.vote_rate_per_minute',
      10,
      120,
    ),
    submissionDailyLimit: readLimit(
      records,
      'public_api.submission_daily_limit',
      10,
      100,
    ),
    personalizationRatePerMinute: readLimit(
      records,
      'public_api.personalization_rate_per_minute',
      30,
      120,
    ),
  };
}

export async function loadPublicApiConfig(): Promise<PublicApiConfig> {
  try {
    const records = await prisma.systemConfig.findMany({
      where: { key: { in: [...CONFIG_KEYS] } },
      select: { key: true, value: true },
    });
    return parsePublicApiConfig(records);
  } catch {
    throw new PublicApiError('service_unavailable', 503);
  }
}
