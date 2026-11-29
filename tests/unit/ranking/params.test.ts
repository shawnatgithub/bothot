import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../src/generated/prisma/client';
import { loadRankingParams, parseRankingParams } from '../../../src/lib/ranking/params';

const expected = {
  weights: { github: 0.45, x: 0.35 },
  channelCap: 1,
  safetyMultipliers: { green: 1, yellow: 1, gray: 0.8 },
  displayDenominator: 0.8,
  smallSampleMinBots: 20,
  newBoardWindowDays: 30,
  rankDeltaDays: 7,
  rankDeltaHiddenDays: 7,
  trending: {
    decayG: 1.8,
    minUniqueCiters7d: 3,
    openAfterDays: 14,
    openMinBots7d: 10,
    simpleMinUniqueCiters: 1,
  },
};

const stored = {
  weights: { w_github: 0.45, w_x: 0.35, w_blog_reddit: 0.2 },
  channel_cap: 1,
  safety_multipliers: { green: 1, yellow: 1, gray: 0.8 },
  display_denominator_phase1: 0.8,
  small_sample_min_bots: 20,
  new_board_window_days: 30,
  rank_delta_days: 7,
  rank_delta_hidden_days: 7,
  trending: {
    decay_g: 1.8,
    min_unique_citers_7d: 3,
    open_after_days: 14,
    open_min_bots_7d: 10,
    simple_min_unique_citers: 1,
  },
  same_score_tiebreak: 'recent_citation_then_collected_at',
};

describe('ranking params', () => {
  it('maps stored snake_case values to the pure contract', () => {
    expect(parseRankingParams(stored)).toEqual(expected);
  });

  it('rejects missing or unsafe values', () => {
    expect(() => parseRankingParams({ ...stored, channel_cap: 0 })).toThrow();
    expect(() => parseRankingParams({ ...stored, weights: { w_github: 0.45 } })).toThrow();
    expect(() =>
      parseRankingParams({
        ...stored,
        same_score_tiebreak: 'recent_citation_then_collected_at'.replace('recent', 'old'),
      }),
    ).toThrow();
  });

  it('rejects parameter versions that violate safety and channel invariants', () => {
    expect(() => parseRankingParams({ ...stored, channel_cap: 1.01 })).toThrow();
    expect(() =>
      parseRankingParams({
        ...stored,
        safety_multipliers: { ...stored.safety_multipliers, green: 1.1 },
      }),
    ).toThrow();
    expect(() =>
      parseRankingParams({
        ...stored,
        safety_multipliers: { ...stored.safety_multipliers, yellow: 0.9 },
      }),
    ).toThrow();
    expect(() =>
      parseRankingParams({
        ...stored,
        safety_multipliers: { ...stored.safety_multipliers, gray: 0.7 },
      }),
    ).toThrow();
  });

  it('loads the latest effective version and fails closed when absent', async () => {
    const findFirst = vi.fn().mockResolvedValue({ version: 'v1', params: stored });
    const client = { rankingParam: { findFirst } } as unknown as Prisma.TransactionClient;
    const now = new Date('2026-11-24T00:00:00Z');

    await expect(loadRankingParams(client, now)).resolves.toEqual({
      version: 'v1',
      params: expected,
    });
    expect(findFirst).toHaveBeenCalledWith({
      where: { effectiveFrom: { lte: now } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
      select: { version: true, params: true },
    });

    findFirst.mockResolvedValue(null);
    await expect(loadRankingParams(client, now)).rejects.toThrow(/ranking params/i);
  });
});
