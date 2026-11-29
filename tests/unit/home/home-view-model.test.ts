import { describe, expect, it } from 'vitest';
import { getPreviewItems } from '@/components/public/home/home-view-model';

describe('home dashboard view model', () => {
  it('limits previews without recomputing or sorting the returned order', () => {
    const items = [{ botId: 'ninth', rank: 9 }, { botId: 'second', rank: 2 }, { botId: 'first', rank: 1 }];

    expect(getPreviewItems(items, 2)).toEqual([items[0], items[1]]);
    expect(getPreviewItems(null, 2)).toEqual([]);
  });
});
