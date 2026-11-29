import type { LeaderboardResponseDTO, SafetyLevelTotals } from '@/types/api-contract';

export interface SnapshotSummary {
  snapshotDate: string;
  revision: number;
  listedTotal: number;
  levelTotals: SafetyLevelTotals;
}

type SnapshotSource = Pick<
  LeaderboardResponseDTO,
  'snapshotDate' | 'revision' | 'total' | 'collapsedRedTotal' | 'levelTotals'
>;

export function buildSnapshotSummary(data: SnapshotSource | null): SnapshotSummary | null {
  if (!data) return null;

  return {
    snapshotDate: data.snapshotDate,
    revision: data.revision,
    listedTotal: data.total + data.collapsedRedTotal,
    levelTotals: { ...data.levelTotals },
  };
}

export function getPreviewItems<T>(items: readonly T[] | null, limit: number): T[] {
  return items?.slice(0, Math.max(0, limit)) ?? [];
}
