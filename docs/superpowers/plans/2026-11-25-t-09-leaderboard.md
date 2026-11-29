# T-09 Leaderboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the bilingual BotHot all-time, new, and trending leaderboards with independently paginated high-risk rows, public filter metadata, SSR initial boards, race-safe client filtering/search/pagination, authenticated personal-state hydration, and Chromium acceptance coverage.

**Architecture:** Extend the existing T-07 public contract and cached leaderboard service without changing ranking or audit logic; add a cached public-filter service and thin `no-store` route. Server Components render only clean, unfiltered boards with `userId: null`, while a Client Component fetches every filtered/searched/paginated view through `/api/v1/leaderboard`, retains the last successful DTO, and accepts only the newest request. Presentation, URL policy, request state, and HTTP parsing remain separate pure modules so they can be tested in the existing Node-only Vitest environment.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3.1, TypeScript 5.9.3 strict, Tailwind CSS 4.3.5, next-intl 4.16.0, Auth.js 5.0.0-beta.32, Prisma 7.10.1/PostgreSQL, Zod 4.6.7, Vitest 5.1.1, Playwright 1.65.1 Chromium.

**Spec:** `D:/Codex/BotHot/docs/superpowers/specs/2026-11-25-t-08-t-12-frontend-design.md`

## Global Constraints

