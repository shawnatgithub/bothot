'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LeaderboardResponseDTO, Locale } from '@/types/api-contract';
import {
  PublicApiClientError,
  fetchLeaderboard,
  isAbortError,
  type PublicClientErrorCode,
} from '@/lib/public-api/client';
import { toSquareLeaderboardQuery, type SquareQuery } from './square-query';

export interface SquareDataState {
  data: LeaderboardResponseDTO | null;
  dataIdentity: string;
  pending: boolean;
  stale: boolean;
  error: PublicClientErrorCode | null;
}

function errorCode(error: unknown): PublicClientErrorCode {
  return error instanceof PublicApiClientError ? error.code : 'network';
}

export function useSquareData(input: {
  locale: Locale;
  initialData: LeaderboardResponseDTO | null;
  initialQuery: SquareQuery;
  initialError: PublicClientErrorCode | null;
}) {
  const [state, setState] = useState<SquareDataState>(() => ({
    data: input.initialData,
    dataIdentity: 'anonymous',
    pending: false,
    stale: false,
    error: input.initialError,
  }));
  const requestId = useRef(0);
  const requestController = useRef<AbortController | null>(null);

  const load = useCallback(async (query: SquareQuery, identity: string): Promise<void> => {
    requestController.current?.abort();
    const id = ++requestId.current;
    const controller = new AbortController();
    requestController.current = controller;
    setState((previous) => ({
      ...previous,
      pending: true,
      stale: previous.data !== null,
      error: null,
    }));

    try {
      const data = await fetchLeaderboard(
        toSquareLeaderboardQuery(query, input.locale),
        controller.signal,
      );
      if (id !== requestId.current) return;
      setState({
        data,
        dataIdentity: identity,
        pending: false,
        stale: false,
        error: null,
      });
    } catch (error) {
      if (id !== requestId.current || isAbortError(error)) return;
      setState((previous) => ({
        ...previous,
        pending: false,
        stale: previous.data !== null,
        error: errorCode(error),
      }));
    }
  }, [input.locale]);

  useEffect(() => () => {
    requestId.current += 1;
    requestController.current?.abort();
    requestController.current = null;
  }, []);

  return { state, load };
}
