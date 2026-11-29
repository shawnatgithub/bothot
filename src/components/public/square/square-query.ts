import {
  LeaderboardQuerySchema,
  type LeaderboardQuery,
  type Locale,
  type SafetyLevel,
} from '@/types/api-contract';

export const SQUARE_PAGE_SIZE = 12;
export const MAX_SQUARE_PAGE = 10_000;

export interface SquareQuery {
  q?: string;
  category?: string;
  safetyLevel?: SafetyLevel;
  page: number;
}

export interface ParsedSquareQuery {
  query: SquareQuery;
  valid: boolean;
}

export type SquareSearchParams = URLSearchParams | Record<string, string | string[] | undefined>;

export function toSquareSearchParams(input: SquareSearchParams): URLSearchParams {
  if (input instanceof URLSearchParams) return new URLSearchParams(input);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (value[0] !== undefined) params.set(key, value[0]);
    } else {
      params.set(key, value);
    }
  }
  return params;
}

export function parseSquareQuery(input: SquareSearchParams): ParsedSquareQuery {
  const params = toSquareSearchParams(input);
  const query: SquareQuery = { page: 1 };
  let valid = true;

  if (params.has('q')) {
    const parsed = LeaderboardQuerySchema.pick({ q: true }).safeParse({ q: params.get('q') ?? '' });
    if (!parsed.success) {
      valid = false;
    } else {
      const q = parsed.data.q?.trim();
      if (q) query.q = q;
    }
  }

  if (params.has('category')) {
    const category = params.get('category')?.trim();
    const parsed = LeaderboardQuerySchema.pick({ category: true }).safeParse({
      category: category || undefined,
    });
    if (!parsed.success) {
      valid = false;
    } else if (parsed.data.category) {
      query.category = parsed.data.category;
    }
  }

  if (params.has('safetyLevel')) {
    const parsed = LeaderboardQuerySchema.pick({ safetyLevel: true }).safeParse({
      safetyLevel: params.get('safetyLevel') ?? '',
    });
    if (!parsed.success) {
      valid = false;
    } else if (parsed.data.safetyLevel) {
      query.safetyLevel = parsed.data.safetyLevel;
    }
  }

  if (params.has('page')) {
    const parsed = LeaderboardQuerySchema.pick({ page: true }).safeParse({ page: params.get('page') ?? '' });
    if (!parsed.success || parsed.data.page > MAX_SQUARE_PAGE) {
      valid = false;
    } else {
      query.page = parsed.data.page;
    }
  }

  return { query, valid };
}

export function serializeSquareQuery(query: SquareQuery): string {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.category) params.set('category', query.category);
  if (query.safetyLevel) params.set('safetyLevel', query.safetyLevel);
  if (query.page !== 1) params.set('page', String(query.page));
  return params.toString();
}

export function squareHref(locale: Locale, query: SquareQuery): string {
  const serialized = serializeSquareQuery(query);
  return `/${locale}/square${serialized ? `?${serialized}` : ''}`;
}

export function hasActiveSquareFilters(query: SquareQuery): boolean {
  return Boolean(query.q || query.category || query.safetyLevel || query.page !== 1);
}

export function shouldNoindexSquare(input: SquareSearchParams): boolean {
  const params = toSquareSearchParams(input);
  const parsed = parseSquareQuery(params);
  return !parsed.valid
    || ['q', 'category', 'safetyLevel', 'page'].some((key) => params.has(key));
}

export function toSquareLeaderboardQuery(query: SquareQuery, locale: Locale): LeaderboardQuery {
  return LeaderboardQuerySchema.parse({
    ...query,
    board: 'all_time',
    locale,
    redPage: query.page,
    pageSize: SQUARE_PAGE_SIZE,
  });
}