- Work only in the existing shared worktree `D:/Codex/BotHot`; do not create another worktree and do not overwrite unrelated pre-existing changes.
- Execute after T-08 has supplied the locale shell, `SessionProvider`, header/footer, and login dialog. T-09 consumes that shell and must not add a second provider, header, footer, or login dialog.
- Do not modify `prisma/schema.prisma`, `AGENTS.md`, `ARCHITECTURE.md`, or `STATE_MACHINES.md`.
- Do not add dependencies, install browsers, use global package managers, modify Windows/network settings, start system services, deploy, push, or commit.
- Do not read real `.env` files or credentials. Test commands use the existing project-local configuration; Playwright overrides only `NEXT_PUBLIC_SITE_URL` for its local dev-server process.
- The only protected-contract edits are additive: `redPage`, `collapsedRedTotal`, `collapsedRedHasMore`, `collapsedRedPage`, the public-filter query/DTO, and the exported `LeaderboardQuery` type alias.
- `total` remains the filtered non-red count and `hasMore` remains non-red pagination only. `collapsedRedTotal` is the unpaginated filtered red count; `collapsedRedItems` is the requested red page; `pageSize` controls both groups and is at most 50.
- When `onlyLowRisk=true`, return `collapsedRedTotal=0`, `collapsedRedHasMore=false`, `collapsedRedPage=redPage`, and `collapsedRedItems=[]`. Red rows always retain `rank=null`.
- Public cached reads use `{ revalidate: 300, tags: ['rankings'] }`; every `/api/v1/**` response uses `Cache-Control: no-store`.
- Keep the existing search limiter, cross-site rejection, sanitized error envelope, and per-request personalization outside the shared cache.
- Clean server pages call `getLeaderboard({ userId: null })`; any search/filter/non-first-page view is fetched by the browser through the API. Never call `auth()` in a public server page or shared layout.
- Search debounce is 300ms, blank search is omitted, and every request has an increasing request id plus an `AbortController`; stale responses cannot replace newer results.
- A failed refresh retains the last successful DTO and shows “Data may be out of date.” A first-load failure shows an error and retry action, never a fabricated empty board.
- Risk badges must render icon plus text, exactly: `🟢 BotHot Audit · Low Risk` / `🟢 BotHot 审计 · 低风险`, `🟡 BotHot Audit · Medium Risk` / `🟡 BotHot 审计 · 中风险`, `⚪ BotHot Audit · Insufficient Info` / `⚪ BotHot 审计 · 信息不足`, and `🔴 BotHot Audit · High Risk` / `🔴 BotHot 审计 · 高风险`.
- Install links use the DTO's direct `https://x.ai/bot/...` URL with `target="_blank" rel="noopener"`. Outbound tracking uses non-blocking `navigator.sendBeacon`; failure never prevents navigation and no in-site redirect is introduced.
- Do not expose `rawStorageKey`, `raw_storage_key`, prompts, `SKILL.md`, rule keywords, regexes, or private configuration. Bot names remain untranslated.
- Summary machine-translation labeling is independent of safety-card D42 behavior. All dates/times are formatted with `timeZone: 'UTC'`.
- Filtered/searched/non-first-page metadata is `noindex`; canonical and `en`, `zh-Hans`, and `x-default` alternates always point to the corresponding clean board.
- Do not use guarantee wording prohibited by AGENTS.md §2.1 outside approved independent-disclaimer negations, Grok official logos, or Grok official brand colors.
- Core/API and pure UI-policy behavior starts with a failing test. Observe each documented RED result before writing that production code, then observe GREEN; client orchestration is additionally gated by the Chromium acceptance suite before route mounting is reported complete. Do not use jsdom or React Testing Library.
- Next.js 16 treats `searchParams` as request-time data. Query-aware metadata/filtered entry rendering is therefore dynamic SSR; the 300-second service cache and exported `revalidate = 300` still govern reusable board/filter data. This is intentional and must not be replaced with client-only robots metadata.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/types/api-contract.ts` | Add red pagination fields, public-filter query/DTO, and exported query type |
| `src/lib/public-api/leaderboard.ts` | Paginate non-red and red groups independently; preserve personalization/cache boundaries |
| `src/app/api/v1/leaderboard/route.ts` | Validate and forward `redPage`; retain search limiting |
| `src/lib/public-api/filters.ts` | Cached, locale-aware connector/category projection |
| `src/app/api/v1/filters/route.ts` | Public `no-store` filter HTTP adapter |
| `src/lib/public-api/client.ts` | Same-origin JSON fetching, query serialization, and sanitized client errors |
| `src/components/public/leaderboard/board-query.ts` | URL parsing/serialization, clean-request and noindex policy |
| `src/components/public/leaderboard/board-state.ts` | Pure request-race, stale-retention, red-append, and personalization reducer |
| `src/components/public/leaderboard/board-metadata.ts` | Absolute canonical/hreflang and robots policy |
| `src/components/public/leaderboard/outbound.ts` | Existing outbound payload construction and fire-and-forget beacon |
| `src/components/public/leaderboard/risk-badge.tsx` | Four icon-and-text risk badges |
| `src/components/public/leaderboard/bot-card.tsx` | Rank, summary, connectors, citations, votes, risk, and direct install card |
| `src/components/public/leaderboard/red-group.tsx` | Exact red total and append-more control |
| `src/components/public/leaderboard/board-states.tsx` | Skeleton, empty, error/retry, and notice states |
| `src/components/public/leaderboard/board-controls.tsx` | Debounced-search input, connectors, category, risk, and routine filters |
| `src/components/public/leaderboard/board-tabs.tsx` | All-time/new/trending navigation |
| `src/components/public/leaderboard/use-board-data.ts` | Fetch lifecycle, abort handling, and authenticated hydration trigger |
| `src/components/public/leaderboard/board-view.tsx` | Client board orchestration and URL/request state |
| `src/components/public/leaderboard/board-page.tsx` | Shared Server Component entry and metadata generator |
| `src/app/[locale]/page.tsx` | All-time route using the shared server board |
| `src/app/[locale]/new/page.tsx` | New-board route using the shared server board |
| `src/app/[locale]/trending/page.tsx` | Trending route using the shared server board |
| `messages/en.json`, `messages/zh.json` | Board controls, cards, states, and error copy |
| `tests/unit/public-api/contracts.test.ts` | Red-page and filter contract validation |
| `tests/unit/public-api/leaderboard.test.ts` | Red totals/pages/filter/personalization regression tests |
| `tests/integration/public-api-leaderboard-route.test.ts` | `redPage` HTTP validation and response tests |
| `tests/unit/public-api/filters.test.ts` | Locale fallback, ordering, projection, and cache tests |
| `tests/integration/public-api-filters-route.test.ts` | Filter route status/header/error tests |
| `tests/unit/public-api/client.test.ts` | Same-origin request and error parsing tests |
| `tests/unit/leaderboard/board-query.test.ts` | Stable URL and noindex/clean-request tests |
| `tests/unit/leaderboard/board-state.test.ts` | Race, stale, append, and personalize-only tests |
| `tests/unit/leaderboard/presentation.test.ts` | Server-rendered badge/card/red-group markup tests |
| `tests/unit/leaderboard/outbound.test.ts` | Beacon payload and failure behavior tests |
| `tests/unit/leaderboard/board-metadata.test.ts` | Canonical/hreflang/noindex tests |
| `playwright.config.ts` | Chromium-only local dev-server configuration |
| `tests/e2e/fixtures/leaderboard.ts` | Typed DTO fixtures, API mocking, and external-request blocking |
| `tests/e2e/leaderboard.spec.ts` | Boards, metadata, filters, pagination, red group, hydration, install |
| `tests/e2e/leaderboard-states.spec.ts` | Race, stale, skeleton, empty, error/retry, mobile/keyboard states |
| `package.json` | Add only the `test:e2e` script |

---

### Task 1: Add red-page contract and independent service/route pagination

**Files:**
- Modify: `src/types/api-contract.ts:50-99`
- Modify: `src/lib/public-api/leaderboard.ts:58-73,264-296`
- Modify: `src/app/api/v1/leaderboard/route.ts:21-40`
- Test: `tests/unit/public-api/contracts.test.ts`
- Test: `tests/unit/public-api/leaderboard.test.ts:377-436`
- Test: `tests/integration/public-api-leaderboard-route.test.ts`

**Interfaces:**
- Consumes: existing `LeaderboardQuerySchema`, `LeaderboardResponseDTO`, `paginateLeaderboardRows`, `getLeaderboard`, and `GET`.
- Produces: `LeaderboardQuerySchema.parse({ redPage: '2' }).redPage === 2`; response fields `collapsedRedTotal: number`, `collapsedRedHasMore: boolean`, `collapsedRedPage: number`; exported `LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>`.

- [ ] **Step 1: Add failing contract tests**

Append to the existing `LeaderboardQuerySchema` describe block in `tests/unit/public-api/contracts.test.ts`:

```ts
describe('LeaderboardQuerySchema red pagination', () => {
  it('defaults redPage to one and coerces a valid page', () => {
    expect(LeaderboardQuerySchema.parse({}).redPage).toBe(1);
    expect(LeaderboardQuerySchema.parse({ redPage: '2' }).redPage).toBe(2);
  });

  it.each([{ redPage: '0' }, { redPage: '1.5' }, { redPage: 'many' }])(
    'rejects invalid redPage %j',
    (input) => {
      expect(LeaderboardQuerySchema.safeParse(input).success).toBe(false);
    },
  );
});
```

- [ ] **Step 2: Add failing service tests**

Append inside `describe('leaderboard aggregation and red rows', () => {` in `tests/unit/public-api/leaderboard.test.ts`:

```ts
it('returns the requested red page with an exact total independent of non-red paging', async () => {
  queueBoard([
    snapshotRow({ botId: 'bot-1', rank: 1, displayScore: 100 }),
    snapshotRow({ botId: 'bot-2', rank: 2, displayScore: 90 }),
    snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red', displayScore: 80 }),
    snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red', displayScore: 70 }),
    snapshotRow({ botId: 'red-3', rank: null, safetyLevel: 'red', displayScore: 60 }),
    snapshotRow({ botId: 'red-4', rank: null, safetyLevel: 'red', displayScore: 50 }),
    snapshotRow({ botId: 'red-5', rank: null, safetyLevel: 'red', displayScore: 40 }),
  ]);

  const result = await getLeaderboard({
    query: LeaderboardQuerySchema.parse({ page: 2, pageSize: 1, redPage: 2 }),
    userId: null,
    now,
  });

  expect(result.items.map((item) => item.botId)).toEqual(['bot-2']);
  expect(result.collapsedRedItems.map((item) => [item.botId, item.rank])).toEqual([
    ['red-3', null],
    ['red-4', null],
  ]);
  expect(result).toMatchObject({
    total: 2,
    hasMore: false,
    collapsedRedTotal: 5,
    collapsedRedHasMore: true,
    collapsedRedPage: 2,
  });
});

it('returns an empty out-of-range red page without losing the exact red total', async () => {
  queueBoard([
    snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red' }),
    snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red' }),
  ]);

  const result = await getLeaderboard({
    query: LeaderboardQuerySchema.parse({ pageSize: 1, redPage: 3 }),
    userId: null,
    now,
  });

  expect(result.collapsedRedItems).toEqual([]);
  expect(result).toMatchObject({
    collapsedRedTotal: 2,
    collapsedRedHasMore: false,
    collapsedRedPage: 3,
  });
});

it('keeps onlyLowRisk red metadata empty while preserving the requested red page', async () => {
  queueBoard([snapshotRow({ rank: null, safetyLevel: 'red' })]);

  const result = await getLeaderboard({
    query: LeaderboardQuerySchema.parse({ onlyLowRisk: true, redPage: 3 }),
    userId: null,
    now,
  });

  expect(result.collapsedRedItems).toEqual([]);
  expect(result).toMatchObject({
    collapsedRedTotal: 0,
    collapsedRedHasMore: false,
    collapsedRedPage: 3,
  });
});

it('personalizes the requested red page without adding user state to the cache key', async () => {
  queueBoard([
    snapshotRow({ botId: 'red-1', rank: null, safetyLevel: 'red' }),
    snapshotRow({ botId: 'red-2', rank: null, safetyLevel: 'red' }),
  ]);
  database.bookmark.findMany.mockResolvedValue([{ botId: 'red-2' }]);

  const result = await getLeaderboard({
    query: LeaderboardQuerySchema.parse({ pageSize: 1, redPage: 2 }),
    userId: 'user-1',
    now,
  });

  expect(result.collapsedRedItems[0]).toMatchObject({
    botId: 'red-2',
    userUpvoted: false,
    userBookmarked: true,
  });
  expect(cacheBoundary.keys[0]).not.toContain('user-1');
});
```

- [ ] **Step 3: Add a failing route test**

Append inside `describe('GET /api/v1/leaderboard', () => {` in `tests/integration/public-api-leaderboard-route.test.ts`:

```ts
it('forwards redPage and returns independent red pagination metadata', async () => {
  const first = snapshotRow();
  const second = { ...snapshotRow(), botId: 'red-2', rank: null, safetyLevel: 'red' };
  const third = { ...snapshotRow(), botId: 'red-3', rank: null, safetyLevel: 'red' };
  database.rankingsSnapshot.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([first, second, third]);

  const response = await GET(request('?pageSize=1&redPage=2'));
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.collapsedRedItems.map((item: { botId: string }) => item.botId)).toEqual(['red-3']);
  expect(body).toMatchObject({
    total: 1,
    hasMore: false,
    collapsedRedTotal: 2,
    collapsedRedHasMore: false,
    collapsedRedPage: 2,
  });
});

it.each(['0', '1.5', 'many'])('rejects invalid redPage=%s before auth or database reads', async (redPage) => {
  const response = await GET(request(`?redPage=${redPage}`));

  expect(response.status).toBe(400);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(boundary.auth).not.toHaveBeenCalled();
  expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
});
```

- [ ] **Step 4: Run focused tests and verify RED**

Run: `pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/public-api/leaderboard.test.ts tests/integration/public-api-leaderboard-route.test.ts`

Expected: FAIL because `redPage` is absent from the schema, the three response fields are absent, and the route ignores `redPage`.

- [ ] **Step 5: Extend the API contract additively**

In `src/types/api-contract.ts`, add `redPage` immediately after `page`, add the response fields after `hasMore`, and export the inferred query type:

```ts
  page: z.coerce.number().int().min(1).default(1),
  redPage: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;
```

```ts
  total: number;
  hasMore: boolean;
  collapsedRedTotal: number;
  collapsedRedHasMore: boolean;
  collapsedRedPage: number;
}
```

- [ ] **Step 6: Paginate red rows independently**

In `src/lib/public-api/leaderboard.ts`, remove `import type { z } from 'zod'`, import the exported query type, and delete the local `type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;` declaration:

```ts
import type {
  LeaderboardItemDTO,
  LeaderboardQuery,
  LeaderboardResponseDTO,
} from '@/types/api-contract';
```

Then replace the current `collapsed` calculation:

```ts
const page = paginateLeaderboardRows(nonRed, query.page, query.pageSize);
const collapsed = query.onlyLowRisk
  ? []
  : paginateLeaderboardRows(red, 1, query.pageSize).items;
```

with:

```ts
const page = paginateLeaderboardRows(nonRed, query.page, query.pageSize);
const collapsed = paginateLeaderboardRows(red, query.redPage, query.pageSize);
const collapsedItems = query.onlyLowRisk ? [] : collapsed.items;
```

Use `collapsedItems` in `collapsedRedItems`, and append:

```ts
    total: page.total,
    hasMore: page.hasMore,
    collapsedRedTotal: query.onlyLowRisk ? 0 : collapsed.total,
    collapsedRedHasMore: query.onlyLowRisk ? false : collapsed.hasMore,
    collapsedRedPage: query.redPage,
```

- [ ] **Step 7: Forward redPage at the HTTP boundary**

In `src/app/api/v1/leaderboard/route.ts`, add this property immediately after `page` in the `safeParse` input:

```ts
      page: params.get('page') ?? undefined,
      redPage: params.get('redPage') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
```

- [ ] **Step 8: Run focused tests and verify GREEN**

Run: `pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/public-api/leaderboard.test.ts tests/integration/public-api-leaderboard-route.test.ts`

Expected: PASS; existing non-red pagination, filtering, trending, personalization, cache isolation, rate-limit, and error tests remain green.

---

### Task 2: Add the public filters DTO, cached service, and route

**Files:**
- Modify: `src/types/api-contract.ts`
- Create: `src/lib/public-api/filters.ts`
- Create: `src/app/api/v1/filters/route.ts`
- Test: `tests/unit/public-api/contracts.test.ts`
- Test: `tests/unit/public-api/filters.test.ts`
- Test: `tests/integration/public-api-filters-route.test.ts`

**Interfaces:**
- Consumes: `LocaleSchema`, `prisma.connector`, `prisma.category`, `publicCacheOptions`, `PublicApiError`, and `toErrorResponse`.
- Produces: `PublicFiltersQuerySchema`, `PublicFiltersDTO`, `getPublicFilters(locale: Locale): Promise<PublicFiltersDTO>`, and `GET /api/v1/filters?locale=en|zh`.

- [ ] **Step 1: Add failing filter contract tests**

Append to `tests/unit/public-api/contracts.test.ts` and add `PublicFiltersQuerySchema` to its imports:

```ts
describe('PublicFiltersQuerySchema', () => {
  it('defaults to English and accepts Chinese', () => {
    expect(PublicFiltersQuerySchema.parse({})).toEqual({ locale: 'en' });
    expect(PublicFiltersQuerySchema.parse({ locale: 'zh' })).toEqual({ locale: 'zh' });
  });

  it('rejects unsupported locales', () => {
    expect(PublicFiltersQuerySchema.safeParse({ locale: 'fr' }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Write the failing filter service test**

Create `tests/unit/public-api/filters.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cache = vi.hoisted(() => ({
  keys: [] as unknown[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cache.options = options;
    return (...args: unknown[]) => {
      cache.keys.push([...keyParts, ...args]);
      return operation(...args);
    };
  },
}));

const database = vi.hoisted(() => ({
  connector: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { getPublicFilters } from '@/lib/public-api/filters';

beforeEach(() => {
  vi.resetAllMocks();
  cache.keys.length = 0;
  database.connector.findMany.mockResolvedValue([
    { key: 'slack', name: 'Slack', icon: 'slack', riskRule: 'Y-01' },
    { key: 'gmail', name: 'Gmail', icon: 'gmail', riskRule: null },
  ]);
  database.category.findMany.mockResolvedValue([
    { key: 'office', nameEn: 'Office Assistant', nameZh: '办公幕僚' },
    { key: 'dev', nameEn: 'Development', nameZh: '研发' },
    { key: 'creator', nameEn: 'Content Creation', nameZh: '' },
  ]);
});

describe('getPublicFilters', () => {
  it('sorts keys, localizes categories, falls back to English, and excludes private fields', async () => {
    const result = await getPublicFilters('zh');

    expect(result).toEqual({
      connectors: [
        { key: 'gmail', name: 'Gmail', icon: 'gmail' },
        { key: 'slack', name: 'Slack', icon: 'slack' },
      ],
      categories: [
        { key: 'creator', name: 'Content Creation' },
        { key: 'dev', name: '研发' },
        { key: 'office', name: '办公幕僚' },
      ],
    });
    expect(database.connector.findMany).toHaveBeenCalledWith({
      select: { key: true, name: true, icon: true },
      orderBy: { key: 'asc' },
    });
    expect(database.category.findMany).toHaveBeenCalledWith({
      select: { key: true, nameEn: true, nameZh: true },
      orderBy: { key: 'asc' },
    });
    expect(JSON.stringify(result)).not.toContain('riskRule');
  });

  it('keeps locale in the cache key and uses the shared rankings cache policy', async () => {
    await getPublicFilters('en');
    await getPublicFilters('zh');

    expect(cache.keys).toEqual([
      ['public-filters', 'en'],
      ['public-filters', 'zh'],
    ]);
    expect(cache.options).toEqual({ revalidate: 300, tags: ['rankings'] });
  });
});
```

- [ ] **Step 3: Write the failing filter route test**

Create `tests/integration/public-api-filters-route.test.ts`:

```ts
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({
  unstable_cache: (operation: (...args: unknown[]) => Promise<unknown>) => operation,
}));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: vi.fn() }));

const database = vi.hoisted(() => ({
  connector: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { GET } from '@/app/api/v1/filters/route';

function request(query = ''): NextRequest {
  return new NextRequest(`https://bothot.test/api/v1/filters${query}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  database.connector.findMany.mockResolvedValue([
    { key: 'gmail', name: 'Gmail', icon: 'gmail' },
  ]);
  database.category.findMany.mockResolvedValue([
    { key: 'dev', nameEn: 'Development', nameZh: '研发' },
  ]);
});

describe('GET /api/v1/filters', () => {
  it('returns localized no-store public filters', async () => {
    const response = await GET(request('?locale=zh'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
      categories: [{ key: 'dev', name: '研发' }],
    });
  });

  it('rejects cross-site requests before database reads', async () => {
    const response = await GET(new NextRequest('https://bothot.test/api/v1/filters', {
      headers: { 'sec-fetch-site': 'cross-site' },
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(database.connector.findMany).not.toHaveBeenCalled();
  });

  it('returns a sanitized 400 for an invalid locale', async () => {
    const response = await GET(request('?locale=fr'));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: { code: 'invalid_request', message: 'Invalid request' },
    });
  });

  it('maps unexpected failures without exposing database details', async () => {
    database.category.findMany.mockRejectedValue(new Error('private database detail'));

    const response = await GET(request());

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(JSON.stringify(body)).not.toContain('private database detail');
  });
});
```

- [ ] **Step 4: Run focused tests and verify RED**

Run: `pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/public-api/filters.test.ts tests/integration/public-api-filters-route.test.ts`

Expected: FAIL because the filter schema, service, and route modules do not exist.

- [ ] **Step 5: Add the public filter contract**

Add to `src/types/api-contract.ts` immediately after the leaderboard response:

```ts
// ==================== 1.1 公开筛选项 GET /api/v1/filters ====================

export const PublicFiltersQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
});

export interface PublicFiltersDTO {
  connectors: { key: string; name: string; icon: string }[];
  categories: { key: string; name: string }[];
}
```

- [ ] **Step 6: Implement the cached filter service**

Create `src/lib/public-api/filters.ts`:

```ts
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db';
import type { Locale, PublicFiltersDTO } from '@/types/api-contract';
import { publicCacheOptions } from './cache';

async function readPublicFilters(locale: Locale): Promise<PublicFiltersDTO> {
  const [connectors, categories] = await Promise.all([
    prisma.connector.findMany({
      select: { key: true, name: true, icon: true },
      orderBy: { key: 'asc' },
    }),
    prisma.category.findMany({
      select: { key: true, nameEn: true, nameZh: true },
      orderBy: { key: 'asc' },
    }),
  ]);

  return {
    connectors,
    categories: categories.map((category) => ({
      key: category.key,
      name: locale === 'zh' && category.nameZh.trim().length > 0
        ? category.nameZh
        : category.nameEn,
    })),
  };
}

const getCachedPublicFilters = unstable_cache(
  readPublicFilters,
  ['public-filters'],
  publicCacheOptions(),
);

export function getPublicFilters(locale: Locale): Promise<PublicFiltersDTO> {
  return getCachedPublicFilters(locale);
}
```

- [ ] **Step 7: Implement the filter route**

Create `src/app/api/v1/filters/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { PublicApiError, toErrorResponse } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { getPublicFilters } from '@/lib/public-api/filters';
import { PublicFiltersQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const parsed = PublicFiltersQuerySchema.safeParse({
      locale: request.nextUrl.searchParams.get('locale') ?? undefined,
    });
    if (!parsed.success) throw new PublicApiError('invalid_request', 400);

    const result = await getPublicFilters(parsed.data.locale);
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof PublicApiError) return toErrorResponse(error);
    capturePublicApiError('public-filters');
    return toErrorResponse(error);
  }
}
```

- [ ] **Step 8: Run focused tests and verify GREEN**

Run: `pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/public-api/filters.test.ts tests/integration/public-api-filters-route.test.ts`

Expected: PASS with sorted public-only projections, Chinese empty-name fallback, locale-specific cache keys, `no-store`, and sanitized errors.

---

### Task 3: Build testable board URL, HTTP, and request-state foundations

**Files:**
- Create: `src/components/public/leaderboard/board-query.ts`
- Create: `src/lib/public-api/client.ts`
- Create: `src/components/public/leaderboard/board-state.ts`
- Test: `tests/unit/leaderboard/board-query.test.ts`
- Test: `tests/unit/public-api/client.test.ts`
- Test: `tests/unit/leaderboard/board-state.test.ts`

**Interfaces:**
- Consumes: `LeaderboardQuerySchema`, `LeaderboardQuery`, `LeaderboardResponseDTO`, `PublicFiltersDTO`, and `PublicApiErrorCodeSchema`.
- Produces:
  - `BoardRoute = 'all_time' | 'new' | 'trending'`
  - `parseBoardQuery(params, locale, board)`, `serializeBoardQuery(query)`, `boardHref(locale, board, query?)`, `hasActiveBoardFilters(query)`, `shouldNoindexBoard(params)`, and `toSearchParams(record)`
  - `PublicApiClientError`, `fetchLeaderboard(query, signal?)`, and `fetchPublicFilters(locale, signal?)`
  - `BoardLoadMode = 'replace' | 'appendRed' | 'personalize'`, `BoardErrorCode`, `initialBoardDataState`, and `boardDataReducer`.

- [ ] **Step 1: Write failing URL-policy tests**

Create `tests/unit/leaderboard/board-query.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  boardHref,
  hasActiveBoardFilters,
  parseBoardQuery,
  serializeBoardQuery,
  shouldNoindexBoard,
  toSearchParams,
} from '@/components/public/leaderboard/board-query';

