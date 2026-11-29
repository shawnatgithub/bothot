import type { LeaderboardItemDTO, LeaderboardResponseDTO } from '@/types/api-contract';

export interface SquareViewModel {
  items: LeaderboardItemDTO[];
  highRiskItems: LeaderboardItemDTO[];
  normalTotal: number | null;
  highRiskTotal: number | null;
  total: number | null;
  hasMore: boolean;
  empty: boolean;
}

function publicCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

export function buildSquareViewModel(data: LeaderboardResponseDTO | null): SquareViewModel {
  if (!data) {
    return {
      items: [],
      highRiskItems: [],
      normalTotal: null,
      highRiskTotal: null,
      total: null,
      hasMore: false,
      empty: false,
    };
  }

  const normalTotal = publicCount(data.total);
  const highRiskTotal = publicCount(data.collapsedRedTotal);
  const suppliedItems = Array.isArray(data.items) ? data.items : [];
  const suppliedRedItems = Array.isArray(data.collapsedRedItems) ? data.collapsedRedItems : [];
  const items = suppliedItems.filter((item) => item.safetyLevel !== 'red');
  const seenRed = new Set<string>();
  const highRiskItems: LeaderboardItemDTO[] = [];

  for (const item of [...suppliedItems, ...suppliedRedItems]) {
    if (item.safetyLevel !== 'red' || seenRed.has(item.botId)) continue;
    seenRed.add(item.botId);
    highRiskItems.push(item.rank === null ? item : { ...item, rank: null });
  }

  return {
    items,
    highRiskItems,
    normalTotal,
    highRiskTotal,
    total: normalTotal !== null && highRiskTotal !== null ? normalTotal + highRiskTotal : null,
    hasMore: data.hasMore === true || data.collapsedRedHasMore === true,
    empty: normalTotal === 0
      && highRiskTotal === 0
      && suppliedItems.length === 0
      && suppliedRedItems.length === 0,
  };
}
