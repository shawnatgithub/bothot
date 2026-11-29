import { addUtcDays, calendarDaysBetween, isWithinWindow, trendingDecay } from './time';
import type {
  RankingBoardType,
  RankingBotInput,
  RankingCandidate,
  RankingChannel,
  RankingCitationInput,
  RankingInput,
  RankingResult,
  RankingSafetyLevel,
} from './types';

const channels = ['github', 'x'] as const;

export function compareBotIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function nearestRankP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

function multiplier(level: RankingSafetyLevel, input: RankingInput): number {
  return level === 'red' ? 1 : input.params.safetyMultipliers[level];
}

function displayScore(score: number, input: RankingInput): number {
  return Math.min(100, Math.round((100 * score) / input.params.displayDenominator));
}

function authorSets(citations: RankingCitationInput[]) {
  const result = new Map<string, Record<RankingChannel, Set<string>>>();
  for (const citation of citations) {
    const authors = result.get(citation.botId) ?? {
      github: new Set<string>(),
      x: new Set<string>(),
    };
    authors[citation.sourceType].add(citation.citerHandle.toLowerCase());
    result.set(citation.botId, authors);
  }
  return result;
}

export function rankRows(
  rows: RankingCandidate[],
  bots: RankingBotInput[],
  citations: RankingCitationInput[],
): RankingCandidate[] {
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const lastCited = new Map<string, number>();
  for (const citation of citations) {
    lastCited.set(
      citation.botId,
      Math.max(lastCited.get(citation.botId) ?? 0, citation.citedAt.getTime()),
    );
  }
  const sorted = [...rows].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const aLast = lastCited.get(a.botId) ?? 0;
    const bLast = lastCited.get(b.botId) ?? 0;
    if (aLast !== bLast) return bLast - aLast;
    const aCollected = botById.get(a.botId)?.collectedAt.getTime() ?? 0;
    const bCollected = botById.get(b.botId)?.collectedAt.getTime() ?? 0;
    if (aCollected !== bCollected) return aCollected - bCollected;
    return compareBotIds(a.botId, b.botId);
  });
  let rank = 0;
  return sorted.map((row) => ({
    ...row,
    rank: row.safetyLevel === 'red' ? null : ++rank,
  }));
}

export function coldStartRows(input: RankingInput): RankingCandidate[] {
  const sets = authorSets(input.citations);
  const recent = recentCitations(input);
  const recentCounts = citationCounts(recent);
  const p95 = {} as Record<RankingChannel, number | null>;
  for (const channel of channels) {
    const values = input.bots
      .map((bot) => sets.get(bot.id)?.[channel].size ?? 0)
      .filter((count) => count > 0)
      .map((count) => Math.log(1 + count));
    p95[channel] =
      values.length < input.params.smallSampleMinBots
        ? values.length > 0
          ? Math.max(...values)
          : null
        : nearestRankP95(values);
  }

  const rows = input.bots.map((bot) => {
    const authors = sets.get(bot.id);
    let score = 0;
    for (const channel of channels) {
      const count = authors?.[channel].size ?? 0;
      const normalizer = p95[channel];
      if (count > 0 && normalizer && normalizer > 0) {
        score +=
          input.params.weights[channel] *
          Math.min(input.params.channelCap, Math.log(1 + count) / normalizer);
      }
    }
    score *= multiplier(bot.safetyLevel, input);
    return {
      boardType: 'all_time' as const,
      botId: bot.id,
      score,
      displayScore: displayScore(score, input),
      rank: null,
      safetyLevel: bot.safetyLevel,
      rankDelta7d: null,
      newCitations7d: recentCounts.get(bot.id) ?? 0,
    };
  });
  return rankRows(rows, input.bots, input.citations);
}

function recentCitations(input: RankingInput): RankingCitationInput[] {
  const start = addUtcDays(input.snapshotAt, -input.params.rankDeltaDays);
  return input.citations.filter((citation) =>
    isWithinWindow(citation.citedAt, start, input.snapshotAt),
  );
}

function citationCounts(citations: RankingCitationInput[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const citation of citations) {
    counts.set(citation.botId, (counts.get(citation.botId) ?? 0) + 1);
  }
  return counts;
}

