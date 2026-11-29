import { RANKINGS_CACHE_TAG } from '@/lib/ranking/cache';

export function publicCacheOptions(extraTags: readonly string[] = []) {
  return { revalidate: 300, tags: [RANKINGS_CACHE_TAG, ...extraTags] };
}