describe('board query URLs', () => {
  it('normalizes repeated/comma connectors and applies schema defaults', () => {
    const result = parseBoardQuery(
      new URLSearchParams('connectors=slack,gmail&connectors=,gmail&q=%20Mail%20'),
      'zh',
      'new',
    );

    expect(result).toEqual({
      valid: true,
      query: {
        board: 'new',
        locale: 'zh',
        connectors: ['slack', 'gmail'],
        q: 'Mail',
        page: 1,
        redPage: 1,
        pageSize: 50,
      },
    });
  });

  it('serializes API parameters deterministically and preserves explicit false', () => {
    const { query } = parseBoardQuery(
      new URLSearchParams('connectors=slack&connectors=gmail&hasRoutine=false&page=2&redPage=3'),
      'en',
      'all_time',
    );

    expect(serializeBoardQuery(query)).toBe(
      'board=all_time&locale=en&connectors=gmail&connectors=slack&hasRoutine=false&page=2&redPage=3',
    );
  });

  it('builds localized clean and filtered URLs without duplicating board/locale', () => {
    const { query } = parseBoardQuery(new URLSearchParams('q=mail&page=2'), 'zh', 'trending');

    expect(boardHref('zh', 'trending')).toBe('/zh/trending');
    expect(boardHref('zh', 'trending', query)).toBe('/zh/trending?q=mail&page=2');
    expect(boardHref('en', 'all_time')).toBe('/en');
  });

  it('detects active filters separately from pagination', () => {
    const filtered = parseBoardQuery(new URLSearchParams('hasRoutine=false'), 'en', 'all_time').query;
    const paged = parseBoardQuery(new URLSearchParams('page=2'), 'en', 'all_time').query;

    expect(hasActiveBoardFilters(filtered)).toBe(true);
    expect(hasActiveBoardFilters(paged)).toBe(false);
  });

  it('marks filters and non-first pages noindex but keeps clean first pages indexable', () => {
    expect(shouldNoindexBoard(new URLSearchParams('q=mail'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('onlyLowRisk=false'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('page=2'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('redPage=2'))).toBe(true);
    expect(shouldNoindexBoard(new URLSearchParams('page=1&redPage=1'))).toBe(false);
    expect(shouldNoindexBoard(new URLSearchParams('board=all_time'))).toBe(false);
  });

  it('converts Next searchParam records including repeated values', () => {
    expect(toSearchParams({ connectors: ['gmail', 'slack'], q: 'Mail' }).toString())
      .toBe('connectors=gmail&connectors=slack&q=Mail');
  });
});
```

- [ ] **Step 2: Write failing HTTP-client tests**

Create `tests/unit/public-api/client.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PublicApiClientError,
  fetchLeaderboard,
  fetchPublicFilters,
} from '@/lib/public-api/client';
import { LeaderboardQuerySchema } from '@/types/api-contract';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public API client', () => {
  it('fetches same-origin leaderboard data with no-store and all validated filters', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ items: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchMock);

    await fetchLeaderboard(LeaderboardQuerySchema.parse({
      board: 'new',
      locale: 'zh',
      connectors: ['slack', 'gmail', 'gmail'],
      onlyLowRisk: false,
      hasRoutine: false,
      category: 'dev',
      q: 'Mail',
      page: 2,
      redPage: 3,
      pageSize: 20,
    }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      '/api/v1/leaderboard?board=new&locale=zh&connectors=gmail&connectors=slack'
      + '&category=dev&onlyLowRisk=false&hasRoutine=false&q=Mail&page=2&redPage=3&pageSize=20',
    );
    expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
  });

  it('omits default pagination and absent filters from leaderboard requests', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ items: [] }),
      { status: 200 },
    )));
    vi.stubGlobal('fetch', fetchMock);

    await fetchLeaderboard(LeaderboardQuerySchema.parse({}));

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/leaderboard?board=all_time&locale=en');
  });

  it('returns filter data and forwards an abort signal', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ connectors: [], categories: [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(fetchPublicFilters('zh', controller.signal)).resolves.toEqual({
      connectors: [],
      categories: [],
    });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/filters?locale=zh');
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('parses the public error code without exposing the server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ error: { code: 'rate_limited', message: 'private detail' } }),
      { status: 429 },
    ))));

    await expect(fetchPublicFilters('en')).rejects.toMatchObject({
      name: 'PublicApiClientError',
      code: 'rate_limited',
      status: 429,
      message: 'rate_limited',
    });
  });

  it('maps unknown codes and malformed error JSON to internal_error', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockImplementationOnce(() => Promise.resolve(new Response(
        JSON.stringify({ error: { code: 'database_error', message: 'private detail' } }),
        { status: 500 },
      )))
      .mockImplementationOnce(() => Promise.resolve(new Response('not-json', { status: 500 })))
      .mockImplementationOnce(() => Promise.resolve(new Response(
        JSON.stringify({ error: null }),
        { status: 500 },
      )))
      .mockImplementationOnce(() => Promise.resolve(new Response(JSON.stringify({}), { status: 500 }))));

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(fetchPublicFilters('en')).rejects.toMatchObject({ code: 'internal_error', status: 500 });
    }
  });

  it('maps network failures to a local network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    const error = await fetchPublicFilters('en').catch((caught: unknown) => caught);
    expect(error).toEqual(expect.objectContaining({ code: 'network', status: 0 }));
    expect(error).toBeInstanceOf(PublicApiClientError);
  });
});
```

- [ ] **Step 3: Write failing reducer tests**

Create `tests/unit/leaderboard/board-state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { LeaderboardItemDTO, LeaderboardResponseDTO } from '@/types/api-contract';
import {
  boardDataReducer,
  initialBoardDataState,
} from '@/components/public/leaderboard/board-state';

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
    expect(initialBoardDataState(null, 'snapshot_unavailable')).toEqual({
      data: null,
      pending: false,
      error: 'snapshot_unavailable',
      stale: false,
      requestId: 0,
    });
  });

  it('marks retained initial data stale when an initial error is supplied', () => {
    expect(initialBoardDataState(response(), 'network')).toMatchObject({
      pending: false,
      error: 'network',
      stale: true,
    });
  });

  it('ignores an older success after a newer request starts', () => {
    const initial = initialBoardDataState(response());
    const pending = boardDataReducer(initial, { type: 'request', requestId: 2 });
    const result = boardDataReducer(pending, {
      type: 'success',
      requestId: 1,
      mode: 'replace',
      data: response({ items: [item('old', 1)] }),
    });

    expect(result).toBe(pending);
    expect(result.data?.items[0].botId).toBe('bot-1');
  });

  it('retains the last successful data and marks it stale on the newest failure', () => {
    const initial = initialBoardDataState(response());
    const pending = boardDataReducer(initial, { type: 'request', requestId: 2 });
    const result = boardDataReducer(pending, {
      type: 'failure',
      requestId: 2,
      error: 'service_unavailable',
    });

    expect(result.data).toBe(initial.data);
    expect(result).toMatchObject({
      pending: false,
      error: 'service_unavailable',
      stale: true,
    });
  });

  it('does not mark a first-load failure as stale or invent an empty DTO', () => {
    const initial = initialBoardDataState(null);
    const pending = boardDataReducer(initial, { type: 'request', requestId: 1 });
    const result = boardDataReducer(pending, {
      type: 'failure',
      requestId: 1,
      error: 'network',
    });

    expect(result).toMatchObject({ data: null, pending: false, error: 'network', stale: false });
  });

  it('appends a new red page once and updates red pagination metadata', () => {
    const initial = initialBoardDataState(response());
    const pending = boardDataReducer(initial, { type: 'request', requestId: 2 });
    const result = boardDataReducer(pending, {
      type: 'success',
      requestId: 2,
      mode: 'appendRed',
      data: response({
        collapsedRedItems: [item('red-1', null), item('red-2', null)],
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
  });

  it('personalizes only user fields and preserves public order, rank, score, and risk', () => {
    const initial = initialBoardDataState(response());
    const pending = boardDataReducer(initial, { type: 'request', requestId: 2 });
    const result = boardDataReducer(pending, {
      type: 'success',
      requestId: 2,
      mode: 'personalize',
      data: response({
        items: [{ ...item('bot-1', 99, true), displayScore: 1, safetyLevel: 'red' }],
        collapsedRedItems: [{ ...item('red-1', null), userBookmarked: true }],
      }),
    });

    expect(result.data?.items[0]).toMatchObject({
      rank: 1,
      displayScore: 99,
      safetyLevel: 'green',
      userUpvoted: true,
    });
    expect(result.data?.collapsedRedItems[0].userBookmarked).toBe(true);
  });
});
```

- [ ] **Step 4: Run foundation tests and verify RED**

Run: `pnpm vitest run tests/unit/leaderboard/board-query.test.ts tests/unit/public-api/client.test.ts tests/unit/leaderboard/board-state.test.ts`

Expected: FAIL because the three modules do not exist.

- [ ] **Step 5: Implement URL policy**

Create `src/components/public/leaderboard/board-query.ts`:

```ts
import {
  LeaderboardQuerySchema,
  type LeaderboardQuery,
  type Locale,
} from '@/types/api-contract';

export type BoardRoute = 'all_time' | 'new' | 'trending';

const BOARD_SEGMENTS: Record<BoardRoute, string> = {
  all_time: '',
  new: '/new',
  trending: '/trending',
};

const FILTER_KEYS = ['q', 'connectors', 'category', 'onlyLowRisk', 'hideInsufficient', 'hasRoutine'] as const;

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
    || query.hasRoutine !== undefined,
  );
}

export function shouldNoindexBoard(params: URLSearchParams): boolean {
  if (FILTER_KEYS.some((key) => params.has(key))) return true;
  return (params.get('page') ?? '1') !== '1' || (params.get('redPage') ?? '1') !== '1';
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
```

- [ ] **Step 6: Implement the same-origin HTTP client**

Create `src/lib/public-api/client.ts`:

```ts
import type { z } from 'zod';
import {
  PublicApiErrorCodeSchema,
  type LeaderboardQuery,
  type LeaderboardResponseDTO,
  type Locale,
  type PublicFiltersDTO,
} from '@/types/api-contract';

type PublicApiErrorCode = z.infer<typeof PublicApiErrorCodeSchema>;
export type PublicClientErrorCode = PublicApiErrorCode | 'network';

export class PublicApiClientError extends Error {
  constructor(
    readonly code: PublicClientErrorCode,
    readonly status: number,
  ) {
    super(code);
    this.name = 'PublicApiClientError';
  }
}

function errorCode(body: unknown): PublicApiErrorCode {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const parsed = PublicApiErrorCodeSchema.safeParse((error as { code?: unknown }).code);
      if (parsed.success) return parsed.data;
    }
  }
  return 'internal_error';
}

async function fetchPublicJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
    });
  } catch {
    throw new PublicApiClientError('network', 0);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new PublicApiClientError(errorCode(body), response.status);
  return body as T;
}

