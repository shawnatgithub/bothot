import { describe, expect, it } from 'vitest';
import { shouldFetchInitialBoardData } from '@/components/public/leaderboard/board-initial-fetch';

describe('shouldFetchInitialBoardData', () => {
  it('does not fetch again when initialData becomes null after the mount decision', () => {
    expect(shouldFetchInitialBoardData(true, null, null)).toBe(false);
  });

  it('does not fetch on a first mount with SSR data', () => {
    expect(shouldFetchInitialBoardData(false, {}, null)).toBe(false);
  });

  it('does not fetch on a first mount with an initial error', () => {
    expect(shouldFetchInitialBoardData(false, null, 'service_unavailable')).toBe(false);
  });

  it('fetches on a first mount with neither SSR data nor an initial error', () => {
    expect(shouldFetchInitialBoardData(false, null, null)).toBe(true);
  });
});
