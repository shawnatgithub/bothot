import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ revalidateTag: vi.fn() }));
vi.mock('next/cache', () => boundary);

import { RANKINGS_CACHE_TAG, revalidateRankings } from '../../../src/lib/ranking/cache';

describe('ranking cache', () => {
  beforeEach(() => vi.clearAllMocks());

  it('invalidates immediately with the shared tag', () => {
    revalidateRankings();

    expect(RANKINGS_CACHE_TAG).toBe('rankings');
    expect(boundary.revalidateTag).toHaveBeenCalledWith('rankings', { expire: 0 });
  });
});
