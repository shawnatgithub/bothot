import { describe, expect, it } from 'vitest';
import type { LeaderboardItemDTO, LeaderboardResponseDTO } from '@/types/api-contract';
import {
  boardDataReducer,
  initialBoardDataState,
  isSameBoardSnapshot,
  maskBoardDataForIdentity,
} from '@/components/public/leaderboard/board-state';

const QUERY_KEY = 'board=all_time&locale=en&q=current&page=2';
const OLD_QUERY_KEY = 'board=all_time&locale=en&q=old&page=1';

function item(botId: string, rank: number | null, userUpvoted = false): LeaderboardItemDTO {
  return {
    botId,
    slug: botId,
    name: botId,
    officialUrl: `https://x.ai/bot/${botId}`,
    summary: `${botId} summary`,
    isSummaryMachineTranslated: false,
    rank,
    rankDelta7d: null,
    isNew: false,
    displayScore: rank === null ? 10 : 100 - rank,
    safetyLevel: rank === null ? 'red' : 'green',
    subTags: [],
    connectors: [],
    githubCitations: 0,
    xCitations: 0,
    rawUpvotes: 0,
    userUpvoted,
    userBookmarked: false,
    userInstalled: false,
  };
}

function response(overrides: Partial<LeaderboardResponseDTO> = {}): LeaderboardResponseDTO {
  return {
    snapshotDate: '2026-11-25',
    revision: 2,
    updatedAtUtc: '2026-11-25T11:30:00.000Z',
    boardType: 'all_time',
    trendingMode: 'closed',
    xDataCutoffDate: null,
    items: [item('bot-1', 1)],
    collapsedRedItems: [item('red-1', null)],
    total: 1,
    hasMore: false,
    collapsedRedTotal: 1,
    collapsedRedHasMore: false,
    collapsedRedPage: 1,
    ...overrides,
  };
}