export function fetchLeaderboard(
  query: LeaderboardQuery,
  signal?: AbortSignal,
): Promise<LeaderboardResponseDTO> {
  const params = new URLSearchParams();
  params.set('board', query.board);
  params.set('locale', query.locale);
  for (const connector of [...new Set(query.connectors ?? [])].sort()) {
    params.append('connectors', connector);
  }
  if (query.category) params.set('category', query.category);
  if (query.onlyLowRisk !== undefined) params.set('onlyLowRisk', String(query.onlyLowRisk));
  if (query.hideInsufficient !== undefined) params.set('hideInsufficient', String(query.hideInsufficient));
  if (query.hasRoutine !== undefined) params.set('hasRoutine', String(query.hasRoutine));
  if (query.q) params.set('q', query.q);
  if (query.page !== 1) params.set('page', String(query.page));
  if (query.redPage !== 1) params.set('redPage', String(query.redPage));
  if (query.pageSize !== 50) params.set('pageSize', String(query.pageSize));
  return fetchPublicJson(`/api/v1/leaderboard?${params.toString()}`, { signal });
}

export function fetchPublicFilters(
  locale: Locale,
  signal?: AbortSignal,
): Promise<PublicFiltersDTO> {
  return fetchPublicJson(`/api/v1/filters?locale=${locale}`, { signal });
}
```

- [ ] **Step 7: Implement the pure board-state reducer**

Create `src/components/public/leaderboard/board-state.ts`:

```ts
import type {
  LeaderboardItemDTO,
  LeaderboardResponseDTO,
} from '@/types/api-contract';
import type { PublicClientErrorCode } from '@/lib/public-api/client';

export type BoardLoadMode = 'replace' | 'appendRed' | 'personalize';
export type BoardErrorCode = PublicClientErrorCode;

export interface BoardDataState {
  data: LeaderboardResponseDTO | null;
  pending: boolean;
  error: BoardErrorCode | null;
  stale: boolean;
  requestId: number;
}

export type BoardDataAction =
  | { type: 'request'; requestId: number }
  | {
      type: 'success';
      requestId: number;
      mode: BoardLoadMode;
      data: LeaderboardResponseDTO;
    }
  | { type: 'failure'; requestId: number; error: BoardErrorCode };

export function initialBoardDataState(
  data: LeaderboardResponseDTO | null,
  error: BoardErrorCode | null = null,
): BoardDataState {
  return {
    data,
    pending: data === null && error === null,
    error,
    stale: data !== null && error !== null,
    requestId: 0,
  };
}

function personalizeItems(
  items: LeaderboardItemDTO[],
  response: LeaderboardResponseDTO,
): LeaderboardItemDTO[] {
  const personal = new Map(
    [...response.items, ...response.collapsedRedItems].map((item) => [item.botId, item]),
  );
  return items.map((item) => ({
    ...item,
    userUpvoted: personal.get(item.botId)?.userUpvoted ?? false,
    userBookmarked: personal.get(item.botId)?.userBookmarked ?? false,
  }));
}

export function boardDataReducer(state: BoardDataState, action: BoardDataAction): BoardDataState {
  if (action.type === 'request') {
    return { ...state, requestId: action.requestId, pending: true, error: null };
  }
  if (action.requestId !== state.requestId) return state;

  if (action.type === 'failure') {
    return {
      ...state,
      pending: false,
      error: action.error,
      stale: state.data !== null,
    };
  }

  if (action.mode === 'personalize' && state.data) {
    return {
      ...state,
      pending: false,
      error: null,
      stale: false,
      data: {
        ...state.data,
        items: personalizeItems(state.data.items, action.data),
        collapsedRedItems: personalizeItems(state.data.collapsedRedItems, action.data),
      },
    };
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
      error: null,
      stale: false,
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
    error: null,
    stale: false,
    data: action.data,
  };
}
```

- [ ] **Step 8: Run foundation tests and verify GREEN**

Run: `pnpm vitest run tests/unit/leaderboard/board-query.test.ts tests/unit/public-api/client.test.ts tests/unit/leaderboard/board-state.test.ts`

Expected: PASS with deterministic URLs, explicit false preservation, noindex boundaries, sanitized client errors, latest-request-wins behavior, stale retention, red deduplication, and personalization-only merges.

---

### Task 4: Implement card/badge/red-group presentation, beacon, metadata policy, and bilingual copy

**Files:**
- Create: `src/components/public/leaderboard/outbound.ts`
- Create: `src/components/public/leaderboard/risk-badge.tsx`
- Create: `src/components/public/leaderboard/bot-card.tsx`
- Create: `src/components/public/leaderboard/red-group.tsx`
- Create: `src/components/public/leaderboard/board-states.tsx`
- Create: `src/components/public/leaderboard/board-metadata.ts`
- Modify: `messages/en.json`
- Modify: `messages/zh.json`
- Test: `tests/unit/leaderboard/presentation.test.ts`
- Test: `tests/unit/leaderboard/outbound.test.ts`
- Test: `tests/unit/leaderboard/board-metadata.test.ts`

**Interfaces:**
- Consumes: `LeaderboardItemDTO`, `SafetyLevel`, `BoardType`, `Locale`, `OutboundTrackPayload`, existing `badges` messages, and `publicCacheOptions` semantics.
- Produces:
  - `sendOutboundBeacon(item, context): boolean`
  - `<RiskBadge level={level} />`
  - `<BotCard item={item} locale={locale} boardType={boardType} navSource={navSource} />`
  - `<RedGroup items={items} total={total} hasMore={hasMore} pending={pending} onLoadMore={onLoadMore} renderItem={renderItem} />`
  - `<BoardSkeleton />`, `<BoardEmpty filtered={filtered} />`, `<BoardError code={code} onRetry={onRetry} compact={compact} />`, and `<BoardNotice>{children}</BoardNotice>`
  - `buildBoardMetadata({ locale, board, searchParams, title, description }): Metadata`.

- [ ] **Step 1: Write failing presentation, beacon, and metadata tests**

Create `tests/unit/leaderboard/presentation.test.ts`:

```ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import { BotCard } from '@/components/public/leaderboard/bot-card';
import { RedGroup } from '@/components/public/leaderboard/red-group';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import type { LeaderboardItemDTO } from '@/types/api-contract';

function render(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale: 'en', messages: en, timeZone: 'UTC' },
    node,
  ));
}

const item: LeaderboardItemDTO = {
  botId: 'red-1',
  slug: 'red-1',
  name: 'Original Bot Name',
  officialUrl: 'https://x.ai/bot/red-1',
  summary: 'Public summary',
  isSummaryMachineTranslated: true,
  rank: null,
  rankDelta7d: null,
  isNew: true,
  displayScore: 12.3,
  safetyLevel: 'red',
  subTags: ['R-01'],
  connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
  githubCitations: 2,
  xCitations: 3,
  rawUpvotes: 7,
  userUpvoted: false,
  userBookmarked: false,
};

describe('leaderboard presentation', () => {
  it.each(['green', 'yellow', 'gray', 'red'] as const)('renders icon and text for %s', (level) => {
    const markup = render(createElement(RiskBadge, { level }));
    expect(markup).toContain(en.badges[level]);
    expect(markup).toContain(`data-safety-level="${level}"`);
  });

  it('renders an unranked red card with direct install and independent MT label', () => {
    const markup = render(createElement(BotCard, {
      item,
      locale: 'en',
      boardType: 'all_time',
      navSource: 'board',
    }));

    expect(markup).toContain('Not ranked');
    expect(markup).toContain('Machine translation');
    expect(markup).toContain('Original Bot Name');
    expect(markup).toContain('href="https://x.ai/bot/red-1"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).not.toContain('raw_storage_key');
  });

  it('renders the exact red total and append-more action', () => {
    const markup = render(createElement(RedGroup, {
      items: [item],
      total: 51,
      hasMore: true,
      pending: false,
      onLoadMore: () => undefined,
      renderItem: (entry) => createElement('span', { key: entry.botId }, entry.name),
    }));

    expect(markup).toContain('High-risk bots (51)');
    expect(markup).toContain('Show 50 more');
    expect(markup).toContain('50 remaining');
  });
});
```

Create `tests/unit/leaderboard/outbound.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendOutboundBeacon } from '@/components/public/leaderboard/outbound';
import type { LeaderboardItemDTO } from '@/types/api-contract';

const item: LeaderboardItemDTO = {
  botId: 'bot-1', slug: 'bot-1', name: 'Bot', officialUrl: 'https://x.ai/bot/bot-1',
  summary: 'Summary', isSummaryMachineTranslated: false, rank: 4, rankDelta7d: null,
  isNew: false, displayScore: 80, safetyLevel: 'green', subTags: [], connectors: [],
  githubCitations: 0, xCitations: 0, rawUpvotes: 1, userUpvoted: false, userBookmarked: false,
};

afterEach(() => vi.unstubAllGlobals());

describe('sendOutboundBeacon', () => {
  it('sends the existing board payload without awaiting or adding PII', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });

    expect(sendOutboundBeacon(item, {
      locale: 'zh', boardType: 'new', navSource: 'filter',
    })).toBe(true);

    const [url, blob] = sendBeacon.mock.calls[0];
    expect(url).toBe('/api/v1/track/outbound');
    expect(blob.type).toBe('application/json');
    await expect(blob.text()).resolves.toBe(JSON.stringify({
      botId: 'bot-1',
      sourcePage: 'board',
      boardType: 'new',
      rankPosition: 4,
      navSource: 'filter',
      locale: 'zh',
    }));
  });

  it('returns false when beacon is unavailable or rejects', () => {
    vi.stubGlobal('navigator', {});
    expect(sendOutboundBeacon(item, {
      locale: 'en', boardType: 'all_time', navSource: 'board',
    })).toBe(false);

    vi.stubGlobal('navigator', { sendBeacon: () => { throw new Error('blocked'); } });
    expect(sendOutboundBeacon(item, {
      locale: 'en', boardType: 'all_time', navSource: 'board',
    })).toBe(false);
  });
});
```

Create `tests/unit/leaderboard/board-metadata.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBoardMetadata } from '@/components/public/leaderboard/board-metadata';

afterEach(() => vi.unstubAllEnvs());