function effectiveFirstCitedAt(input: RankingInput): Record<string, Date> {
  const result: Record<string, Date> = {};
  for (const bot of input.bots) {
    let effective = bot.firstCitedAt;
    for (const citation of input.citations) {
      if (citation.botId === bot.id && (!effective || citation.citedAt < effective)) {
        effective = citation.citedAt;
      }
    }
    if (effective) result[bot.id] = effective;
  }
  return result;
}

export function applyRankDeltas(
  rows: RankingCandidate[],
  input: RankingInput,
): RankingCandidate[] {
  if (!input.launchDate) return rows;
  const age = calendarDaysBetween(input.snapshotAt, input.launchDate);
  if (age < input.params.rankDeltaHiddenDays) return rows;
  const previous = new Map(
    input.previousRows.map((row) => [`${row.boardType}:${row.botId}`, row.rank]),
  );
  return rows.map((row) => {
    const previousRank = previous.get(`${row.boardType}:${row.botId}`) ?? null;
    return {
      ...row,
      rankDelta7d:
        previousRank === null || row.rank === null ? null : previousRank - row.rank,
    };
  });
}

function trendingRows(input: RankingInput, formal: boolean): RankingCandidate[] {
  const recent = recentCitations(input);
  const sets = authorSets(recent);
  const counts = citationCounts(recent);
  const decaySums = new Map<string, Record<RankingChannel, number>>();
  for (const citation of recent) {
    const channelSums = decaySums.get(citation.botId) ?? { github: 0, x: 0 };
    channelSums[citation.sourceType] += trendingDecay(
      citation.citedAt,
      input.snapshotAt,
      input.params.trending.decayG,
    );
    decaySums.set(citation.botId, channelSums);
  }

  const rows = input.bots.flatMap((bot) => {
    const authors = sets.get(bot.id);
    const unique = (authors?.github.size ?? 0) + (authors?.x.size ?? 0);
    const threshold = formal
      ? input.params.trending.minUniqueCiters7d
      : input.params.trending.simpleMinUniqueCiters;
    if (unique < threshold) return [];
    let score = 0;
    for (const channel of channels) {
      const value = formal
        ? decaySums.get(bot.id)?.[channel] ?? 0
        : authors?.[channel].size ?? 0;
      score += input.params.weights[channel] * Math.log(1 + value);
    }
    score *= multiplier(bot.safetyLevel, input);
    return [
      {
        boardType: formal ? ('trending' as const) : ('trending_simple' as const),
        botId: bot.id,
        score,
        displayScore: displayScore(score, input),
        rank: null,
        safetyLevel: bot.safetyLevel,
        rankDelta7d: null,
        newCitations7d: counts.get(bot.id) ?? 0,
      },
    ];
  });
  return rankRows(rows, input.bots, recent);
}

export function buildRankingBoards(input: RankingInput): RankingResult {
  const firstCitedAt = effectiveFirstCitedAt(input);
  const allTime = coldStartRows(input);
  const newStart = addUtcDays(input.snapshotAt, -input.params.newBoardWindowDays);
  const newRows = rankRows(
    allTime
      .filter((row) => {
        const first = firstCitedAt[row.botId];
        return first && isWithinWindow(first, newStart, input.snapshotAt);
      })
      .map((row) => ({ ...row, boardType: 'new' as const })),
    input.bots,
    input.citations,
  );

  const botsWithRecent = new Set(recentCitations(input).map((citation) => citation.botId))
    .size;
  const opened = Boolean(
    input.launchDate &&
      calendarDaysBetween(input.snapshotAt, input.launchDate) >=
        input.params.trending.openAfterDays,
  );
  const formal =
    opened &&
    (input.formalTrendingEnabled ||
      botsWithRecent >= input.params.trending.openMinBots7d);
  const trending = formal ? trendingRows(input, true) : [];
  const trendingSimple = opened && !formal ? trendingRows(input, false) : [];
  const trendingMode: RankingResult['trendingMode'] = !opened
    ? 'closed'
    : formal
      ? 'formal'
      : 'simple';

  const boards: Record<RankingBoardType, RankingCandidate[]> = {
    all_time: applyRankDeltas(allTime, input),
    new: applyRankDeltas(newRows, input),
    trending: applyRankDeltas(trending, input),
    trending_simple: applyRankDeltas(trendingSimple, input),
  };
  return { boards, firstCitedAt, trendingMode };
}
