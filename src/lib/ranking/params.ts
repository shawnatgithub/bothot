import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { RankingParams } from './types';

const positive = z.number().finite().positive();
const nonNegativeInteger = z.number().int().nonnegative();

const schema = z.object({
  weights: z.object({
    w_github: positive,
    w_x: positive,
    w_blog_reddit: positive,
  }),
  channel_cap: positive.max(1),
  safety_multipliers: z.object({
    green: z.literal(1),
    yellow: z.literal(1),
    gray: z.literal(0.8),
  }),
  display_denominator_phase1: positive,
  small_sample_min_bots: z.number().int().positive(),
  new_board_window_days: nonNegativeInteger,
  rank_delta_days: nonNegativeInteger,
  rank_delta_hidden_days: nonNegativeInteger,
  trending: z.object({
    decay_g: positive,
    min_unique_citers_7d: z.number().int().positive(),
    open_after_days: nonNegativeInteger,
    open_min_bots_7d: z.number().int().positive(),
    simple_min_unique_citers: z.number().int().positive(),
  }),
  same_score_tiebreak: z.literal('recent_citation_then_collected_at'),
});

export function parseRankingParams(value: unknown): RankingParams {
  const parsed = schema.parse(value);
  return {
    weights: { github: parsed.weights.w_github, x: parsed.weights.w_x },
    channelCap: parsed.channel_cap,
    safetyMultipliers: parsed.safety_multipliers,
    displayDenominator: parsed.display_denominator_phase1,
    smallSampleMinBots: parsed.small_sample_min_bots,
    newBoardWindowDays: parsed.new_board_window_days,
    rankDeltaDays: parsed.rank_delta_days,
    rankDeltaHiddenDays: parsed.rank_delta_hidden_days,
    trending: {
      decayG: parsed.trending.decay_g,
      minUniqueCiters7d: parsed.trending.min_unique_citers_7d,
      openAfterDays: parsed.trending.open_after_days,
      openMinBots7d: parsed.trending.open_min_bots_7d,
      simpleMinUniqueCiters: parsed.trending.simple_min_unique_citers,
    },
  };
}

export async function loadRankingParams(
  client: Prisma.TransactionClient,
  snapshotAt: Date,
): Promise<{ version: string; params: RankingParams }> {
  const row = await client.rankingParam.findFirst({
    where: { effectiveFrom: { lte: snapshotAt } },
    orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    select: { version: true, params: true },
  });
  if (!row) throw new Error('No effective ranking params');
  return { version: row.version, params: parseRankingParams(row.params) };
}