describe('buildBoardMetadata', () => {
  it('uses absolute clean canonical and bilingual alternates', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'zh', board: 'new', searchParams: new URLSearchParams(), title: '新上榜', description: '说明',
    });

    expect(metadata.alternates).toEqual({
      canonical: 'http://127.0.0.1:3000/zh/new',
      languages: {
        en: 'http://127.0.0.1:3000/en/new',
        'zh-Hans': 'http://127.0.0.1:3000/zh/new',
        'x-default': 'http://127.0.0.1:3000/en/new',
      },
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it('keeps the clean canonical but sets noindex for filters and later pages', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
    const metadata = buildBoardMetadata({
      locale: 'en', board: 'trending', searchParams: new URLSearchParams('q=mail&redPage=2'),
      title: 'Trending', description: '说明',
    });

    expect(metadata.alternates?.canonical).toBe('http://127.0.0.1:3000/en/trending');
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});
```

- [ ] **Step 2: Run presentation tests and verify RED**

Run: `pnpm vitest run tests/unit/leaderboard/presentation.test.ts tests/unit/leaderboard/outbound.test.ts tests/unit/leaderboard/board-metadata.test.ts`

Expected: FAIL because the presentation, beacon, and metadata modules do not exist.

- [ ] **Step 3: Implement the non-blocking beacon helper**

Create `src/components/public/leaderboard/outbound.ts`:

```ts
import type {
  BoardType,
  LeaderboardItemDTO,
  Locale,
  OutboundTrackPayload,
} from '@/types/api-contract';

export interface OutboundBoardContext {
  locale: Locale;
  boardType: BoardType;
  navSource: 'board' | 'search' | 'filter';
}

export function sendOutboundBeacon(
  item: LeaderboardItemDTO,
  context: OutboundBoardContext,
): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;

  const payload: OutboundTrackPayload = {
    botId: item.botId,
    sourcePage: 'board',
    boardType: context.boardType,
    rankPosition: item.rank,
    navSource: context.navSource,
    locale: context.locale,
  };

  try {
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    return navigator.sendBeacon('/api/v1/track/outbound', blob);
  } catch {
    return false;
  }
}
```

- [ ] **Step 4: Implement badges, cards, red group, and state components**

Create `src/components/public/leaderboard/risk-badge.tsx`:

```tsx
import { useTranslations } from 'next-intl';
import type { SafetyLevel } from '@/types/api-contract';

const RISK_CLASSES: Record<SafetyLevel, string> = {
  green: 'bg-green-50 text-green-800 ring-green-200',
  yellow: 'bg-yellow-50 text-yellow-900 ring-yellow-200',
  gray: 'bg-neutral-100 text-neutral-700 ring-neutral-300',
  red: 'bg-red-50 text-red-800 ring-red-200',
};

export function RiskBadge({ level }: { level: SafetyLevel }) {
  const t = useTranslations('badges');
  return (
    <span
      data-safety-level={level}
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${RISK_CLASSES[level]}`}
    >
      {t(level)}
    </span>
  );
}
```

Create `src/components/public/leaderboard/bot-card.tsx`:

```tsx
import { useTranslations } from 'next-intl';
import type { BoardType, LeaderboardItemDTO, Locale } from '@/types/api-contract';
import { sendOutboundBeacon, type OutboundBoardContext } from './outbound';
import { RiskBadge } from './risk-badge';

export interface BotCardProps {
  item: LeaderboardItemDTO;
  locale: Locale;
  boardType: BoardType;
  navSource: OutboundBoardContext['navSource'];
}

export function BotCard({ item, locale, boardType, navSource }: BotCardProps) {
  const t = useTranslations('board');
  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
  const percent = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'percent',
    maximumFractionDigits: 1,
  });

  return (
    <article
      data-bot-id={item.botId}
      data-safety-level={item.safetyLevel}
      data-rank={item.rank ?? 'none'}
      className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-neutral-600">
          {item.rank === null ? t('notRanked') : t('rank', { rank: item.rank })}
        </span>
        {item.rank !== null && item.rankDelta7d !== null && item.rankDelta7d > 0 && (
          <span className="text-xs text-green-700">{t('rankUp', { count: item.rankDelta7d })}</span>
        )}
        {item.rank !== null && item.rankDelta7d !== null && item.rankDelta7d < 0 && (
          <span className="text-xs text-red-700">{t('rankDown', { count: Math.abs(item.rankDelta7d) })}</span>
        )}
        {item.rank !== null && item.rankDelta7d === 0 && (
          <span className="text-xs text-neutral-500">{t('rankSame')}</span>
        )}
        {item.isNew && <span className="text-xs font-bold text-blue-700">{t('new')}</span>}
        <RiskBadge level={item.safetyLevel} />
      </div>

      <h3 className="mt-3 text-lg font-bold text-neutral-900">{item.name}</h3>
      <p className="mt-1 text-sm leading-6 text-neutral-700">{item.summary}</p>
      {item.isSummaryMachineTranslated && (
        <span className="mt-1 inline-block text-xs text-neutral-500">{t('machineTranslated')}</span>
      )}

      <div className="mt-3 flex flex-wrap gap-2 text-xs text-neutral-600">
        {item.connectors.map((connector) => (
          <span key={connector.key} className="rounded bg-neutral-100 px-2 py-1">{connector.name}</span>
        ))}
        {item.subTags.map((tag) => (
          <span key={tag} className="rounded bg-neutral-100 px-2 py-1">{t('ruleLabel', { ruleId: tag })}</span>
        ))}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-neutral-600 sm:grid-cols-4">
        <div><dt>{t('score')}</dt><dd className="font-semibold text-neutral-900">{item.displayScore.toFixed(1)}</dd></div>
        <div><dt>{t('votes')}</dt><dd className="font-semibold text-neutral-900">{number.format(item.rawUpvotes)}</dd></div>
        <div><dt>{t('githubCitations')}</dt><dd className="font-semibold text-neutral-900">{number.format(item.githubCitations)}</dd></div>
        <div><dt>{t('xCitations')}</dt><dd className="font-semibold text-neutral-900">{number.format(item.xCitations)}</dd></div>
        {item.weeklyGrowthRate !== null && item.weeklyGrowthRate !== undefined && (
          <div><dt>{t('weeklyGrowth')}</dt><dd className="font-semibold text-neutral-900">{percent.format(item.weeklyGrowthRate)}</dd></div>
        )}
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {item.userUpvoted && <span className="text-xs text-blue-700">{t('voted')}</span>}
        {item.userBookmarked && <span className="text-xs text-blue-700">{t('bookmarked')}</span>}
        <a
          href={item.officialUrl}
          target="_blank"
          rel="noopener"
          onClick={() => sendOutboundBeacon(item, { locale, boardType, navSource })}
          className="ml-auto rounded-md bg-neutral-900 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {t('install')}
        </a>
      </div>
    </article>
  );
}
```

Create `src/components/public/leaderboard/red-group.tsx`:

```tsx
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { LeaderboardItemDTO } from '@/types/api-contract';

export interface RedGroupProps {
  items: LeaderboardItemDTO[];
  total: number;
  hasMore: boolean;
  pending: boolean;
  onLoadMore: () => void;
  renderItem: (item: LeaderboardItemDTO) => ReactNode;
}

export function RedGroup({ items, total, hasMore, pending, onLoadMore, renderItem }: RedGroupProps) {
  const t = useTranslations('board');
  if (total === 0) return null;

  const remaining = Math.max(0, total - items.length);
  const nextCount = Math.min(50, remaining);
  return (
    <section aria-labelledby="high-risk-heading" className="mt-8 border-t-4 border-red-200 pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="high-risk-heading" className="text-xl font-bold text-red-900">{t('redGroup', { total })}</h2>
        <p className="text-sm text-neutral-600">{t('redRemaining', { count: remaining })}</p>
      </div>
      <p className="mt-1 text-sm text-neutral-600">{t('redExplanation')}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">{items.map(renderItem)}</div>
      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={pending}
          className="mt-4 rounded-md border border-red-300 px-4 py-2 text-sm font-semibold text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? t('loading') : t('showMoreRed', { count: nextCount })}
        </button>
      )}
    </section>
  );
}
```

Create `src/components/public/leaderboard/board-states.tsx`:

```tsx
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { BoardErrorCode } from './board-state';

export function BoardSkeleton() {
  const t = useTranslations('board');
  return (
    <div aria-busy="true" role="status" aria-label={t('loading')} className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} aria-hidden="true" className="h-48 animate-pulse rounded-xl bg-neutral-100" />
      ))}
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}

export function BoardEmpty({ filtered }: { filtered: boolean }) {
  const t = useTranslations('board');
  return <p className="rounded-lg bg-neutral-50 p-6 text-center text-neutral-600">{t(filtered ? 'emptyFiltered' : 'emptyBoard')}</p>;
}

export function BoardError({
  code,
  onRetry,
  compact = false,
}: {
  code: BoardErrorCode;
  onRetry: () => void;
  compact?: boolean;
}) {
  const t = useTranslations('board');
  return (
    <div role="alert" className={`rounded-lg border border-red-200 bg-red-50 p-4 ${compact ? 'mb-4' : 'py-8 text-center'}`}>
      <p className="text-sm text-red-900">{t(`errors.${code}`)}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
      >
        {t('retry')}
      </button>
    </div>
  );
}

export function BoardNotice({ children }: { children: ReactNode }) {
  return <p role="status" className="mb-4 rounded-lg bg-yellow-50 px-4 py-3 text-sm text-yellow-900">{children}</p>;
}
```

- [ ] **Step 5: Implement metadata policy**

Create `src/components/public/leaderboard/board-metadata.ts`:

```ts
import type { Metadata } from 'next';
import type { Locale } from '@/types/api-contract';
import { boardHref, shouldNoindexBoard, type BoardRoute } from './board-query';

function absoluteUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'http://127.0.0.1:3000';
  return new URL(path, base).toString();
}

export function buildBoardMetadata(input: {
  locale: Locale;
  board: BoardRoute;
  searchParams: URLSearchParams;
  title: string;
  description: string;
}): Metadata {
  const canonical = absoluteUrl(boardHref(input.locale, input.board));
  return {
    title: input.title,
    description: input.description,
    alternates: {
      canonical,
      languages: {
        en: absoluteUrl(boardHref('en', input.board)),
        'zh-Hans': absoluteUrl(boardHref('zh', input.board)),
        'x-default': absoluteUrl(boardHref('en', input.board)),
      },
    },
    robots: shouldNoindexBoard(input.searchParams)
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}
```

- [ ] **Step 6: Add exact bilingual board copy**

Merge these root objects into `messages/en.json`, preserving `meta`, `nav`, `badges`, `home`, and `footer`:

```json
"board": {
  "allTimeTitle": "All Bots",
  "newTitle": "New",
  "trendingTitle": "Trending",
  "searchLabel": "Search bots",
  "searchPlaceholder": "Search bots, authors, connectors",
  "filters": "Filters",
  "connectors": "Connectors",
  "categories": "Category",
  "allCategories": "All categories",
  "onlyLowRisk": "Low risk only",
  "hideInsufficient": "Hide insufficient info",
  "routine": "Routine",
  "routineAny": "Any",
  "routineYes": "Has a routine",
  "routineNo": "No routine",
  "clearFilters": "Clear filters",
  "results": "{total} bots",
  "previous": "Previous",
  "next": "Next",
  "page": "Page {page}",
  "pagination": "Leaderboard pages",
  "tabs": "Leaderboard boards",
  "redGroup": "High-risk bots ({total})",
  "redExplanation": "These bots are not ranked and do not affect leaderboard positions.",
  "redRemaining": "{count} remaining",
  "showMoreRed": "Show {count} more",
  "rank": "Rank {rank}",
  "notRanked": "Not ranked",
  "new": "NEW",
  "rankUp": "Up {count} in 7 days",
  "rankDown": "Down {count} in 7 days",
  "rankSame": "No change in 7 days",
  "score": "Score",
  "votes": "Votes",
  "githubCitations": "GitHub citations",
  "xCitations": "X citations",
  "weeklyGrowth": "Weekly growth",
  "voted": "Voted",
  "bookmarked": "Bookmarked",
  "machineTranslated": "Machine translation",
  "ruleLabel": "Rule {ruleId}",
  "install": "Install on x.ai",
  "loading": "Loading leaderboard…",
  "emptyBoard": "No bots on the board yet.",
  "emptyFiltered": "No bots match these filters.",
  "retry": "Retry",
  "stale": "Data may be out of date.",
  "trendingClosed": "Trending is not open yet.",
  "snapshot": "Snapshot {date} · revision {revision}",
  "updated": "Updated {time} UTC",
  "errors": {
    "invalid_request": "The request is invalid. Please reset the filters.",
    "unauthenticated": "Authentication is required for personal state.",
    "forbidden": "This request is not allowed.",
    "not_found": "The requested board was not found.",
    "conflict": "The board changed. Please retry.",
    "not_appealable": "This action is not available.",
    "invalid_rule": "The selected rule is invalid.",
    "manual_verification_required": "Manual review is required.",
    "rate_limited": "Too many requests. Please try again shortly.",
    "snapshot_unavailable": "Today’s leaderboard snapshot is not available yet.",
    "service_unavailable": "The leaderboard is temporarily unavailable.",
    "internal_error": "The leaderboard could not be loaded.",
    "network": "The leaderboard could not be reached. Check your connection and retry."
  }
}
```

Merge these root objects into `messages/zh.json`, preserving existing namespaces:

```json
"board": {
  "allTimeTitle": "总榜",
  "newTitle": "新上榜",
  "trendingTitle": "本周飙升",
  "searchLabel": "搜索 Bot",
  "searchPlaceholder": "搜索 Bot、作者或连接器",
  "filters": "筛选",
  "connectors": "连接器",
  "categories": "分类",
  "allCategories": "全部分类",
  "onlyLowRisk": "仅看低风险",
  "hideInsufficient": "隐藏信息不足",
  "routine": "例行流程",
  "routineAny": "不限",
  "routineYes": "有例行流程",
  "routineNo": "无例行流程",
  "clearFilters": "清除筛选",
  "results": "{total} 个 Bot",
  "previous": "上一页",
  "next": "下一页",
  "page": "第 {page} 页",
  "pagination": "排行榜分页",
  "tabs": "排行榜页签",
  "redGroup": "高风险 Bot（{total}）",
  "redExplanation": "这些 Bot 不参与排名，也不影响其他 Bot 的名次。",
  "redRemaining": "剩余 {count} 个",
  "showMoreRed": "再显示 {count} 个",
  "rank": "第 {rank} 名",
  "notRanked": "不参与排名",
  "new": "NEW",
  "rankUp": "7 日内上升 {count} 名",
  "rankDown": "7 日内下降 {count} 名",
  "rankSame": "7 日内名次不变",
  "score": "展示分",
  "votes": "投票",
  "githubCitations": "GitHub 引用",
  "xCitations": "X 引用",
  "weeklyGrowth": "周增长",
  "voted": "已投票",
  "bookmarked": "已收藏",
  "machineTranslated": "机器翻译",
  "ruleLabel": "规则 {ruleId}",
  "install": "前往 x.ai 安装",
  "loading": "正在加载排行榜…",
  "emptyBoard": "还没有 Bot 上榜。",
  "emptyFiltered": "没有符合这些筛选条件的 Bot。",
  "retry": "重试",
  "stale": "数据可能已过期。",
  "trendingClosed": "本周飙升榜尚未开放。",
  "snapshot": "快照 {date} · 版本 {revision}",
  "updated": "更新时间 {time} UTC",
  "errors": {
    "invalid_request": "请求无效，请重置筛选条件。",
    "unauthenticated": "查看个人状态需要登录。",
    "forbidden": "不允许此请求。",
    "not_found": "未找到所需榜单。",
    "conflict": "榜单状态已变化，请重试。",
    "not_appealable": "此操作当前不可用。",
    "invalid_rule": "所选规则无效。",
    "manual_verification_required": "需要人工复核。",
    "rate_limited": "请求过于频繁，请稍后重试。",
    "snapshot_unavailable": "今日榜单快照尚未生成。",
    "service_unavailable": "排行榜服务暂时不可用。",
    "internal_error": "排行榜加载失败。",
    "network": "无法连接排行榜，请检查网络后重试。"
  }
}
```

- [ ] **Step 7: Run presentation tests and verify GREEN**

Run: `pnpm vitest run tests/unit/leaderboard/presentation.test.ts tests/unit/leaderboard/outbound.test.ts tests/unit/leaderboard/board-metadata.test.ts`

Expected: PASS with exact badge text, direct install markup, unranked red cards, exact red totals, safe beacon behavior, canonical/hreflang, and noindex boundaries.

- [ ] **Step 8: Run static checks for the new presentation layer**

Run: `pnpm typecheck && pnpm lint`

Expected: PASS with no type errors or ESLint errors.

---

### Task 5: Implement client board controls, request lifecycle, and authenticated hydration

**Files:**
- Create: `src/components/public/leaderboard/use-board-data.ts`
- Create: `src/components/public/leaderboard/board-controls.tsx`
- Create: `src/components/public/leaderboard/board-tabs.tsx`
- Create: `src/components/public/leaderboard/board-view.tsx`

**Interfaces:**
- Consumes: Task 3 query/client/reducer APIs, Task 4 presentation components, `useSession` from `next-auth/react`, and localized `useRouter` from `@/i18n/navigation`.
- Produces:
  - `useBoardData(initialData, initialError?): { state: BoardDataState; load(query, mode?): Promise<void> }`
  - `<BoardControls query filters searchValue onSearchChange onChange />`
  - `<BoardTabs locale board />`
  - `<BoardView locale board initialData initialError initialQuery initialFilters />`.

- [ ] **Step 1: Implement the request lifecycle hook**

Create `src/components/public/leaderboard/use-board-data.ts`:

```ts
'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { LeaderboardQuery, LeaderboardResponseDTO } from '@/types/api-contract';
import { PublicApiClientError, fetchLeaderboard } from '@/lib/public-api/client';
import {
  boardDataReducer,
  initialBoardDataState,
  type BoardDataState,
  type BoardErrorCode,
  type BoardLoadMode,
} from './board-state';

export function useBoardData(
  initialData: LeaderboardResponseDTO | null,
  initialError: BoardErrorCode | null = null,
): {
  state: BoardDataState;
  load: (query: LeaderboardQuery, mode?: BoardLoadMode) => Promise<void>;
} {
  const [state, dispatch] = useReducer(
    boardDataReducer,
    initialData,
    (data) => initialBoardDataState(data, initialError),
  );
  const requestId = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (query: LeaderboardQuery, mode: BoardLoadMode = 'replace') => {
    const id = ++requestId.current;
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    dispatch({ type: 'request', requestId: id });

    try {
      const data = await fetchLeaderboard(query, nextController.signal);
      dispatch({ type: 'success', requestId: id, mode, data });
    } catch (error) {
      if (nextController.signal.aborted) return;
      dispatch({
        type: 'failure',
        requestId: id,
        error: error instanceof PublicApiClientError ? error.code : 'network',
      });
    }
  }, []);

  useEffect(() => () => controller.current?.abort(), []);
  return { state, load };
}
```

- [ ] **Step 2: Implement filter controls**

Create `src/components/public/leaderboard/board-controls.tsx`:

```tsx
'use client';

import { useTranslations } from 'next-intl';
import type { LeaderboardQuery, PublicFiltersDTO } from '@/types/api-contract';

export interface BoardControlsProps {
  query: LeaderboardQuery;
  filters: PublicFiltersDTO;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onChange: (query: LeaderboardQuery) => void;
}

export function BoardControls({
  query,
  filters,
  searchValue,
  onSearchChange,
  onChange,
}: BoardControlsProps) {
  const t = useTranslations('board');
  const selectedConnectors = query.connectors ?? [];

  const toggleConnector = (key: string) => {
    const exists = selectedConnectors.includes(key);
    if (!exists && selectedConnectors.length >= 20) return;
    onChange({
      ...query,
      connectors: exists
        ? selectedConnectors.filter((connector) => connector !== key)
        : [...selectedConnectors, key].sort(),
      page: 1,
      redPage: 1,
    });
  };

  return (
    <section aria-labelledby="board-filters-heading" className="mt-6 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      <h2 id="board-filters-heading" className="text-sm font-semibold text-neutral-900">{t('filters')}</h2>
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(16rem,2fr)_minmax(12rem,1fr)_minmax(12rem,1fr)]">
        <div>
          <label htmlFor="board-search" className="block text-sm font-medium text-neutral-700">{t('searchLabel')}</label>
          <input
            id="board-search"
            type="search"
            value={searchValue}
            maxLength={100}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('searchPlaceholder')}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
        </div>
        <div>
          <label htmlFor="board-category" className="block text-sm font-medium text-neutral-700">{t('categories')}</label>
          <select
            id="board-category"
            value={query.category ?? ''}
            onChange={(event) => onChange({
              ...query,
              category: event.target.value || undefined,
              page: 1,
              redPage: 1,
            })}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <option value="">{t('allCategories')}</option>
            {filters.categories.map((category) => (
              <option key={category.key} value={category.key}>{category.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="board-routine" className="block text-sm font-medium text-neutral-700">{t('routine')}</label>
          <select
            id="board-routine"
            value={query.hasRoutine === undefined ? 'any' : String(query.hasRoutine)}
            onChange={(event) => onChange({
              ...query,
              hasRoutine: event.target.value === 'any' ? undefined : event.target.value === 'true',
              page: 1,
              redPage: 1,
            })}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <option value="any">{t('routineAny')}</option>
            <option value="true">{t('routineYes')}</option>
            <option value="false">{t('routineNo')}</option>
          </select>
        </div>
      </div>

      <fieldset className="mt-4">
        <legend className="text-sm font-medium text-neutral-700">{t('connectors')}</legend>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {filters.connectors.map((connector) => {
            const checked = selectedConnectors.includes(connector.key);
            return (
              <label key={connector.key} className="inline-flex items-center gap-2 text-sm text-neutral-700">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && selectedConnectors.length >= 20}
                  onChange={() => toggleConnector(connector.key)}
                  className="rounded border-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                />
                {connector.name}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={query.onlyLowRisk === true}
            onChange={(event) => onChange({ ...query, onlyLowRisk: event.target.checked, page: 1, redPage: 1 })}
            className="rounded border-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
          {t('onlyLowRisk')}
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={query.hideInsufficient === true}
            onChange={(event) => onChange({ ...query, hideInsufficient: event.target.checked, page: 1, redPage: 1 })}
            className="rounded border-neutral-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
          {t('hideInsufficient')}
        </label>
        <button
          type="button"
          onClick={() => onChange({
            board: query.board,
            locale: query.locale,
            page: 1,
            redPage: 1,
            pageSize: 50,
          })}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-semibold text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {t('clearFilters')}
        </button>
      </div>
    </section>
  );
}
```

- [ ] **Step 3: Implement board tabs**

Create `src/components/public/leaderboard/board-tabs.tsx`:

```tsx
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/types/api-contract';
import { boardHref, type BoardRoute } from './board-query';

export function BoardTabs({ locale, board }: { locale: Locale; board: BoardRoute }) {
  const t = useTranslations('board');
  const tabs: { board: BoardRoute; label: string }[] = [
    { board: 'all_time', label: t('allTimeTitle') },
    { board: 'new', label: t('newTitle') },
    { board: 'trending', label: t('trendingTitle') },
  ];

  return (
    <nav aria-label={t('tabs')} className="flex gap-2 overflow-x-auto">
      {tabs.map((tab) => (
        <Link
          key={tab.board}
          href={boardHref(locale, tab.board)}
          aria-current={board === tab.board ? 'page' : undefined}
          className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            board === tab.board ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-700'
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
```

- [ ] **Step 4: Implement the Client Component orchestration**

Create `src/components/public/leaderboard/board-view.tsx`:

```tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import type {
  LeaderboardQuery,
  LeaderboardResponseDTO,
  Locale,
  PublicFiltersDTO,
} from '@/types/api-contract';
import {
  boardHref,
  hasActiveBoardFilters,
  parseBoardQuery,
  type BoardRoute,
} from './board-query';
import { BoardControls } from './board-controls';
import { BoardSkeleton } from './board-states';
import { BoardEmpty, BoardError, BoardNotice } from './board-states';
import { BoardTabs } from './board-tabs';
import { BotCard } from './bot-card';
import { RedGroup } from './red-group';
import type { BoardErrorCode, BoardLoadMode } from './board-state';
import { useBoardData } from './use-board-data';

export interface BoardViewProps {
  locale: Locale;
  board: BoardRoute;
  initialData: LeaderboardResponseDTO | null;
  initialError: BoardErrorCode | null;
  initialQuery: LeaderboardQuery;
  initialFilters: PublicFiltersDTO;
}

export function BoardView({
  locale,
  board,
  initialData,
  initialError,
  initialQuery,
  initialFilters,
}: BoardViewProps) {
  const t = useTranslations('board');
  const router = useRouter();
  const { data: session, status } = useSession();
  const [query, setQuery] = useState(initialQuery);
  const [searchValue, setSearchValue] = useState(initialQuery.q ?? '');
  const queryRef = useRef(query);
  queryRef.current = query;
  const { state, load } = useBoardData(initialData, initialError);
  const firstEffect = useRef(true);
  const hydratedUser = useRef<string | null>(null);
  const previousSessionStatus = useRef(status);
  const retryMode = useRef<BoardLoadMode>('replace');
  const requestedHref = useRef(boardHref(locale, board, initialQuery));

  const updateQuery = useCallback((next: LeaderboardQuery) => {
    queryRef.current = next;
    retryMode.current = 'replace';
    requestedHref.current = boardHref(locale, board, next);
    setQuery(next);
    setSearchValue(next.q ?? '');
    router.replace(requestedHref.current, { scroll: false });
    void load(next, 'replace');
  }, [board, locale, load, router]);

  useEffect(() => {
    if (firstEffect.current) {
      firstEffect.current = false;
      if (initialData === null && initialError === null) void load(queryRef.current, 'replace');
    }
  }, [initialData, initialError, load]);

  useEffect(() => {
    const incomingHref = boardHref(locale, board, initialQuery);
    if (incomingHref === requestedHref.current) return;
    requestedHref.current = incomingHref;
    queryRef.current = initialQuery;
    retryMode.current = 'replace';
    setQuery(initialQuery);
    setSearchValue(initialQuery.q ?? '');
    void load(initialQuery, 'replace');
  }, [board, initialQuery, load, locale]);

  useEffect(() => {
    const normalized = searchValue.trim();
    if (normalized === (queryRef.current.q ?? '')) return;
    const timer = window.setTimeout(() => {
      updateQuery({
        ...queryRef.current,
        q: normalized || undefined,
        page: 1,
        redPage: 1,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchValue, updateQuery]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseBoardQuery(
        new URLSearchParams(window.location.search),
        locale,
        board,
      );
      updateQuery(parsed.query);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [board, locale, updateQuery]);

  useEffect(() => {
    const userId = status === 'authenticated' ? session?.user.id ?? null : null;
    if (status === 'authenticated' && userId && hydratedUser.current !== userId) {
      hydratedUser.current = userId;
      retryMode.current = 'personalize';
      void load(queryRef.current, 'personalize');
    } else if (status === 'unauthenticated' && previousSessionStatus.current === 'authenticated') {
      hydratedUser.current = null;
      retryMode.current = 'replace';
      void load(queryRef.current, 'replace');
    }
    previousSessionStatus.current = status;
  }, [load, session?.user.id, status]);

  const loadMoreRed = () => {
    if (state.pending) return;
    const next = { ...queryRef.current, redPage: queryRef.current.redPage + 1 };
    queryRef.current = next;
    retryMode.current = 'appendRed';
    requestedHref.current = boardHref(locale, board, next);
    setQuery(next);
    router.replace(requestedHref.current, { scroll: false });
    void load(next, 'appendRed');
  };

  const retry = () => {
    void load(queryRef.current, retryMode.current);
  };
  const data = state.data;
  const filtered = hasActiveBoardFilters(query);
  const navSource = query.q ? 'search' : filtered ? 'filter' : 'board';
  const title = board === 'all_time'
    ? t('allTimeTitle')
    : board === 'new'
      ? t('newTitle')
      : t('trendingTitle');
  const trendingClosed = board === 'trending' && data?.trendingMode === 'closed';
  const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
  const timeFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <BoardTabs locale={locale} board={board} />
      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold text-neutral-900">{title}</h1>
        {data && <p className="text-sm text-neutral-500">{t('results', { total: data.total + data.collapsedRedTotal })}</p>}
      </div>

      <BoardControls
        query={query}
        filters={initialFilters}
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        onChange={updateQuery}
      />

      {state.stale && data && <BoardNotice>{t('stale')}</BoardNotice>}
      {state.error && data && <BoardError code={state.error} onRetry={retry} compact />}
      {!data && state.pending && <BoardSkeleton />}
      {!data && state.error && <BoardError code={state.error} onRetry={retry} />}

      {data && trendingClosed && <BoardNotice>{t('trendingClosed')}</BoardNotice>}
      {data && !trendingClosed && (
        <>
          {data.items.length > 0 ? (
            <section aria-label={title} className="mt-6 grid gap-4 md:grid-cols-2">
              {data.items.map((item) => (
                <BotCard
                  key={item.botId}
                  item={item}
                  locale={locale}
                  boardType={data.boardType}
                  navSource={navSource}
                />
              ))}
            </section>
          ) : (
            <div className="mt-6"><BoardEmpty filtered={filtered} /></div>
          )}

          <nav aria-label={t('pagination')} className="mt-6 flex items-center justify-center gap-4">
            <button
              type="button"
              disabled={query.page <= 1 || state.pending}
              onClick={() => updateQuery({ ...query, page: query.page - 1, redPage: 1 })}
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('previous')}
            </button>
            <span aria-current="page" className="text-sm text-neutral-700">{t('page', { page: query.page })}</span>
            <button
              type="button"
              disabled={!data.hasMore || state.pending}
              onClick={() => updateQuery({ ...query, page: query.page + 1, redPage: 1 })}
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('next')}
            </button>
          </nav>

          <RedGroup
            items={data.collapsedRedItems}
            total={data.collapsedRedTotal}
            hasMore={data.collapsedRedHasMore}
            pending={state.pending}
            onLoadMore={loadMoreRed}
            renderItem={(item) => (
              <BotCard
                key={item.botId}
                item={item}
                locale={locale}
                boardType={data.boardType}
                navSource={navSource}
              />
            )}
          />

          <footer className="mt-8 text-xs text-neutral-500">
            <p>{t('snapshot', {
              date: dateFormatter.format(new Date(`${data.snapshotDate}T00:00:00.000Z`)),
              revision: data.revision,
            })}</p>
            <p>{t('updated', { time: timeFormatter.format(new Date(data.updatedAtUtc)) })}</p>
          </footer>
        </>
      )}
    </main>
  );
}
```

- [ ] **Step 5: Run foundation/static checks and verify GREEN**

Run: `pnpm vitest run tests/unit/leaderboard/board-query.test.ts tests/unit/public-api/client.test.ts tests/unit/leaderboard/board-state.test.ts tests/unit/leaderboard/presentation.test.ts tests/unit/leaderboard/outbound.test.ts tests/unit/leaderboard/board-metadata.test.ts && pnpm typecheck && pnpm lint`

Expected: PASS. The board is not mounted until Task 6; browser behavior is verified by the failing-then-green Chromium suite there.

---

### Task 6: Mount SSR/ISR board routes and add Chromium E2E acceptance

**Files:**
- Create: `src/components/public/leaderboard/board-page.tsx`
- Modify: `src/app/[locale]/page.tsx`
- Create: `src/app/[locale]/new/page.tsx`
- Create: `src/app/[locale]/trending/page.tsx`
- Modify: `package.json:7-24`
- Create: `playwright.config.ts`
- Create: `tests/e2e/fixtures/leaderboard.ts`
- Create: `tests/e2e/leaderboard.spec.ts`
- Create: `tests/e2e/leaderboard-states.spec.ts`

**Interfaces:**
- Consumes: `getLeaderboard`, `getPublicFilters`, `LeaderboardQuerySchema`, `BoardView`, `buildBoardMetadata`, and T-08 `SessionProvider`.
- Produces: `/en`, `/zh`, `/en/new`, `/zh/new`, `/en/trending`, `/zh/trending`; `revalidate = 300`; clean SSR DTOs; filtered-entry skeletons; `pnpm test:e2e`.

- [ ] **Step 1: Add the local Chromium configuration and script**

Add only this script to `package.json`:

```json
"test:e2e": "playwright test"
```

Create `playwright.config.ts`:

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:3000/en',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
```

- [ ] **Step 2: Add typed E2E fixtures and mock helpers**

Create `tests/e2e/fixtures/leaderboard.ts`:

```ts
import type { BrowserContext, Page } from '@playwright/test';
import type {
  LeaderboardItemDTO,
  LeaderboardResponseDTO,
  SafetyLevel,
} from '@/types/api-contract';

export function botItem(
  botId: string,
  rank: number | null,
  safetyLevel: SafetyLevel = rank === null ? 'red' : 'green',
): LeaderboardItemDTO {
  return {
    botId,
    slug: botId,
    name: `Bot ${botId}`,
    officialUrl: `https://x.ai/bot/${botId}`,
    summary: `Summary for ${botId}`,
    isSummaryMachineTranslated: false,
    rank,
    rankDelta7d: rank === null ? null : 1,
    isNew: false,
    displayScore: rank === null ? 10 : 100 - rank,
    safetyLevel,
    subTags: [],
    connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
    githubCitations: 2,
    xCitations: 3,
    rawUpvotes: 7,
    userUpvoted: false,
    userBookmarked: false,
  };
}

export function boardDto(overrides: Partial<LeaderboardResponseDTO> = {}): LeaderboardResponseDTO {
  return {
    snapshotDate: '2026-11-25',
    revision: 2,
    updatedAtUtc: '2026-11-25T11:30:00.000Z',
    boardType: 'all_time',
    trendingMode: 'closed',
    xDataCutoffDate: '2026-11-24',
    items: [botItem('bot-1', 1)],
    collapsedRedItems: [botItem('red-1', null)],
    total: 1,
    hasMore: false,
    collapsedRedTotal: 1,
    collapsedRedHasMore: false,
    collapsedRedPage: 1,
    ...overrides,
  };
}

export interface MockBoardResult {
  status?: number;
  body: unknown;
}

export async function mockLeaderboard(
  page: Page,
  handler: (url: URL) => MockBoardResult | Promise<MockBoardResult>,
): Promise<void> {
  await page.route('**/api/v1/leaderboard?**', async (route) => {
    const result = await handler(new URL(route.request().url()));
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
}

export async function blockExternalRequests(context: BrowserContext, baseURL: string): Promise<void> {
  const allowedOrigin = new URL(baseURL).origin;
  await context.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin !== allowedOrigin) {
      await route.abort();
      return;
    }
    await route.continue();
  });
}
```

- [ ] **Step 3: Write board behavior E2E tests**

Create `tests/e2e/leaderboard.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('renders clean bilingual boards with canonical metadata and no anonymous board refetch', async ({ page, baseURL }) => {
  const boardRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/leaderboard')) boardRequests.push(request.url());
  });

  await page.goto('/en');
  await expect(page.getByRole('heading', { level: 1, name: 'All Bots' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en`);
  await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', `${baseURL}/zh`);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${baseURL}/en`);
  expect(boardRequests).toHaveLength(0);

  await page.goto('/en/new');
  await expect(page.getByRole('heading', { level: 1, name: 'New' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/new`);

  await page.goto('/zh/trending');
  await expect(page.getByRole('heading', { level: 1, name: '本周飙升' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/zh/trending`);
});

test('routes the T-08 global header search into the board with noindex', async ({ page, baseURL }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en');
  const globalSearch = page.getByRole('banner').getByPlaceholder('Search bots, authors, connectors');
  await globalSearch.fill('gmail');
  await globalSearch.press('Enter');

  await expect(page).toHaveURL(/q=gmail/);
  await expect(page.getByRole('searchbox', { name: 'Search bots' })).toHaveValue('gmail');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en`);
});

test('marks filtered and paged entries noindex while keeping the clean canonical', async ({ page, baseURL }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en?q=mail&connectors=gmail&category=dev&page=2&redPage=3');

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en`);
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
});

test('debounces search, preserves filters, and sends current context with pagination', async ({ page }) => {
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    return { body: boardDto({ total: 51, hasMore: true }) };
  });

  await page.goto('/en?category=dev');
  const search = page.getByRole('searchbox', { name: 'Search bots' });
  await search.fill('Mail');
  await expect.poll(() => requests.some((url) => url.searchParams.get('q') === 'Mail')).toBe(true);
  await expect(page).toHaveURL(/q=Mail/);

  await page.getByRole('checkbox', { name: 'Gmail' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('page')).toBe('2');

  const latest = requests.at(-1);
  expect(latest?.searchParams.get('q')).toBe('Mail');
  expect(latest?.searchParams.getAll('connectors')).toEqual(['gmail']);
  expect(latest?.searchParams.get('category')).toBe('dev');
  expect(latest?.searchParams.get('redPage')).toBeNull();
});

test('shows the exact red total, never ranks red cards, and appends the next red page', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: redItems.slice(start, start + 50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });

  await page.goto('/en?q=red&page=2');
  await expect(page.getByRole('heading', { name: 'High-risk bots (51)' })).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(50);
  await expect(page.locator('[data-bot-id="red-1"]')).toContainText('Not ranked');

  await page.getByRole('button', { name: 'Show 50 more' }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(51);
  expect(requests.at(-1)?.searchParams.get('redPage')).toBe('2');
  expect(requests.at(-1)?.searchParams.get('page')).toBe('2');
  expect(requests.at(-1)?.searchParams.get('q')).toBe('red');
});

test('hydrates authenticated vote/bookmark flags through the existing session and API', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      user: { id: 'user-1', name: 'Test User', role: 'user' },
      expires: new Date(Date.now() + 86_400_000).toISOString(),
    }),
  }));
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{ ...botItem('bot-1', 1), userUpvoted: true, userBookmarked: true }],
    }),
  }));

  await page.goto('/en?q=personal');
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card).toContainText('Voted');
  await expect(card).toContainText('Bookmarked');
});

