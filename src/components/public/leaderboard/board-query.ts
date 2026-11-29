import {
  LeaderboardQuerySchema,
  type LeaderboardQuery,
  type Locale,
} from '@/types/api-contract';

export type BoardRoute = 'all_time' | 'new' | 'trending';

const BOARD_SEGMENTS: Record<BoardRoute, string> = {
  all_time: '/leaderboard',
  new: '/new',
  trending: '/trending',
};

const FILTER_KEYS = ['q', 'connectors', 'category', 'onlyLowRisk', 'hideInsufficient', 'safetyLevel', 'hasRoutine'] as const;

function normalizeConnectors(params: URLSearchParams): string[] {
  return [...new Set(
    params.getAll('connectors')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter(Boolean),
  )];
}

export function parseBoardQuery(
  params: URLSearchParams,
  locale: Locale,
  board: BoardRoute,
): { valid: true; query: LeaderboardQuery } | { valid: false; query: LeaderboardQuery } {
  const connectors = normalizeConnectors(params);
  const parsed = LeaderboardQuerySchema.safeParse({
    board,
    locale,
    connectors: connectors.length > 0 ? connectors : undefined,
    onlyLowRisk: params.get('onlyLowRisk') ?? undefined,
    hideInsufficient: params.get('hideInsufficient') ?? undefined,
    safetyLevel: params.get('safetyLevel') ?? undefined,
    hasRoutine: params.get('hasRoutine') ?? undefined,
    category: params.get('category') ?? undefined,
    q: params.get('q') ?? undefined,
    page: params.get('page') ?? undefined,
    redPage: params.get('redPage') ?? undefined,
  });

  if (parsed.success) return { valid: true, query: parsed.data };
  return { valid: false, query: LeaderboardQuerySchema.parse({ board, locale }) };
}

export function serializeBoardQuery(query: LeaderboardQuery): string {
  const params = new URLSearchParams();
  params.set('board', query.board);
  params.set('locale', query.locale);
  for (const connector of [...new Set(query.connectors ?? [])].sort()) {
    params.append('connectors', connector);
  }
  if (query.category) params.set('category', query.category);
  if (query.onlyLowRisk !== undefined) params.set('onlyLowRisk', String(query.onlyLowRisk));
  if (query.hideInsufficient !== undefined) params.set('hideInsufficient', String(query.hideInsufficient));
  if (query.safetyLevel) params.set('safetyLevel', query.safetyLevel);
  if (query.hasRoutine !== undefined) params.set('hasRoutine', String(query.hasRoutine));
  if (query.q) params.set('q', query.q);
  if (query.page !== 1) params.set('page', String(query.page));
  if (query.redPage !== 1) params.set('redPage', String(query.redPage));
  if (query.pageSize !== 50) params.set('pageSize', String(query.pageSize));
  return params.toString();
}

export function boardHref(
  locale: Locale,
  board: BoardRoute,
  query?: LeaderboardQuery,
): string {
  const path = `/${locale}${BOARD_SEGMENTS[board]}`;
  if (!query) return path;

  const params = new URLSearchParams();
  for (const connector of [...new Set(query.connectors ?? [])].sort()) {
    params.append('connectors', connector);
  }
  if (query.category) params.set('category', query.category);
  if (query.onlyLowRisk !== undefined) params.set('onlyLowRisk', String(query.onlyLowRisk));
  if (query.hideInsufficient !== undefined) params.set('hideInsufficient', String(query.hideInsufficient));
  if (query.safetyLevel) params.set('safetyLevel', query.safetyLevel);
  if (query.hasRoutine !== undefined) params.set('hasRoutine', String(query.hasRoutine));
  if (query.q) params.set('q', query.q);
  if (query.page !== 1) params.set('page', String(query.page));
  if (query.redPage !== 1) params.set('redPage', String(query.redPage));
  if (query.pageSize !== 50) params.set('pageSize', String(query.pageSize));
  const search = params.toString();
  return search.length > 0 ? `${path}?${search}` : path;
}

export function hasActiveBoardFilters(query: LeaderboardQuery): boolean {
  return Boolean(
    query.q
    || query.category
    || (query.connectors && query.connectors.length > 0)
    || query.onlyLowRisk === true
    || query.hideInsufficient === true
    || query.safetyLevel !== undefined
    || query.hasRoutine !== undefined,
  );
}

export function shouldNoindexBoard(
  params: URLSearchParams,
  expectedBoard?: BoardRoute,
): boolean {
  if (FILTER_KEYS.some((key) => params.has(key))) return true;
  if ((params.get('page') ?? '1') !== '1' || (params.get('redPage') ?? '1') !== '1') {
    return true;
  }
  const requestedBoard = params.get('board');
  return requestedBoard !== null && requestedBoard !== expectedBoard;
}

export function toSearchParams(
  record: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    if (Array.isArray(value)) {
      for (const entry of value) params.append(key, entry);
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  return params;
}

/** T-13 审计结果透镜。green 沿用旧 onlyLowRisk 语义（红组同时清空）；其余档位走 safetyLevel。 */
export type AuditLens = 'all' | 'green' | 'not_gray' | 'yellow' | 'gray' | 'red';

export function auditLensFromQuery(query: LeaderboardQuery): AuditLens {
  if (query.safetyLevel) return query.safetyLevel;
  if (query.onlyLowRisk === true) return 'green';
  if (query.hideInsufficient === true) return 'not_gray';
  return 'all';
}

export function applyAuditLens(lens: AuditLens, query: LeaderboardQuery): LeaderboardQuery {
  const next: LeaderboardQuery = {
    ...query,
    safetyLevel: undefined,
    onlyLowRisk: undefined,
    hideInsufficient: undefined,
    page: 1,
    redPage: 1,
  };
  if (lens === 'green') next.onlyLowRisk = true;
  else if (lens === 'not_gray') next.hideInsufficient = true;
  else if (lens !== 'all') next.safetyLevel = lens;
  return next;
}
