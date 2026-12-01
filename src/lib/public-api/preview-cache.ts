import 'server-only';
import { getRedis } from '@/lib/redis';
import type {
  BoardType,
  LeaderboardItemDTO,
  LeaderboardResponseDTO,
  Locale,
} from '@/types/api-contract';

export const PREVIEW_CACHE_PREFIX = 'home:leaderboard-preview:v1';
export const PREVIEW_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function previewCacheKey(input: {
  board: BoardType;
  locale: Locale;
  pageSize: number;
}): string {
  return `${PREVIEW_CACHE_PREFIX}:${input.board}:${input.locale}:${input.pageSize}`;
}

function isUsableSnapshot(value: unknown): value is LeaderboardResponseDTO {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<LeaderboardResponseDTO>;
  return (
    typeof candidate.snapshotDate === 'string'
    && typeof candidate.revision === 'number'
    && Array.isArray(candidate.items)
  );
}

/** 公开 DTO 不含原文存储键；读写两端各剥一次，防止历史脏值回流到页面。 */
function sanitize(value: LeaderboardResponseDTO): LeaderboardResponseDTO {
  const strip = (items: LeaderboardItemDTO[]): LeaderboardItemDTO[] =>
    items.map((item) => {
      const clone = { ...item } as Record<string, unknown>;
      delete clone.raw_storage_key;
      return clone as unknown as LeaderboardItemDTO;
    });

  return {
    ...value,
    items: strip(value.items),
    collapsedRedItems: strip(value.collapsedRedItems),
  };
}

export async function readPreviewCache(key: string): Promise<LeaderboardResponseDTO | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const value = await redis.get<unknown>(key);
    return isUsableSnapshot(value) ? sanitize(value) : null;
  } catch {
    return null;
  }
}

export async function writePreviewCache(
  key: string,
  data: LeaderboardResponseDTO,
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(key, sanitize(data), { px: PREVIEW_CACHE_TTL_MS });
  } catch {
    // Last-Known-Good 是尽力而为的韧性层，写失败不得影响本次请求。
  }
}