describe('boardDataReducer', () => {
  it('represents a server-rendered first-load error without a pending or stale state', () => {
    expect(initialBoardDataState(null, 'snapshot_unavailable', QUERY_KEY)).toEqual({
      data: null,
      pending: false,
      personalizationPending: false,
      error: 'snapshot_unavailable',
      personalizationError: null,
      stale: false,
      retryMode: 'replace',
      queryKey: QUERY_KEY,
      publicRequestId: 0,
      personalizationRequestId: 0,
      redLoadedCount: 0,
    });
  });

  it('marks retained initial data stale when an initial error is supplied', () => {
    expect(initialBoardDataState(response(), 'network', QUERY_KEY)).toMatchObject({
      pending: false,
      error: 'network',
      stale: true,
      redLoadedCount: 1,
    });
  });

  it('sanitizes retained personal fields and resets red expansion when a replacement starts', () => {
    const retained = response({
      items: [{
        ...item('bot-1', 1),
        userUpvoted: true,
        userBookmarked: true,
        userInstalled: true,
      }],
      collapsedRedItems: [
        { ...item('red-1', null), userUpvoted: true, userBookmarked: true, userInstalled: true },
        { ...item('red-2', null), userUpvoted: true, userBookmarked: true, userInstalled: true },
        { ...item('red-3', null), userUpvoted: true, userBookmarked: true, userInstalled: true },
      ],
      collapsedRedTotal: 3,
      collapsedRedHasMore: false,
    });
    const initial = initialBoardDataState(retained, null, QUERY_KEY, 2);
    const result = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 2,
    });

    expect(result.data).not.toBe(retained);
    expect(result.data?.items[0]).toMatchObject({
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
    });
    expect(result.data?.collapsedRedItems.map((entry) => entry.botId)).toEqual(['red-1', 'red-2']);
    expect(result.data?.collapsedRedItems.every((entry) => (
      entry.userUpvoted === false
      && entry.userBookmarked === false
      && entry.userInstalled === false
    ))).toBe(true);
    expect(result.data).toMatchObject({ collapsedRedPage: 1, collapsedRedHasMore: true });
    expect(result.redLoadedCount).toBe(2);
    expect(retained.items[0]).toMatchObject({
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
    });
    expect(retained.collapsedRedItems).toHaveLength(3);
  });

  it('preserves retained rows and interactions when a red append starts', () => {
    const retained = response({
      collapsedRedItems: [
        { ...item('red-1', null), userUpvoted: true, userBookmarked: true },
        { ...item('red-2', null), userUpvoted: true, userBookmarked: true },
      ],
      collapsedRedTotal: 3,
      collapsedRedHasMore: true,
    });
    const initial = initialBoardDataState(retained, null, QUERY_KEY);
    const result = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
    });

    expect(result.data).toBe(retained);
    expect(result.redLoadedCount).toBe(2);
  });

  it('ignores an older public success after a newer public request starts', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 3,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
    });
    const result = boardDataReducer(pending, {
      type: 'public-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
      data: response({ items: [item('old', 1)] }),
    });

    expect(result).toBe(pending);
    expect(result.data?.items[0].botId).toBe('bot-1');
  });

  it('keeps only sanitized first-page data when the newest public replacement fails', () => {
    const redItems = Array.from({ length: 51 }, (_, index) => ({
      ...item(`red-${index + 1}`, null),
      userUpvoted: true,
      userBookmarked: true,
    }));
    const retained = response({
      items: [{ ...item('bot-1', 1), userUpvoted: true, userBookmarked: true }],
      collapsedRedItems: redItems,
      collapsedRedTotal: 51,
      collapsedRedHasMore: false,
      collapsedRedPage: 2,
    });
    const initial = initialBoardDataState(retained, null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
    });
    const result = boardDataReducer(pending, {
      type: 'public-failure',
      requestId: 2,
      error: 'service_unavailable',
    });

    expect(result.data).not.toBe(retained);
    expect(result.data?.items[0]).toMatchObject({ userUpvoted: false, userBookmarked: false });
    expect(result.data?.collapsedRedItems).toHaveLength(50);
    expect(result.data?.collapsedRedItems.at(-1)?.botId).toBe('red-50');
    expect(result.data?.collapsedRedItems.every((entry) => (
      entry.userUpvoted === false && entry.userBookmarked === false
    ))).toBe(true);
    expect(result.data).toMatchObject({ collapsedRedPage: 1, collapsedRedHasMore: true });
    expect(result.redLoadedCount).toBe(50);
    expect(result).toMatchObject({
      pending: false,
      error: 'service_unavailable',
      stale: true,
      retryMode: 'replace',
      queryKey: QUERY_KEY,
    });
  });

  it('does not mark a first-load public failure as stale or invent an empty DTO', () => {
    const initial = initialBoardDataState(null, null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 1,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
    });
    const result = boardDataReducer(pending, {
      type: 'public-failure',
      requestId: 1,
      error: 'network',
    });

    expect(result).toMatchObject({ data: null, pending: false, error: 'network', stale: false });
  });

  it('keeps the public retry mode when personalization starts after a public failure', () => {
    const initial = initialBoardDataState(null, 'network', QUERY_KEY);
    const result = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });

    expect(result.retryMode).toBe('replace');
  });

  it('retains appendRed retry when personalization starts during a pending public append', () => {
    const initial = initialBoardDataState(response({
      collapsedRedItems: Array.from({ length: 50 }, (_, index) => item(`red-${index + 1}`, null)),
      collapsedRedTotal: 51,
      collapsedRedHasMore: true,
    }), null, QUERY_KEY);
    const appending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
    });
    const personalizing = boardDataReducer(appending, {
      type: 'personalize-request',
      requestId: 3,
      queryKey: QUERY_KEY,
    });
    const failed = boardDataReducer(personalizing, {
      type: 'public-failure',
      requestId: 2,
      error: 'network',
    });

    expect(personalizing).toMatchObject({
      pending: true,
      personalizationPending: true,
      retryMode: 'appendRed',
    });
    expect(failed).toMatchObject({
      pending: false,
      personalizationPending: false,
      error: 'network',
      retryMode: 'appendRed',
    });

    const retrying = boardDataReducer(failed, {
      type: 'public-request',
      requestId: 4,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
    });
    const retried = boardDataReducer(retrying, {
      type: 'public-success',
      requestId: 4,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
      data: response({
        collapsedRedItems: [item('red-51', null)],
        collapsedRedTotal: 51,
        collapsedRedHasMore: false,
        collapsedRedPage: 2,
      }),
    });

    expect(retried.data?.collapsedRedItems).toHaveLength(51);
    expect(retried.data?.collapsedRedItems.at(-1)?.botId).toBe('red-51');
  });

  it('appends a new red page once and tracks only newly loaded red rows', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
    });
    const result = boardDataReducer(pending, {
      type: 'public-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
      data: response({
        collapsedRedItems: [item('red-1', null), item('red-2', null), item('red-2', null)],
        collapsedRedTotal: 2,
        collapsedRedHasMore: false,
        collapsedRedPage: 2,
      }),
    });

    expect(result.data?.collapsedRedItems.map((entry) => entry.botId)).toEqual(['red-1', 'red-2']);
    expect(result.data).toMatchObject({
      collapsedRedTotal: 2,
      collapsedRedHasMore: false,
      collapsedRedPage: 2,
    });
    expect(result.redLoadedCount).toBe(2);
  });

  it('finishes a snapshot-rejected append without merging or setting an error', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'public-request',
      requestId: 2,
      queryKey: QUERY_KEY,
      mode: 'appendRed',
      pageSize: 50,
    });
    const result = boardDataReducer(pending, {
      type: 'public-snapshot-changed',
      requestId: 2,
    });

    expect(result.data).toBe(initial.data);
    expect(result).toMatchObject({ pending: false, error: null, stale: false });
  });

  it('counts rows before a directly loaded red page', () => {
    const state = initialBoardDataState(response({
      collapsedRedItems: [item('red-51', null), item('red-52', null), item('red-53', null)],
      collapsedRedTotal: 101,
      collapsedRedPage: 2,
    }), null, QUERY_KEY, 50);

    expect(state.redLoadedCount).toBe(53);
  });

  it('personalizes only user fields and preserves public order, rank, score, and risk', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const pending = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const result = boardDataReducer(pending, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      data: response({
        items: [{
          ...item('bot-1', 99, true),
          displayScore: 1,
          safetyLevel: 'red',
          userInstalled: true,
        }],
        collapsedRedItems: [{
          ...item('red-1', null),
          userBookmarked: true,
          userInstalled: true,
        }],
      }),
    });

    expect(result.data?.items[0]).toMatchObject({
      rank: 1,
      displayScore: 99,
      safetyLevel: 'green',
      userUpvoted: true,
      userInstalled: true,
    });
    expect(result.data?.collapsedRedItems[0]).toMatchObject({
      userBookmarked: true,
      userInstalled: true,
    });
    expect(result.pending).toBe(false);
  });

  it('reports a personalization failure without changing the public lane', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const requested = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const failed = boardDataReducer(requested, {
      type: 'personalize-failure',
      requestId: 2,
      error: 'service_unavailable',
    });

    expect(requested).toMatchObject({
      pending: false,
      personalizationPending: true,
      error: null,
      stale: false,
      publicRequestId: 0,
      personalizationRequestId: 2,
    });
    expect(failed.data).toBe(initial.data);
    expect(failed).toMatchObject({
      pending: false,
      personalizationPending: false,
      error: null,
      personalizationError: 'service_unavailable',
      stale: true,
      retryMode: 'personalize',
      publicRequestId: 0,
      personalizationRequestId: 2,
    });
  });

  it('ignores an older personalization failure after a newer request starts', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const first = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const second = boardDataReducer(first, {
      type: 'personalize-request',
      requestId: 3,
      queryKey: QUERY_KEY,
    });
    const failed = boardDataReducer(second, {
      type: 'personalize-failure',
      requestId: 2,
      error: 'network',
    });

    expect(failed).toBe(second);
  });

  it('ignores a stale personalization request for an old query without superseding the current request', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const current = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const afterStaleRequest = boardDataReducer(current, {
      type: 'personalize-request',
      requestId: 3,
      queryKey: OLD_QUERY_KEY,
    });

    expect(afterStaleRequest).toBe(current);

    const result = boardDataReducer(afterStaleRequest, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      data: response({ items: [item('bot-1', 1, true)] }),
    });

    expect(result.data?.items[0].userUpvoted).toBe(true);
    expect(result.personalizationPending).toBe(false);
  });

  it('preserves personal fields for red rows outside the personalized page', () => {
    const initial = initialBoardDataState(response({
      collapsedRedItems: [
        { ...item('red-1', null), userUpvoted: true },
        item('red-2', null),
      ],
      collapsedRedTotal: 51,
      collapsedRedHasMore: true,
      collapsedRedPage: 1,
    }), null, QUERY_KEY);
    const requested = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const result = boardDataReducer(requested, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      data: response({
        collapsedRedItems: [{ ...item('red-2', null), userBookmarked: true }],
        collapsedRedTotal: 51,
        collapsedRedHasMore: true,
        collapsedRedPage: 2,
      }),
    });

    expect(result.data?.collapsedRedItems[0]).toMatchObject({
      userUpvoted: true,
      userBookmarked: false,
    });
    expect(result.data?.collapsedRedItems[1]).toMatchObject({
      userUpvoted: false,
      userBookmarked: true,
    });
  });

  it('ignores personalization for an old query after a newer public request starts', () => {
    const initial = initialBoardDataState(response(), null, OLD_QUERY_KEY);
    const personalizing = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: OLD_QUERY_KEY,
    });
    const publicPending = boardDataReducer(personalizing, {
      type: 'public-request',
      requestId: 3,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
    });
    const result = boardDataReducer(publicPending, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: OLD_QUERY_KEY,
      data: response({ items: [item('bot-1', 1, true)] }),
    });

    expect(result).toBe(publicPending);
    expect(result.pending).toBe(true);
    expect(result.data?.items[0].userUpvoted).toBe(false);
  });

  it('ignores personalization while the matching public query is still pending', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const personalizing = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const publicPending = boardDataReducer(personalizing, {
      type: 'public-request',
      requestId: 3,
      queryKey: QUERY_KEY,
      mode: 'replace',
      pageSize: 50,
    });
    const result = boardDataReducer(publicPending, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      data: response({ items: [item('bot-1', 1, true)] }),
    });

    expect(result).toBe(publicPending);
    expect(result.data?.items[0].userUpvoted).toBe(false);
  });

  it('ignores an older personalization response after a newer one starts', () => {
    const initial = initialBoardDataState(response(), null, QUERY_KEY);
    const first = boardDataReducer(initial, {
      type: 'personalize-request',
      requestId: 2,
      queryKey: QUERY_KEY,
    });
    const second = boardDataReducer(first, {
      type: 'personalize-request',
      requestId: 3,
      queryKey: QUERY_KEY,
    });
    const result = boardDataReducer(second, {
      type: 'personalize-success',
      requestId: 2,
      queryKey: QUERY_KEY,
      data: response({ items: [item('bot-1', 1, true)] }),
    });

    expect(result).toBe(second);
    expect(result.data?.items[0].userUpvoted).toBe(false);
  });
});

