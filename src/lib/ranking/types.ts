export type RankingChannel = 'github' | 'x';
export type RankingSafetyLevel = 'green' | 'yellow' | 'gray' | 'red';
export type RankingBoardType = 'all_time' | 'new' | 'trending' | 'trending_simple';
export type RankingTriggerType = 'archived' | 'taken_down' | 'escalated';

export interface RankingParams {
  weights: Record<RankingChannel, number>;
  channelCap: number;
  safetyMultipliers: Record<'green' | 'yellow' | 'gray', number>;
  displayDenominator: number;
  smallSampleMinBots: number;
  newBoardWindowDays: number;
  rankDeltaDays: number;
  rankDeltaHiddenDays: number;
  trending: {
    decayG: number;
    minUniqueCiters7d: number;
    openAfterDays: number;
    openMinBots7d: number;
    simpleMinUniqueCiters: number;
  };
}

export interface RankingBotInput {
  id: string;
  collectedAt: Date;
  firstCitedAt: Date | null;
  safetyLevel: RankingSafetyLevel;
}

export interface RankingCitationInput {
  botId: string;
  sourceType: RankingChannel;
  citerHandle: string;
  citedAt: Date;
}

export interface RankingPreviousRow {
  boardType: RankingBoardType;
  botId: string;
  rank: number | null;
}

export interface RankingInput {
  snapshotAt: Date;
  bots: RankingBotInput[];
  citations: RankingCitationInput[];
  params: RankingParams;
  paramsVersion: string;
  launchDate: Date | null;
  formalTrendingEnabled: boolean;
  previousRows: RankingPreviousRow[];
}

export interface RankingCandidate {
  boardType: RankingBoardType;
  botId: string;
  score: number;
  displayScore: number;
  rank: number | null;
  safetyLevel: RankingSafetyLevel;
  rankDelta7d: number | null;
  newCitations7d: number;
}

export interface RankingResult {
  boards: Record<RankingBoardType, RankingCandidate[]>;
  firstCitedAt: Record<string, Date>;
  trendingMode: 'closed' | 'simple' | 'formal';
}
