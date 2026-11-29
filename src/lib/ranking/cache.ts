import { revalidateTag } from 'next/cache';

export const RANKINGS_CACHE_TAG = 'rankings';

export function revalidateRankings(): void {
  revalidateTag(RANKINGS_CACHE_TAG, { expire: 0 });
}
