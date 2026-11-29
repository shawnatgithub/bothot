import {
  MyBotsQuerySchema,
  type MyBotsView,
  type Locale,
} from '@/types/api-contract';

export const MY_BOTS_PAGE_SIZE = 20;
export const MY_BOTS_VIEWS: readonly MyBotsView[] = ['created', 'installed', 'bookmarked', 'developers'];

export interface MyBotsQuery {
  view: MyBotsView;
  page: number;
}

export type MyBotsSearchParams = URLSearchParams | Record<string, string | string[] | undefined>;

function firstValue(input: MyBotsSearchParams): URLSearchParams {
  if (input instanceof URLSearchParams) return new URLSearchParams(input);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    params.set(key, Array.isArray(value) ? value[0] ?? '' : value);
  }
  return params;
}

export function parseMyBotsQuery(input: MyBotsSearchParams): { query: MyBotsQuery; valid: boolean } {
  const params = firstValue(input);
  const parsed = MyBotsQuerySchema.pick({ view: true, page: true }).safeParse({
    view: params.get('view') ?? undefined,
    page: params.get('page') ?? undefined,
  });
  if (parsed.success) return { query: { view: parsed.data.view, page: parsed.data.page }, valid: true };
  return { query: { view: 'installed', page: 1 }, valid: false };
}

export function serializeMyBotsQuery(query: MyBotsQuery): string {
  const params = new URLSearchParams({ view: query.view });
  if (query.page !== 1) params.set('page', String(query.page));
  return params.toString();
}

export function myBotsHref(locale: Locale, query: MyBotsQuery): string {
  return `/${locale}/my-bots?${serializeMyBotsQuery(query)}`;
}

export function toMyBotsApiQuery(query: MyBotsQuery, locale: Locale) {
  return MyBotsQuerySchema.parse({ ...query, locale, pageSize: MY_BOTS_PAGE_SIZE });
}
