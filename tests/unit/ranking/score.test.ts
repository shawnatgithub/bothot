import { describe, expect, it } from 'vitest';
import {
  applyRankDeltas,
  buildRankingBoards,
  coldStartRows,
  nearestRankP95,
} from '../../../src/lib/ranking/score';
import type { RankingInput } from '../../../src/lib/ranking/types';

function inputWithCounts(counts: number[]): RankingInput {
  const bots = counts.map((_, index) => ({
    id: `bot-${index}`,
    collectedAt: new Date('2026-01-01T00:00:00Z'),
    firstCitedAt: new Date('2026-01-01T00:00:00Z'),
    safetyLevel: 'green' as const,
  }));
  const citations = counts.flatMap((count, botIndex) =>
    Array.from({ length: count }, (_, authorIndex) => ({
      botId: `bot-${botIndex}`,
      sourceType: 'github' as const,
      citerHandle: `author-${authorIndex}`,
      citedAt: new Date('2026-11-23T00:00:00Z'),
    })),
  );
  return {
    snapshotAt: new Date('2026-11-24T00:00:00Z'),
    bots,
    citations,
    params: {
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
    },
    paramsVersion: 'v1',
    launchDate: new Date('2026-11-24T00:00:00Z'),
    formalTrendingEnabled: false,
    previousRows: [],
  };
}