test('uses a direct official install link and sends a non-blocking beacon', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.route('https://x.ai/bot/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Mock official install page</title>',
  }));
  let beaconPayload: unknown;
  await page.route('**/api/v1/track/outbound', async (route) => {
    beaconPayload = route.request().postDataJSON();
    await route.fulfill({ status: 204, body: '' });
  });

  await page.goto('/en?q=install');
  const link = page.getByRole('link', { name: 'Install on x.ai' });
  await expect(link).toHaveAttribute('href', 'https://x.ai/bot/bot-1');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');

  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect.poll(() => beaconPayload).toMatchObject({
    botId: 'bot-1',
    sourcePage: 'board',
    boardType: 'all_time',
    rankPosition: 1,
    navSource: 'search',
    locale: 'en',
  });
  expect(new URL(popup.url()).href).toBe('https://x.ai/bot/bot-1');
  await popup.close();
});

test('continues official navigation when outbound tracking fails', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.route('https://x.ai/bot/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Mock official install page</title>',
  }));
  await page.route('**/api/v1/track/outbound', (route) => route.abort());

  await page.goto('/en?q=install');
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'Install on x.ai' }).click(),
  ]);

  await expect.poll(() => popup.url()).toBe('https://x.ai/bot/bot-1');
  await popup.close();
});