describe('maskBoardDataForIdentity', () => {
  it('masks all personal fields before a changed identity effect sanitizes retained data', () => {
    const retained = response({
      items: [{
        ...item('bot-1', 1),
        userUpvoted: true,
        userBookmarked: true,
        userInstalled: true,
      }],
      collapsedRedItems: [{
        ...item('red-1', null),
        userUpvoted: true,
        userBookmarked: true,
        userInstalled: true,
      }],
    });
    const result = maskBoardDataForIdentity(retained, 'user:user-a', 'user:user-b');

    expect(result).not.toBe(retained);
    expect(result.items[0]).toMatchObject({
      rank: 1,
      rawUpvotes: 0,
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
    });
    expect(result.collapsedRedItems[0]).toMatchObject({
      rank: null,
      rawUpvotes: 0,
      userUpvoted: false,
      userBookmarked: false,
      userInstalled: false,
    });
    expect(retained.items[0]).toMatchObject({
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
    });
    expect(retained.collapsedRedItems[0]).toMatchObject({
      userUpvoted: true,
      userBookmarked: true,
      userInstalled: true,
    });
  });

  it('keeps retained data when identity is unchanged or still loading', () => {
    const retained = response({
      items: [{ ...item('bot-1', 1), userUpvoted: true }],
    });

    expect(maskBoardDataForIdentity(retained, 'user:user-a', 'user:user-a')).toBe(retained);
    expect(maskBoardDataForIdentity(retained, 'anonymous', null)).toBe(retained);
  });

  it('masks retained data when the first resolved identity differs from unresolved state', () => {
    const retained = response({
      items: [{ ...item('bot-1', 1), userUpvoted: true, userBookmarked: true }],
    });

    expect(maskBoardDataForIdentity(retained, null, 'anonymous').items[0]).toMatchObject({
      userUpvoted: false,
      userBookmarked: false,
    });
  });
});

describe('isSameBoardSnapshot', () => {
  it('accepts only the same snapshot date and revision', () => {
    const retained = response();

    expect(isSameBoardSnapshot(retained, response())).toBe(true);
    expect(isSameBoardSnapshot(retained, response({ snapshotDate: '2026-11-26' }))).toBe(false);
    expect(isSameBoardSnapshot(retained, response({ revision: 3 }))).toBe(false);
    expect(isSameBoardSnapshot(null, response())).toBe(false);
  });
});
