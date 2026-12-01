import 'server-only';
import { prisma } from '@/lib/db';
import { utcDateKey } from './localization';
import type { LeaderboardQuery, LeaderboardResponseDTO } from '@/types/api-contract';
import { capturePublicApiError } from './http';
import { getLeaderboard } from './leaderboard';
import { previewCacheKey, readPreviewCache, writePreviewCache } from './preview-cache';

/** 首页首屏预算：超过即改用 Last-Known-Good，避免整页卡在骨架上。 */
export const PREVIEW_TIMEOUT_MS = 2_500;

export interface LeaderboardPreviewResult {
  data: LeaderboardResponseDTO | null;
  unavailable: boolean;
  stale: boolean;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview timeout')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function latestHistoricalInstant(now: Date): Promise<Date | null> {
  try {
    const revision = await prisma.snapshotRevision.findFirst({
      where: { snapshotDate: { lt: new Date(`${utcDateKey(now)}T00:00:00.000Z`) } },
      orderBy: { snapshotDate: 'desc' },
      select: { snapshotDate: true },
    });
    if (!revision) return null;
    return new Date(`${utcDateKey(revision.snapshotDate)}T00:00:00.000Z`);
  } catch {
    return null;
  }
}

export async function getLeaderboardPreview(
  query: LeaderboardQuery,
  now = new Date(),
): Promise<LeaderboardPreviewResult> {
  const key = previewCacheKey({
    board: query.board,
    locale: query.locale,
    pageSize: query.pageSize,
  });

  try {
    const data = await withTimeout(
      getLeaderboard({ query, userId: null }),
      PREVIEW_TIMEOUT_MS,
    );
    await writePreviewCache(key, data);
    return { data, unavailable: false, stale: false };
  } catch {
    capturePublicApiError(`home-preview-${query.board}`);
  }

  const cached = await readPreviewCache(key);
  if (cached) return { data: cached, unavailable: false, stale: true };

  const historical = await latestHistoricalInstant(now);
  if (historical) {
    try {
      const data = await getLeaderboard({ query, userId: null, now: historical });
      await writePreviewCache(key, data);
      return { data, unavailable: false, stale: true };
    } catch {
      capturePublicApiError(`home-preview-history-${query.board}`);
    }
  }

  return { data: null, unavailable: true, stale: false };
}