test('keeps Chinese static labels and icon-plus-text risk badges', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [
        { ...botItem('green', 1, 'green'), isSummaryMachineTranslated: true },
        botItem('yellow', 2, 'yellow'),
        botItem('gray', 3, 'gray'),
      ],
      collapsedRedItems: [botItem('red', null, 'red')],
      total: 3,
      collapsedRedTotal: 1,
    }),
  }));

  await page.goto('/zh?q=risk');
  await expect(page.getByText('🟢 BotHot 审计 · 低风险')).toBeVisible();
  await expect(page.getByText('🟡 BotHot 审计 · 中风险')).toBeVisible();
  await expect(page.getByText('⚪ BotHot 审计 · 信息不足')).toBeVisible();
  await expect(page.getByText('🔴 BotHot 审计 · 高风险')).toBeVisible();
  await expect(page.locator('[data-bot-id="green"]')).toContainText('机器翻译');
});
```

- [ ] **Step 4: Write state/race/accessibility E2E tests**

Create `tests/e2e/leaderboard-states.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('shows a skeleton for a filtered first load and a retryable first-load error', async ({ page }) => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await mockLeaderboard(page, async () => {
    await gate;
    return { body: boardDto() };
  });

  await page.goto('/en?q=slow');
  await expect(page.getByRole('status', { name: 'Loading leaderboard…' })).toBeVisible();
  release?.();
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();

  await mockLeaderboard(page, () => ({
    status: 503,
    body: { error: { code: 'service_unavailable', message: 'private detail' } },
  }));
  await page.goto('/en?q=error');
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByText('No bots on the board yet.')).toHaveCount(0);
  await expect(page.getByText('private detail')).toHaveCount(0);
});

