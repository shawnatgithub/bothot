import { describe, expect, it } from 'vitest';
import { buildSnapshotSummary, getPreviewItems } from '@/components/public/home/home-view-model';

describe('home dashboard view model', () => {
  it('uses the full listed total and preserves all four exact risk totals', () => {
    const summary = buildSnapshotSummary({
      snapshotDate: '2026-11-29',
      revision: 4,
      total: 7,
      collapsedRedTotal: 5,
      levelTotals: { green: 3, yellow: 2, gray: 2, red: 5 },
    });

    expect(summary).toEqual({
      snapshotDate: '2026-11-29',
      revision: 4,
      listedTotal: 12,
      levelTotals: { green: 3, yellow: 2, gray: 2, red: 5 },
    });
  });

  it('keeps a valid empty snapshot distinct from unavailable data', () => {
    expect(buildSnapshotSummary({
      snapshotDate: '2026-11-29',
      revision: 1,
      total: 0,
      collapsedRedTotal: 0,
      levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
    })).toEqual({
      snapshotDate: '2026-11-29',
      revision: 1,
      listedTotal: 0,
      levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
    });
    expect(buildSnapshotSummary(null)).toBeNull();
  });

  it('limits previews without recomputing or sorting the returned order', () => {
    const items = [{ botId: 'ninth', rank: 9 }, { botId: 'second', rank: 2 }, { botId: 'first', rank: 1 }];

    expect(getPreviewItems(items, 2)).toEqual([items[0], items[1]]);
    expect(getPreviewItems(null, 2)).toEqual([]);
  });
});
