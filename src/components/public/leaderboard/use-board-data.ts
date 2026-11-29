'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { LeaderboardQuery, LeaderboardResponseDTO } from '@/types/api-contract';
import { PublicApiClientError, fetchLeaderboard } from '@/lib/public-api/client';
import {
  boardDataReducer,
  initialBoardDataState,
  type BoardDataState,
  type BoardErrorCode,
  type BoardSnapshot,
  type BoardLoadMode,
  type BoardLoadResult,
  isSameBoardSnapshot,
} from './board-state';
import { serializeBoardQuery } from './board-query';

export function useBoardData(
  initialData: LeaderboardResponseDTO | null,
  initialQuery: LeaderboardQuery,
  initialError: BoardErrorCode | null = null,
): {
  state: BoardDataState;
  load: (query: LeaderboardQuery, mode?: BoardLoadMode) => Promise<BoardLoadResult>;
} {
  const [state, dispatch] = useReducer(
    boardDataReducer,
    initialData,
    (data) => initialBoardDataState(
      data,
      initialError,
      serializeBoardQuery(initialQuery),
      initialQuery.pageSize,
    ),
  );
  const publicRequestId = useRef(0);
  const personalizationRequestId = useRef(0);
  const publicController = useRef<AbortController | null>(null);
  const personalizationController = useRef<AbortController | null>(null);
  const publicPending = useRef(initialData === null && initialError === null);
  const retainedSnapshot = useRef<BoardSnapshot | null>(initialData
    ? { snapshotDate: initialData.snapshotDate, revision: initialData.revision }
    : null);
  const mounted = useRef(true);

  const load = useCallback(async (query: LeaderboardQuery, mode: BoardLoadMode = 'replace') => {
    const queryKey = serializeBoardQuery(query);

    if (mode === 'personalize') {
      const id = ++personalizationRequestId.current;
      personalizationController.current?.abort();
      const controller = new AbortController();
      personalizationController.current = controller;
      dispatch({ type: 'personalize-request', requestId: id, queryKey });

      try {
        const data = await fetchLeaderboard(query, controller.signal);
        const accepted = !controller.signal.aborted
          && id === personalizationRequestId.current
          && !publicPending.current;
        dispatch({ type: 'personalize-success', requestId: id, queryKey, data });
        return accepted ? 'accepted' : 'rejected';
      } catch (error) {
        if (!controller.signal.aborted) {
          dispatch({
            type: 'personalize-failure',
            requestId: id,
            error: error instanceof PublicApiClientError ? error.code : 'network',
          });
        }
        return 'rejected';
      }
    }

    const id = ++publicRequestId.current;
    publicPending.current = true;
    personalizationRequestId.current = 0;
    personalizationController.current?.abort();
    publicController.current?.abort();
    const controller = new AbortController();
    publicController.current = controller;
    dispatch({
      type: 'public-request',
      requestId: id,
      queryKey,
      mode,
      pageSize: query.pageSize,
    });

    try {
      const data = await fetchLeaderboard(query, controller.signal);
      if (controller.signal.aborted || id !== publicRequestId.current) return 'rejected';
      publicPending.current = false;
      if (mode === 'appendRed' && !isSameBoardSnapshot(retainedSnapshot.current, data)) {
        dispatch({ type: 'public-snapshot-changed', requestId: id });
        return 'snapshot-changed';
      }
      retainedSnapshot.current = {
        snapshotDate: data.snapshotDate,
        revision: data.revision,
      };
      dispatch({
        type: 'public-success',
        requestId: id,
        queryKey,
        mode,
        data,
        pageSize: query.pageSize,
      });
      return 'accepted';
    } catch (error) {
      if (controller.signal.aborted) return 'rejected';
      publicPending.current = false;
      dispatch({
        type: 'public-failure',
        requestId: id,
        error: error instanceof PublicApiClientError ? error.code : 'network',
      });
      return 'rejected';
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (mounted.current) return;
        publicController.current?.abort();
        personalizationController.current?.abort();
      });
    };
  }, []);

  return { state, load };
}