test('recovers from a first-load error when retry succeeds', async ({ page }) => {
  let fail = true;
  await mockLeaderboard(page, () => fail
    ? { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } }
    : { body: boardDto() });

  await page.goto('/en?q=retry');
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).click();

  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('renders empty-board and filtered-empty states without inventing rows', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({ items: [], collapsedRedItems: [], total: 0, collapsedRedTotal: 0 }),
  }));

  await page.goto('/en?q=none');
  await expect(page.getByText('No bots match these filters.')).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);

  await page.goto('/en?q=');
  await expect(page.getByText('No bots on the board yet.')).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
});

test('retains the last successful response and offers retry after a refresh failure', async ({ page }) => {
  let fail = false;
  await mockLeaderboard(page, () => fail
    ? { status: 500, body: { error: { code: 'internal_error', message: 'private detail' } } }
    : { body: boardDto({ items: [botItem('original', 1)] }) });

  await page.goto('/en?q=original');
  await expect(page.locator('[data-bot-id="original"]')).toBeVisible();
  fail = true;
  await page.getByRole('searchbox', { name: 'Search bots' }).fill('refresh');

  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="original"]')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('accepts only the newest debounced search response', async ({ page }) => {
  let releaseOld: (() => void) | undefined;
  const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
  await mockLeaderboard(page, async (url) => {
    if (url.searchParams.get('q') === 'old') {
      await oldGate;
      return { body: boardDto({ items: [botItem('old-result', 1)] }) };
    }
    return { body: boardDto({ items: [botItem('new-result', 1)] }) };
  });

  await page.goto('/en?q=initial');
  const search = page.getByRole('searchbox', { name: 'Search bots' });
  await search.fill('old');
  await expect.poll(() => page.url()).toContain('q=old');
  await search.fill('new');
  await expect(page.locator('[data-bot-id="new-result"]')).toBeVisible();
  releaseOld?.();
  await expect(page.locator('[data-bot-id="old-result"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="new-result"]')).toBeVisible();
});

test('retries a failed red-page append without dropping earlier red rows', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  let allowSecondPage = false;
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    if (redPage === 2 && !allowSecondPage) {
      return { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } };
    }
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: redItems.slice(start, start + 50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });

  await page.goto('/en?q=red');
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();
  await page.getByRole('button', { name: 'Show 50 more' }).click();
  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();

  allowSecondPage = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(51);
});

test('shows the Trending closed state instead of a fabricated empty leaderboard', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto({ boardType: 'trending', trendingMode: 'closed' }) }));

  await page.goto('/en/trending?q=closed');
  await expect(page.getByText('Trending is not open yet.')).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
});

test('keeps controls usable by keyboard at a mobile viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/zh?q=mobile');
  const search = page.getByRole('searchbox', { name: '搜索 Bot' });
  await search.focus();
  await expect(search).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('分类')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
```

- [ ] **Step 5: Run the Chromium suite and verify RED**

Run: `pnpm exec playwright test tests/e2e/leaderboard.spec.ts tests/e2e/leaderboard-states.spec.ts --project=chromium`

Expected: FAIL because the current home page has no board controls/cards/canonical metadata and `/new` plus `/trending` do not exist. Do not change tests to match the old page.

- [ ] **Step 6: Implement the shared Server Component**

Create `src/components/public/leaderboard/board-page.tsx`:

```tsx
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { LeaderboardResponseDTO, Locale } from '@/types/api-contract';
import { LeaderboardQuerySchema } from '@/types/api-contract';
import { PublicApiError } from '@/lib/public-api/errors';
import { capturePublicApiError } from '@/lib/public-api/http';
import { getLeaderboard } from '@/lib/public-api/leaderboard';
import { getPublicFilters } from '@/lib/public-api/filters';
import { routing } from '@/i18n/routing';
import type { BoardErrorCode } from './board-state';
import { BoardView } from './board-view';
import { buildBoardMetadata } from './board-metadata';
import {
  parseBoardQuery,
  shouldNoindexBoard,
  toSearchParams,
  type BoardRoute,
} from './board-query';

export interface BoardPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateBoardMetadata({
  board,
  params,
  searchParams,
}: BoardPageProps & { board: BoardRoute }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const resolvedLocale = locale as Locale;
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'board' });
  const title = board === 'all_time'
    ? t('allTimeTitle')
    : board === 'new'
      ? t('newTitle')
      : t('trendingTitle');
  const parent = await getTranslations({ locale: resolvedLocale, namespace: 'meta' });

  return buildBoardMetadata({
    locale: resolvedLocale,
    board,
    searchParams: toSearchParams(await searchParams),
    title,
    description: parent('description'),
  });
}

export async function LeaderboardPage({
  board,
  params,
  searchParams,
}: BoardPageProps & { board: BoardRoute }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);

  const rawSearchParams = toSearchParams(await searchParams);
  const parsed = parseBoardQuery(rawSearchParams, resolvedLocale, board);
  const cleanInitialRequest = parsed.valid && !shouldNoindexBoard(rawSearchParams);
  const initialFilters = await getPublicFilters(resolvedLocale);
  let initialData: LeaderboardResponseDTO | null = null;
  let initialError: BoardErrorCode | null = null;

  if (cleanInitialRequest) {
    try {
      initialData = await getLeaderboard({
        query: LeaderboardQuerySchema.parse({
          board,
          locale: resolvedLocale,
          page: 1,
          redPage: 1,
          pageSize: 50,
        }),
        userId: null,
      });
    } catch (error) {
      if (error instanceof PublicApiError) {
        initialError = error.code;
      } else {
        capturePublicApiError('leaderboard-page');
        initialError = 'internal_error';
      }
    }
  }

  return (
    <BoardView
      locale={resolvedLocale}
      board={board}
      initialData={initialData}
      initialError={initialError}
      initialQuery={parsed.query}
      initialFilters={initialFilters}
    />
  );
}
```

- [ ] **Step 7: Replace the home page and add new/trending routes**

Replace `src/app/[locale]/page.tsx` with:

```tsx
import { generateBoardMetadata, LeaderboardPage, type BoardPageProps } from '@/components/public/leaderboard/board-page';

export const revalidate = 300;

export async function generateMetadata(props: BoardPageProps) {
  return generateBoardMetadata({ ...props, board: 'all_time' });
}

export default async function HomePage(props: BoardPageProps) {
  return LeaderboardPage({ ...props, board: 'all_time' });
}
```

Create `src/app/[locale]/new/page.tsx`:

```tsx
import { generateBoardMetadata, LeaderboardPage, type BoardPageProps } from '@/components/public/leaderboard/board-page';

export const revalidate = 300;

export async function generateMetadata(props: BoardPageProps) {
  return generateBoardMetadata({ ...props, board: 'new' });
}

export default async function NewBoardPage(props: BoardPageProps) {
  return LeaderboardPage({ ...props, board: 'new' });
}
```

Create `src/app/[locale]/trending/page.tsx`:

```tsx
import { generateBoardMetadata, LeaderboardPage, type BoardPageProps } from '@/components/public/leaderboard/board-page';

export const revalidate = 300;

export async function generateMetadata(props: BoardPageProps) {
  return generateBoardMetadata({ ...props, board: 'trending' });
}

export default async function TrendingBoardPage(props: BoardPageProps) {
  return LeaderboardPage({ ...props, board: 'trending' });
}
```

- [ ] **Step 8: Run static checks and the Chromium suite to verify GREEN**

Run: `pnpm typecheck && pnpm lint && pnpm exec playwright test tests/e2e/leaderboard.spec.ts tests/e2e/leaderboard-states.spec.ts --project=chromium`

Expected: PASS for clean SSR boards, new/trending routes, canonical/hreflang/noindex, 300ms search, filter/pagination context, exact red totals and append behavior, authenticated hydration, direct install plus beacon, skeleton/empty/error/stale/race states, Trending closed, Chinese badges, and mobile keyboard focus. Only the existing local Chromium project runs; external browser requests are aborted.

---

### Task 7: Full verification, coverage, diff review, and acceptance record

**Files:**
- No production files are changed in this task unless a gate exposes a T-09 defect.
- Review only the T-09 paths listed in the File Structure and preserve all unrelated shared-worktree changes.

**Interfaces:**
- Consumes: all completed T-09 tasks and existing repository scripts.
- Produces: recorded command results for US-01–US-16 T-09 acceptance criteria and a clean scoped diff; no commit, staging, push, or deployment.

- [ ] **Step 1: Run the focused Vitest suite**

Run:

```bash
pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/public-api/leaderboard.test.ts tests/integration/public-api-leaderboard-route.test.ts tests/unit/public-api/filters.test.ts tests/integration/public-api-filters-route.test.ts tests/unit/public-api/client.test.ts tests/unit/leaderboard/board-query.test.ts tests/unit/leaderboard/board-state.test.ts tests/unit/leaderboard/presentation.test.ts tests/unit/leaderboard/outbound.test.ts tests/unit/leaderboard/board-metadata.test.ts
```

Expected: PASS with every T-09 unit/integration test green.

- [ ] **Step 2: Run typecheck and lint**

Run:

```bash
pnpm typecheck
pnpm lint
```

Expected: both commands exit 0 with no TypeScript or ESLint errors.

- [ ] **Step 3: Run full Vitest and coverage**

Run:

```bash
pnpm test
pnpm test:coverage
```

Expected: all repository Vitest tests pass; lines, functions, statements, and branches each remain at least 90% under the existing `vitest.config.mts` thresholds.

- [ ] **Step 4: Run the compliance gate**

Run: `pnpm check:compliance`

Expected: `Compliance check passed: no banned guarantee wording found.`

- [ ] **Step 5: Run the complete Chromium E2E suite**

Run: `pnpm test:e2e`

Expected: all Chromium tests pass. No Firefox/WebKit project, browser installation, external network request, OAuth flow, or production write is used.

- [ ] **Step 6: Run the production build**

Run: `pnpm build`

Expected: Next.js build succeeds; `/en`, `/zh`, `/en/new`, `/zh/new`, `/en/trending`, and `/zh/trending` are generated without auth-driven shared-layout dynamism or metadataBase errors.

- [ ] **Step 7: Review the scoped diff and protected files**

Run:

```bash
git diff --check
git status --short
git diff --name-only
git diff --name-only -- prisma/schema.prisma AGENTS.md ARCHITECTURE.md STATE_MACHINES.md
git diff -- src/types/api-contract.ts src/lib/public-api/leaderboard.ts src/app/api/v1/leaderboard/route.ts src/app/'[locale]'/page.tsx messages/en.json messages/zh.json package.json
```

Expected: no whitespace errors; every T-09 modification is in an authorized path; new files are limited to the planned filter/client/component/route/test/config paths; `prisma/schema.prisma`, `AGENTS.md`, `ARCHITECTURE.md`, and `STATE_MACHINES.md` have no T-09 changes. Read every new file in full because untracked files do not appear in ordinary `git diff`. If the shared worktree contains pre-existing unrelated whitespace errors or protected-file changes, preserve them, report them separately, and run the same check scoped to the T-09 paths. Do not stage or commit.

- [ ] **Step 8: Record the T-09 acceptance matrix in the execution report**

Verify each item against test output and the reviewed diff:

| Spec requirement | Evidence |
| --- | --- |
| §6.1 red contract and semantics | Task 1 contract/service/route tests; `onlyLowRisk` and out-of-range cases |
| §6.2 public filters | Task 2 locale/order/fallback/cache/route tests |
| §3, §4, §6.3 SSR initial boards and API-only filtered views | Task 6 clean-page no-refetch test and filtered-entry tests |
| §4, §9.1 noindex/canonical/hreflang | Task 4 metadata unit tests and Task 6 Chromium metadata assertions |
| §6.3 search/filter/pagination and 300ms debounce | Task 3 URL tests and Task 6 context-preservation E2E |
| §6.3 authenticated hydration | Task 3 personalize-only reducer test and Task 6 session/API E2E |
| §6.3 cards, badges, red total/append, no red ranks | Task 4 markup tests and Task 6 red-group E2E |
| §3, §6.3, §11 stale/race/empty/error/skeleton | Task 3 reducer tests and Task 6 state E2E |
| §2 D18 direct install and beacon | Task 4 beacon tests and Task 6 popup/request E2E |
| §12 Chromium, mobile, keyboard, no external requests | Task 6 Playwright config and state E2E |
| §10 file boundaries/no schema/no dependencies | Step 7 scoped diff review |

Expected: every row has passing evidence; any failure keeps the task incomplete and must be fixed before the gate is reported green.