describe('ColdStart scoring', () => {
  it('uses nearest-rank P95 at 20 samples', () => {
    expect(nearestRankP95(Array.from({ length: 20 }, (_, index) => index + 1))).toBe(19);
    expect(nearestRankP95([])).toBeNull();
  });

  it('uses channel maximum below 20 bots and P95 at 20 bots', () => {
    const small = coldStartRows(inputWithCounts([...Array(18).fill(1), 100]));
    expect(small.find((row) => row.botId === 'bot-18')?.score).toBeCloseTo(0.45);
    expect(small.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(
      (0.45 * Math.log(2)) / Math.log(101),
    );

    const full = coldStartRows(inputWithCounts([...Array(19).fill(1), 100]));
    expect(full.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(0.45);
  });

  it('keeps zero-citation bots at zero score', () => {
    const rows = coldStartRows(inputWithCounts([0, 0]));
    expect(rows.map((row) => row.score)).toEqual([0, 0]);
    expect(rows.map((row) => row.rank)).toEqual([1, 2]);
  });

  it('applies safety multipliers and leaves red unranked', () => {
    const input = inputWithCounts([3, 3, 3, 3]);
    input.bots[0].safetyLevel = 'gray';
    input.bots[1].safetyLevel = 'red';
    const rows = coldStartRows(input);
    expect(rows.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(0.36);
    expect(rows.find((row) => row.botId === 'bot-1')?.rank).toBeNull();
    expect(rows.filter((row) => row.rank !== null).map((row) => row.rank)).toEqual([1, 2, 3]);
  });

  it('deduplicates author handles case-insensitively within each channel', () => {
    const input = inputWithCounts([2, 1, 2]);
    input.citations = [
      { botId: 'bot-0', sourceType: 'github', citerHandle: 'Alice', citedAt: new Date('2026-11-23') },
      { botId: 'bot-0', sourceType: 'github', citerHandle: 'alice', citedAt: new Date('2026-11-23') },
      { botId: 'bot-1', sourceType: 'github', citerHandle: 'Bob', citedAt: new Date('2026-11-23') },
      { botId: 'bot-2', sourceType: 'github', citerHandle: 'Carol', citedAt: new Date('2026-11-23') },
      { botId: 'bot-2', sourceType: 'github', citerHandle: 'Dave', citedAt: new Date('2026-11-23') },
    ];
    const rows = coldStartRows(input);
    expect(rows.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(
      rows.find((row) => row.botId === 'bot-1')?.score ?? -1,
    );
  });

  it('counts the same author independently in GitHub and X channels', () => {
    const input = inputWithCounts([1]);
    input.citations.push({
      botId: 'bot-0',
      sourceType: 'x',
      citerHandle: 'AUTHOR-0',
      citedAt: new Date('2026-11-23T12:00:00Z'),
    });
    expect(coldStartRows(input)[0].score).toBeCloseTo(0.8);
  });

  it('orders ties by latest citation, collection time, then bot id', () => {
    const input = inputWithCounts([1, 1, 1]);
    input.citations = [
      { botId: 'bot-0', sourceType: 'github', citerHandle: 'a', citedAt: new Date('2026-11-22') },
      { botId: 'bot-1', sourceType: 'github', citerHandle: 'b', citedAt: new Date('2026-11-23') },
      { botId: 'bot-2', sourceType: 'github', citerHandle: 'c', citedAt: new Date('2026-11-23') },
    ];
    input.bots[0].collectedAt = new Date('2026-01-03');
    input.bots[1].collectedAt = new Date('2026-01-01');
    input.bots[2].collectedAt = new Date('2026-01-01');

    expect(coldStartRows(input).map((row) => row.botId)).toEqual([
      'bot-1',
      'bot-2',
      'bot-0',
    ]);
  });

  it('uses locale-independent code-unit ordering for the final tie-break', () => {
    const input = inputWithCounts([0, 0]);
    input.bots[0].id = 'a';
    input.bots[1].id = 'B';

    expect(coldStartRows(input).map((row) => row.botId)).toEqual(['B', 'a']);
  });
});

describe('ranking boards', () => {
  it('builds the new board with inclusive 30-day boundaries', () => {
    const input = inputWithCounts([1, 1, 1]);
    input.bots[0].firstCitedAt = new Date('2026-10-25T00:00:00Z');
    input.bots[1].firstCitedAt = new Date('2026-10-24T23:59:59Z');
    input.bots[2].firstCitedAt = null;

    const result = buildRankingBoards(input);
    expect(result.boards.new.map((row) => row.botId)).toEqual(['bot-0', 'bot-2']);
    expect(result.firstCitedAt['bot-2']).toEqual(new Date('2026-11-23T00:00:00Z'));
  });

  it('calibrates firstCitedAt to the earliest eligible citation without moving it later', () => {
    const input = inputWithCounts([1, 1]);
    input.bots[0].firstCitedAt = new Date('2026-01-01');
    input.bots[1].firstCitedAt = null;
    input.citations[1].citedAt = new Date('2026-10-01');

    const result = buildRankingBoards(input);
    expect(result.firstCitedAt['bot-0']).toEqual(new Date('2026-01-01'));
    expect(result.firstCitedAt['bot-1']).toEqual(new Date('2026-10-01'));
  });

  it('opens formal Trending on day 15 and uses simplified fallback below the threshold', () => {
    const formalInput = inputWithCounts(Array(10).fill(3));
    formalInput.launchDate = new Date('2026-11-10T00:00:00Z');
    expect(buildRankingBoards(formalInput).boards.trending).toHaveLength(10);
    expect(buildRankingBoards(formalInput).boards.trending_simple).toHaveLength(0);

    const simpleInput = inputWithCounts(Array(3).fill(3));
    simpleInput.launchDate = new Date('2026-11-10T00:00:00Z');
    expect(buildRankingBoards(simpleInput).boards.trending).toHaveLength(0);
    expect(buildRankingBoards(simpleInput).boards.trending_simple).toHaveLength(3);

    const earlyInput = inputWithCounts(Array(10).fill(3));
    earlyInput.launchDate = new Date('2026-11-11T00:00:00Z');
    expect(buildRankingBoards(earlyInput).boards.trending).toHaveLength(0);
    expect(buildRankingBoards(earlyInput).boards.trending_simple).toHaveLength(0);
  });

  it('applies per-channel decay to formal Trending scores', () => {
    const input = inputWithCounts([3]);
    input.launchDate = new Date('2026-11-10T00:00:00Z');
    input.formalTrendingEnabled = true;
    input.citations = [
      {
        botId: 'bot-0',
        sourceType: 'github',
        citerHandle: 'alice',
        citedAt: new Date('2026-11-24T00:00:00Z'),
      },
      {
        botId: 'bot-0',
        sourceType: 'github',
        citerHandle: 'bob',
        citedAt: new Date('2026-11-22T00:00:00Z'),
      },
      {
        botId: 'bot-0',
        sourceType: 'github',
        citerHandle: 'carol',
        citedAt: new Date('2026-11-19T00:00:00Z'),
      },
      {
        botId: 'bot-0',
        sourceType: 'x',
        citerHandle: 'alice',
        citedAt: new Date('2026-11-24T00:00:00Z'),
      },
    ];

    const row = buildRankingBoards(input).boards.trending[0];
    expect(row.score).toBeCloseTo(
      0.45 * Math.log(1 + 1 + 0.5 ** 1.8 + (2 / 7) ** 1.8) + 0.35 * Math.log(2),
    );
    expect(row.newCitations7d).toBe(4);
  });

  it('uses unique channel-author pairs for Trending eligibility', () => {
    const input = inputWithCounts([3]);
    input.launchDate = new Date('2026-11-10T00:00:00Z');
    input.formalTrendingEnabled = true;
    input.citations = Array.from({ length: 3 }, () => ({
      botId: 'bot-0',
      sourceType: 'github' as const,
      citerHandle: 'Alice',
      citedAt: new Date('2026-11-23T00:00:00Z'),
    }));

    expect(buildRankingBoards(input).boards.trending).toHaveLength(0);
  });

  it('scores a missing formal Trending channel as zero', () => {
    const input = inputWithCounts([3]);
    input.launchDate = new Date('2026-11-10T00:00:00Z');
    input.formalTrendingEnabled = true;

    const row = buildRankingBoards(input).boards.trending[0];
    expect(row.score).toBeCloseTo(0.45 * Math.log(1 + 3 * (2 / 3) ** 1.8));
  });

  it('keeps simplified Trending active after formal mode was enabled', () => {
    const input = inputWithCounts([3]);
    input.launchDate = new Date('2026-11-10T00:00:00Z');
    input.formalTrendingEnabled = true;
    input.citations = [];

    expect(buildRankingBoards(input).boards.trending).toHaveLength(0);
    expect(buildRankingBoards(input).boards.trending_simple).toHaveLength(0);
  });

  it('shows rank deltas on day 8 and hides them through day 7', () => {
    const input = inputWithCounts([3]);
    input.bots[0].firstCitedAt = new Date('2026-11-23T00:00:00Z');
    input.previousRows = [
      { boardType: 'all_time', botId: 'bot-0', rank: 4 },
      { boardType: 'new', botId: 'bot-0', rank: 8 },
    ];

    input.launchDate = new Date('2026-11-18T00:00:00Z');
    expect(buildRankingBoards(input).boards.all_time[0].rankDelta7d).toBeNull();

    input.launchDate = new Date('2026-11-17T00:00:00Z');
    const result = buildRankingBoards(input);
    expect(result.boards.all_time[0].rankDelta7d).toBe(3);
    expect(result.boards.new[0].rankDelta7d).toBe(7);
    expect(result.boards.all_time[0].newCitations7d).toBe(3);
  });

  it('leaves rank deltas empty when the launch date is unknown', () => {
    const input = inputWithCounts([1]);
    input.launchDate = null;
    input.previousRows = [{ boardType: 'all_time', botId: 'bot-0', rank: 2 }];

    expect(buildRankingBoards(input).boards.all_time[0].rankDelta7d).toBeNull();
  });

  it('leaves deltas empty for missing or unranked previous entries', () => {
    const input = inputWithCounts([1]);
    input.launchDate = new Date('2026-11-16T00:00:00Z');
    input.previousRows = [{ boardType: 'new', botId: 'bot-0', rank: 2 }];
    const rows = buildRankingBoards(input).boards.all_time;
    expect(applyRankDeltas(rows, input)[0].rankDelta7d).toBeNull();

    input.previousRows = [{ boardType: 'all_time', botId: 'bot-0', rank: null }];
    expect(applyRankDeltas(rows, input)[0].rankDelta7d).toBeNull();

    input.bots[0].safetyLevel = 'red';
    input.previousRows = [{ boardType: 'all_time', botId: 'bot-0', rank: 2 }];
    expect(applyRankDeltas(coldStartRows(input), input)[0].rankDelta7d).toBeNull();
  });
});
