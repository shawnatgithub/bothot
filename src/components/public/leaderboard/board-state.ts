import type {
  LeaderboardItemDTO,
  LeaderboardResponseDTO,
} from '@/types/api-contract';
import type { PublicClientErrorCode } from '@/lib/public-api/client';

export type BoardLoadMode = 'replace' | 'appendRed' | 'personalize';
export type BoardLoadResult = 'accepted' | 'rejected' | 'snapshot-changed';
export type BoardErrorCode = PublicClientErrorCode;
export type BoardSnapshot = Pick<LeaderboardResponseDTO, 'snapshotDate' | 'revision'>;

export interface BoardDataState {
  data: LeaderboardResponseDTO | null;
  pending: boolean;
  personalizationPending: boolean;
  error: BoardErrorCode | null;
  personalizationError: BoardErrorCode | null;
  stale: boolean;
  retryMode: BoardLoadMode;
  queryKey: string | null;
  publicRequestId: number;
  personalizationRequestId: number;
  redLoadedCount: number;
}

export type BoardDataAction =
  | {
      type: 'public-request';
      requestId: number;
      queryKey: string;
      mode: Exclude<BoardLoadMode, 'personalize'>;
      pageSize: number;
    }
  | {
      type: 'public-success';
      requestId: number;
      queryKey: string;
      mode: Exclude<BoardLoadMode, 'personalize'>;
      data: LeaderboardResponseDTO;
      pageSize: number;
    }
  | { type: 'public-failure'; requestId: number; error: BoardErrorCode }
  | { type: 'public-snapshot-changed'; requestId: number }
  | { type: 'personalize-request'; requestId: number; queryKey: string }
  | {
      type: 'personalize-success';
      requestId: number;
      queryKey: string;
      data: LeaderboardResponseDTO;
    }
  | { type: 'personalize-failure'; requestId: number; error: BoardErrorCode };

export function initialBoardDataState(
  data: LeaderboardResponseDTO | null,
  error: BoardErrorCode | null = null,
  queryKey: string | null = null,
  pageSize = 50,
): BoardDataState {
  return {
    data,
    pending: data === null && error === null,
    personalizationPending: false,
    error,
    personalizationError: null,
    stale: data !== null && error !== null,
    retryMode: 'replace',
    queryKey,
    publicRequestId: 0,
    personalizationRequestId: 0,
    redLoadedCount: data
      ? (data.collapsedRedPage - 1) * pageSize + data.collapsedRedItems.length
      : 0,
  };
}

function anonymizeItems(items: LeaderboardItemDTO[]): LeaderboardItemDTO[] {
  return items.map((item) => ({
    ...item,
    userUpvoted: false,
    userBookmarked: false,
    userInstalled: false,
  }));
}

export function maskBoardDataForIdentity(
  data: LeaderboardResponseDTO,
  resolvedIdentityKey: string | null,
  currentIdentityKey: string | null,
): LeaderboardResponseDTO {
  if (currentIdentityKey === null || currentIdentityKey === resolvedIdentityKey) return data;
  return {
    ...data,
    items: anonymizeItems(data.items),
    collapsedRedItems: anonymizeItems(data.collapsedRedItems),
  };
}

export function isSameBoardSnapshot(
  retained: BoardSnapshot | null,
  incoming: BoardSnapshot,
): boolean {
  return retained !== null
    && retained.snapshotDate === incoming.snapshotDate
    && retained.revision === incoming.revision;
}

function personalizeItems(
  items: LeaderboardItemDTO[],
  response: LeaderboardResponseDTO,
): LeaderboardItemDTO[] {
  const personal = new Map(
    [...response.items, ...response.collapsedRedItems].map((item) => [item.botId, item]),
  );
  return items.map((item) => {
    const personalized = personal.get(item.botId);
    return {
      ...item,
      userUpvoted: personalized?.userUpvoted ?? item.userUpvoted,
      userBookmarked: personalized?.userBookmarked ?? item.userBookmarked,
      userInstalled: personalized?.userInstalled ?? item.userInstalled,
    };
  });
}

export function boardDataReducer(state: BoardDataState, action: BoardDataAction): BoardDataState {
  if (action.type === 'public-request') {
    let data = state.data;
    let redLoadedCount = state.redLoadedCount;
    if (action.mode === 'replace' && data) {
      const collapsedRedItems = data.collapsedRedItems.slice(0, action.pageSize);
      data = {
        ...data,
        items: anonymizeItems(data.items),
        collapsedRedItems: anonymizeItems(collapsedRedItems),
        collapsedRedPage: 1,
        collapsedRedHasMore: data.collapsedRedTotal > collapsedRedItems.length,
      };
      redLoadedCount = collapsedRedItems.length;
    }
    return {
      ...state,
      data,
      redLoadedCount,
      queryKey: action.queryKey,
      publicRequestId: action.requestId,
      personalizationRequestId: 0,
      pending: true,
      personalizationPending: false,
      error: null,
      personalizationError: null,
      retryMode: action.mode,
    };
  }

  if (action.type === 'personalize-request') {
    if (action.queryKey !== state.queryKey) return state;
    return {
      ...state,
      personalizationRequestId: action.requestId,
      personalizationPending: true,
      personalizationError: null,
      retryMode: !state.pending && state.error === null ? 'personalize' : state.retryMode,
    };
  }

  if (action.type === 'public-snapshot-changed') {
    if (action.requestId !== state.publicRequestId) return state;
    return {
      ...state,
      pending: false,
      personalizationPending: false,
    };
  }

  if (action.type === 'public-failure') {
    if (action.requestId !== state.publicRequestId) return state;
    return {
      ...state,
      pending: false,
      personalizationPending: false,
      error: action.error,
      stale: state.data !== null,
    };
  }

  if (action.type === 'personalize-failure') {
    if (action.requestId !== state.personalizationRequestId) return state;
    if (state.pending || !state.data) {
      return state.personalizationPending ? { ...state, personalizationPending: false } : state;
    }
    return {
      ...state,
      personalizationPending: false,
      personalizationError: action.error,
      stale: true,
    };
  }

  if (action.type === 'personalize-success') {
    if (action.requestId !== state.personalizationRequestId) return state;
    if (action.queryKey !== state.queryKey || state.pending || !state.data) {
      return state.personalizationPending ? { ...state, personalizationPending: false } : state;
    }
    return {
      ...state,
      data: {
        ...state.data,
        items: personalizeItems(state.data.items, action.data),
        collapsedRedItems: personalizeItems(state.data.collapsedRedItems, action.data),
      },
      personalizationPending: false,
      personalizationError: null,
      stale: state.error !== null,
    };
  }

  if (action.requestId !== state.publicRequestId || action.queryKey !== state.queryKey) {
    return state;
  }

  if (action.mode === 'appendRed' && state.data) {
    const seen = new Set(state.data.collapsedRedItems.map((item) => item.botId));
    const additions = action.data.collapsedRedItems.filter((item) => {
      if (seen.has(item.botId)) return false;
      seen.add(item.botId);
      return true;
    });
    return {
      ...state,
      pending: false,
      personalizationPending: false,
      error: null,
      stale: false,
      redLoadedCount: state.redLoadedCount + additions.length,
      data: {
        ...action.data,
        items: state.data.items,
        collapsedRedItems: [...state.data.collapsedRedItems, ...additions],
      },
    };
  }

  return {
    ...state,
    pending: false,
    personalizationPending: false,
    error: null,
    stale: false,
    redLoadedCount: (action.data.collapsedRedPage - 1) * action.pageSize
      + action.data.collapsedRedItems.length,
    data: action.data,
  };
}
