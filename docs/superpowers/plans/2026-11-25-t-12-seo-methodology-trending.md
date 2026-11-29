# BotHot T-12 SEO, Methodology, and Trending Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver BotHot T-12 with bilingual SEO metadata and social images, safe detail structured data, sitemap/robots, methodology and factual legal/contact pages, and snapshot-driven Trending states.

**Architecture:** Public server pages reuse the T-07 `getLeaderboard` and `getBotDetail` services with `userId: null`; small frontend-owned pure helpers own URL, metadata, JSON-LD, OG, legal-copy, and Trending presentation policy. A new additive sitemap service reads only public Bot slug/status/archive fields, while Next.js metadata routes expose the root sitemap/robots and locale/detail OG images without changing ranking or audit logic.

**Tech Stack:** Next.js 16.4.6 App Router, TypeScript 5.9.3 strict, React 19.3.1, next-intl 4.16.0, `@vercel/og` 1.0.3, Prisma 7.10.1/PostgreSQL, Tailwind CSS 4.3.5, Vitest 5.1.1, Playwright 1.65.1 with the installed Chromium.

**Spec:** `docs/superpowers/specs/2026-11-25-t-08-t-12-frontend-design.md`

## Global Constraints

- Execute only after T-08 through T-11 are complete in the same shared worktree. T-12 consumes their shell, `BoardView`, detail page, private pages, footer, `auditRules` messages, and Playwright configuration; it does not recreate those deliverables.
- Public routes use `/{locale}` with `locale ∈ {en, zh}`. Public hreflang keys are exactly `en`, `zh-Hans`, and `x-default`, with `x-default` pointing to `/en/`.
- `metadataBase` comes from `NEXT_PUBLIC_SITE_URL`; development falls back to `http://127.0.0.1:3000`. A deployed production site must use its HTTPS official domain.
- Home, new, Trending, and detail pages keep `export const revalidate = 300`. All `/api/v1/**` responses remain `Cache-Control: no-store`.
- Do not modify `prisma/schema.prisma`, `src/types/api-contract.ts`, `AGENTS.md`, `ARCHITECTURE.md`, `STATE_MACHINES.md`, `src/lib/ranking/**`, `src/lib/audit/**`, `src/lib/adapters/**`, `src/lib/public-api/leaderboard.ts`, or `src/lib/public-api/detail.ts`.
- Do not expose `rawStorageKey`, `raw_storage_key`, prompts, `SKILL.md`, rule keywords, regular expressions, domain allowlists, or private configuration in HTML, JSON-LD, OG images, sitemap entries, or messages.
- Guarantee wording is prohibited except inside the approved independent-disclaimer negations `not a safety guarantee` and `不构成任何安全保证`.
- Every risk badge renders both an icon and text: `🟢 BotHot 审计 · 低风险` / `🟢 BotHot Audit · Low Risk`, `🟡 BotHot 审计 · 中风险` / `🟡 BotHot Audit · Medium Risk`, `⚪ BotHot 审计 · 信息不足` / `⚪ BotHot Audit · Insufficient Info`, and `🔴 BotHot 审计 · 高风险` / `🔴 BotHot Audit · High Risk`. OG images use a visible colored circle plus the same text label.
- Detail JSON-LD contains only `SoftwareApplication` and `BreadcrumbList`; never emit `AggregateRating`, `Review`, stars, price, download counts, or invented ratings.
- Active details and archived details no more than 30 UTC calendar days old are indexable. Older archived details remain accessible but are `noindex` and emit no JSON-LD or sitemap entry.
- Sitemap URLs are absolute, bilingual, query-free, and limited to home, new, Trending, methodology, privacy, terms, disclaimer, contact, and indexable details. Exclude APIs, admin, search/filter URLs, submissions, appeals, and `/me`.
- Trending presentation consumes only `LeaderboardResponseDTO.trendingMode` (`closed | simple | formal`), `newCitations7d`, and `weeklyGrowthRate`; never derive an opening date, change scores, reorder rows, or change ranking logic in the frontend.
- Phase 1 weights are GitHub `0.45`, X `0.35`, blog/Reddit `0.20` with no Phase 1 data; the display denominator is `0.80`; safety multipliers are green/yellow `1.0`, gray `0.8`, and red receives no rank.
- Preserve D18 direct installs to `https://x.ai/bot/...` with `target="_blank" rel="noopener"` and non-blocking `navigator.sendBeacon`; T-12 does not replace T-09/T-10 interactions.
- Do not use Grok logos or official brand colors. Use BotHot neutral colors and the existing risk colors.
- Legal pages describe only implemented Phase 1 behavior. Do not invent a legal entity, jurisdiction, governing law, liability waiver, data-sharing partner, retention promise, or contact address. Product/legal review remains a release gate.
- `NEXT_PUBLIC_CONTACT_EMAIL` is optional. Empty or invalid values render `Contact email must be configured before publication.` / `发布前需配置联系邮箱。` and no `mailto:` link.
- No new dependencies, lockfile changes, global installs, browser downloads, Windows/network changes, services, deployments, commits, pushes, or pull requests.
- Never read, echo, or modify a real `.env` or credential. Use explicitly supplied project-local test environment values; no production database or external service is allowed.
- Start every production behavior with a failing Vitest test. Keep the existing Node test environment; do not add jsdom or React Testing Library. Core service coverage remains at least 90% for lines, functions, statements, and branches.
- Playwright uses only the installed Chromium, a project-local dev server on `127.0.0.1`, and blocked external browser requests. Do not install Firefox or WebKit.
- Reuse the shared worktree and preserve all pre-existing changes from other agents. Do not reset, clean, stash, or revert files outside this plan.

---

## Execution Baseline and File Structure

The current T-07 interfaces consumed by this plan are:

```ts
getLeaderboard(input: {
  query: z.infer<typeof LeaderboardQuerySchema>;
  userId: string | null;
  now?: Date;
}): Promise<LeaderboardResponseDTO>;

getBotDetail(input: {
  slug: string;
  locale: Locale;
  userId: string | null;
  now?: Date;
}): Promise<BotDetailDTO>;
```

T-10 must expose `messages/en.json` and `messages/zh.json` as an `auditRules` record keyed by the 15 public rule IDs, with each value containing only `name` and `description`. T-09 must keep `BoardView` as the interactive board renderer. If those earlier deliverables are absent, stop and complete the earlier task rather than inventing replacement APIs.

| File | Responsibility |
| --- | --- |
| `src/components/public/seo-url.ts` | Site URL, language alternates, public/board/detail metadata builders, noindex query policy |
| `src/components/public/structured-data.tsx` | Detail JSON-LD builders, safe serialization, script component |
| `src/components/public/og.tsx` | Shared OG dimensions, text truncation, risk badge model |
| `src/components/public/content-page.tsx` | Accessible static content-page layout |
| `src/components/public/legal-page.tsx` | Legal copy loading, metadata, and privacy/terms/disclaimer rendering |
| `src/components/public/contact.ts` | Optional contact-email normalization |
| `src/components/public/trending.tsx` | Trending mode panel and per-item simple/formal labels |
| `src/lib/public-api/sitemap.ts` | Additive public slug query and shared 30-UTC-day indexability rule |
| `src/app/sitemap.ts` | Root bilingual `MetadataRoute.Sitemap` |
| `src/app/robots.ts` | Root `MetadataRoute.Robots` |
| `src/app/[locale]/opengraph-image.tsx` | Default locale OG image |
| `src/app/[locale]/bots/[slug]/opengraph-image.tsx` | Detail locale OG image |
| `src/app/[locale]/methodology/page.tsx` | Server-rendered methodology page |
| `src/app/[locale]/privacy/page.tsx` | Server-rendered privacy page |
| `src/app/[locale]/terms/page.tsx` | Server-rendered terms page |
| `src/app/[locale]/disclaimer/page.tsx` | Server-rendered independent disclaimer |
| `src/app/[locale]/contact/page.tsx` | Server-rendered optional contact page |
| `src/app/[locale]/layout.tsx` | `metadataBase`, default metadata, OG/Twitter defaults |
| `src/app/[locale]/page.tsx` | Home metadata |
| `src/app/[locale]/new/page.tsx` | New-board metadata |
| `src/app/[locale]/trending/page.tsx` | Trending metadata and mode panel integration |
| `src/app/[locale]/bots/[slug]/page.tsx` | Detail metadata, robots, JSON-LD, OG integration |
| `src/components/public/leaderboard/bot-card.tsx` | Per-item Trending label integration only |
| `src/components/public/leaderboard/board-view.tsx` | Snapshot-mode panel and Trending prop forwarding only |
| `src/app/[locale]/submit/page.tsx` | Preserve/ensure `noindex` |
| `src/app/[locale]/appeal/[slug]/page.tsx` | Preserve/ensure `noindex` |
| `src/app/[locale]/me/page.tsx` | Preserve/ensure `noindex` |
| `messages/en.json`, `messages/zh.json` | T-12 metadata, OG, methodology, legal, contact, and Trending copy |
| `.env.example` | Empty contact-email template only |
| `package.json` | Ensure the T-09/T-11 `test:e2e` script remains present; no dependency changes |
| `tests/unit/seo/*.test.ts` | Pure SEO/presentation tests |
| `tests/unit/public-api/sitemap.test.ts` | Sitemap service boundary tests |
| `tests/e2e/t12-fixtures.ts` | Guarded local-only public fixtures and cleanup |
| `tests/e2e/t12-seo-methodology-trending.spec.ts` | Chromium acceptance coverage |

`next.config.ts`, `vitest.config.mts`, and `pnpm-lock.yaml` require no dependency changes. Task 9 reconciles the existing T-09/T-11 Playwright configuration for T-12's local database-backed routes instead of creating a second configuration.

---

### Task 1: Shared URL, metadata, and robots policy

**Files:**
- Create: `src/components/public/seo-url.ts`
- Modify: `src/components/public/leaderboard/board-query.ts`
- Modify: `src/components/public/leaderboard/board-metadata.ts`
- Modify: `src/components/public/leaderboard/board-page.tsx`
- Test: `tests/unit/seo/seo-url.test.ts`
- Test: `tests/unit/leaderboard/board-query.test.ts`
- Test: `tests/unit/leaderboard/board-metadata.test.ts`
- Test: `tests/unit/leaderboard/board-page.test.ts`
- Test: `tests/e2e/leaderboard.spec.ts`

**Interfaces:**
- Consumes: `Locale`, `Metadata`, existing `routing.locales`.
- Produces:
  - `getSiteUrl(): URL`
  - `publicLanguagePaths(pathname: string): { en: string; 'zh-Hans': string; 'x-default': string }`
  - `publicMetadata(locale: Locale, pathname: string, title: string, description: string): Metadata`
  - `shouldNoindexBoard(params: URLSearchParams, expectedBoard?: BoardRoute): boolean` in the existing query module
  - `buildBoardMetadata(input: { locale: Locale; board: BoardRoute; searchParams: URLSearchParams; title: string; description: string }): Metadata` in the existing metadata module
  - `INDEXABLE_ROBOTS`, `NO_INDEX_ROBOTS`

> **Execution reconciliation（2026-11-26）：** 下方 Step 1–4 的代码块是初始提案，已被本任务前置核对取代。实际实现没有在 `seo-url.ts` 重复榜单逻辑，而是扩展现有 `board-query.ts` / `board-metadata.ts`；canonical 与 hreflang 使用绝对 URL，locale 根统一为 `/en/`、`/zh/`；`LeaderboardPage` 同步传入预期 board。完成证据：聚焦单元测试 20/20、TypeScript/ESLint 通过、榜单 Chromium 15/15 通过。

- [x] **Step 1: Write failing policy tests**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBoardMetadata,
  getSiteUrl,
  isLeaderboardNoIndex,
  publicLanguagePaths,
  publicMetadata,
} from '@/components/public/seo-url';

afterEach(() => vi.unstubAllEnvs());

describe('public SEO URL policy', () => {
  it('uses the local development fallback', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(getSiteUrl().toString()).toBe('http://127.0.0.1:3000/');
  });

  it('builds self-canonical bilingual alternates and an English x-default', () => {
    expect(publicLanguagePaths('/bots/example')).toEqual({
      en: '/en/bots/example',
      'zh-Hans': '/zh/bots/example',
      'x-default': '/en/bots/example',
    });
    expect(publicLanguagePaths('/')).toEqual({
      en: '/en/',
      'zh-Hans': '/zh/',
      'x-default': '/en/',
    });

    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    expect(publicMetadata('zh', '/methodology', '方法', '说明')).toMatchObject({
      alternates: {
        canonical: '/zh/methodology',
        languages: {
          en: '/en/methodology',
          'zh-Hans': '/zh/methodology',
          'x-default': '/en/methodology',
        },
      },
      robots: { index: true, follow: true },
    });
  });

  it('rejects protocol-relative, query, and fragment paths', () => {
    expect(() => publicLanguagePaths('//evil.test/path')).toThrow();
    expect(() => publicLanguagePaths('/en?q=secret')).toThrow();
    expect(() => publicLanguagePaths('/en#fragment')).toThrow();
  });
});

describe('leaderboard robots policy', () => {
  it.each([
    { q: 'mail' },
    { connectors: ['gmail'] },
    { category: 'office' },
    { onlyLowRisk: 'true' },
    { hideInsufficient: 'true' },
    { hasRoutine: 'true' },
    { page: '2' },
    { page: 'not-a-number' },
    { redPage: '2' },
    { board: 'new' },
  ])('marks filtered or non-first-page query %j as noindex', (searchParams) => {
    expect(isLeaderboardNoIndex(searchParams, 'all_time')).toBe(true);
  });

  it('keeps the unfiltered first page indexable and strips tracking parameters', () => {
    expect(isLeaderboardNoIndex({ page: '1', redPage: '1', utm_source: 'x' }, 'all_time')).toBe(false);
    expect(isLeaderboardNoIndex({ board: 'new' }, 'new')).toBe(false);
  });

  it('canonicalizes a filtered page to the same-language clean board', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    const metadata = buildBoardMetadata({
      locale: 'zh',
      pathname: '/new',
      expectedBoard: 'new',
      searchParams: { q: '邮件', page: '2' },
      title: '新上榜',
      description: '新上榜说明',
    });
    expect(metadata.alternates?.canonical).toBe('/zh/new');
    expect(metadata.robots).toMatchObject({ index: false });
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/seo-url.test.ts`
Expected: FAIL because `@/components/public/seo-url` does not exist.

- [x] **Step 3: Implement the shared policy**

```ts
import type { Metadata } from 'next';
import type { BotDetailDTO } from '@/types/api-contract';

export type Locale = 'en' | 'zh';
export type PublicBoardRoute = 'all_time' | 'new' | 'trending';
export type SearchParamValue = string | string[] | undefined;
export type LeaderboardSearchParams = Record<string, SearchParamValue>;

export const INDEXABLE_ROBOTS = { index: true, follow: true } as const;
export const NO_INDEX_ROBOTS = { index: false, follow: true } as const;

export function getSiteUrl(): URL {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return new URL(configured || 'http://127.0.0.1:3000');
}

function normalizePublicPath(pathname: string): string {
  if (
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    pathname.includes('?') ||
    pathname.includes('#')
  ) {
    throw new Error('Public metadata paths must be local absolute paths without query or fragment');
  }
  return pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
}

export function publicLanguagePaths(pathname: string): {
  en: string;
  'zh-Hans': string;
  'x-default': string;
} {
  const path = normalizePublicPath(pathname);
  const en = path === '/' ? '/en/' : `/en${path}`;
  const zh = path === '/' ? '/zh/' : `/zh${path}`;
  return { en, 'zh-Hans': zh, 'x-default': en };
}

export function publicMetadata(
  locale: Locale,
  pathname: string,
  title: string,
  description: string,
): Metadata {
  const languages = publicLanguagePaths(pathname);
  return {
    title,
    description,
    alternates: {
      canonical: locale === 'zh' ? languages['zh-Hans'] : languages.en,
      languages,
    },
    robots: INDEXABLE_ROBOTS,
    openGraph: {
      type: 'website',
      siteName: 'BotHot',
      title,
      description,
      locale: locale === 'zh' ? 'zh_CN' : 'en_US',
      alternateLocale: [locale === 'zh' ? 'en_US' : 'zh_CN'],
    },
    twitter: { card: 'summary_large_image' },
  };
}

function firstParam(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isFirstPage(value: SearchParamValue): boolean {
  const raw = firstParam(value);
  return raw === undefined || raw === '1';
}

export function isLeaderboardNoIndex(
  searchParams: LeaderboardSearchParams,
  expectedBoard: PublicBoardRoute,
): boolean {
  const filterKeys = ['q', 'connectors', 'category', 'onlyLowRisk', 'hideInsufficient', 'hasRoutine'];
  if (filterKeys.some((key) => Object.prototype.hasOwnProperty.call(searchParams, key))) {
    return true;
  }
  if (!isFirstPage(searchParams.page) || !isFirstPage(searchParams.redPage)) {
    return true;
  }
  const requestedBoard = firstParam(searchParams.board);
  return requestedBoard !== undefined && requestedBoard !== expectedBoard;
}

export function buildBoardMetadata(input: {
  locale: Locale;
  pathname: string;
  expectedBoard: PublicBoardRoute;
  searchParams: LeaderboardSearchParams;
  title: string;
  description: string;
}): Metadata {
  return {
    ...publicMetadata(input.locale, input.pathname, input.title, input.description),
    robots: isLeaderboardNoIndex(input.searchParams, input.expectedBoard)
      ? NO_INDEX_ROBOTS
      : INDEXABLE_ROBOTS,
  };
}
```

- [x] **Step 4: Run the test and verify GREEN**

Run: `pnpm vitest run tests/unit/seo/seo-url.test.ts`
Expected: PASS with all canonical, hreflang, path-safety, and robots cases green.

---

### Task 2: Additive sitemap service and root metadata routes

**Files:**
- Create: `src/lib/public-api/sitemap.ts`
- Create: `src/app/sitemap.ts`
- Create: `src/app/robots.ts`
- Test: `tests/unit/public-api/sitemap.test.ts`
- Test: `tests/unit/seo/sitemap-robots-routes.test.ts`

**Interfaces:**
- Consumes: `prisma`, `unstable_cache`, `publicCacheOptions`, `utcDateKey`, `getSiteUrl`, `publicLanguagePaths`.
- Produces:
  - `SITEMAP_ARCHIVE_WINDOW_DAYS = 30`
  - `isSitemapDetailIndexable(status: 'active' | 'archived', archivedAt: string | Date | null, now: Date): boolean`
  - `getPublicSitemapSlugs(input?: { now?: Date }): Promise<string[]>`
  - Next.js default exports from `src/app/sitemap.ts` and `src/app/robots.ts`

> **Execution reconciliation（2026-11-26）：** 详情 slug 查询同时要求 `reports.some({ status: 'published', isCurrent: true })`，避免 sitemap 收录无法公开访问的详情；sitemap hreflang 使用绝对 URL；robots 用 `/en/me$`、`/en/me/`（中文同理）精确阻止账号中心，避免前缀规则误伤 `/en/methodology`。完成证据：聚焦单元测试 8/8、TypeScript/ESLint 通过。

- [x] **Step 1: Write failing sitemap service tests**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheBoundary = vi.hoisted(() => ({
  entries: new Map<string, Promise<unknown>>(),
  keys: [] as unknown[][],
  options: undefined as unknown,
}));

vi.mock('next/cache', () => ({
  unstable_cache: (
    operation: (...args: unknown[]) => Promise<unknown>,
    keyParts: string[],
    options: unknown,
  ) => {
    cacheBoundary.options = options;
    return (...args: unknown[]) => {
      cacheBoundary.keys.push([...keyParts, ...args]);
      const key = JSON.stringify([keyParts, args]);
      const cached = cacheBoundary.entries.get(key);
      if (cached) return cached;
      const pending = operation(...args);
      cacheBoundary.entries.set(key, pending);
      return pending;
    };
  },
}));

const database = vi.hoisted(() => ({ bot: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import {
  getPublicSitemapSlugs,
  isSitemapDetailIndexable,
} from '@/lib/public-api/sitemap';

const now = new Date('2026-11-25T12:00:00.000Z');

beforeEach(() => {
  vi.resetAllMocks();
  cacheBoundary.entries.clear();
  cacheBoundary.keys.length = 0;
  cacheBoundary.options = undefined;
});

describe('detail sitemap indexability', () => {
  it('always includes active details', () => {
    expect(isSitemapDetailIndexable('active', null, now)).toBe(true);
  });

  it('includes archived details through the 30th UTC calendar day', () => {
    expect(isSitemapDetailIndexable('archived', '2026-10-26T23:59:59.000Z', now)).toBe(true);
    expect(isSitemapDetailIndexable('archived', new Date('2026-10-26T00:00:00.000Z'), now)).toBe(true);
  });

  it('excludes archived details older than 30 UTC days and missing archive dates', () => {
    expect(isSitemapDetailIndexable('archived', '2026-10-25T23:59:59.000Z', now)).toBe(false);
    expect(isSitemapDetailIndexable('archived', null, now)).toBe(false);
  });
});

describe('public sitemap slug service', () => {
  it('queries only active or recently archived slugs and returns stable unique order', async () => {
    database.bot.findMany.mockResolvedValue([{ slug: 'zeta' }, { slug: 'alpha' }]);

    await expect(getPublicSitemapSlugs({ now })).resolves.toEqual(['alpha', 'zeta']);
    expect(database.bot.findMany).toHaveBeenCalledWith({
      where: {
        status: { in: ['active', 'archived'] },
        OR: [
          { status: 'active' },
          { status: 'archived', archivedAt: { gte: new Date('2026-10-26T00:00:00.000Z') } },
        ],
      },
      select: { slug: true },
      orderBy: { slug: 'asc' },
    });
    expect(cacheBoundary.options).toEqual({
      revalidate: 300,
      tags: ['rankings'],
    });
    expect(cacheBoundary.keys).toContainEqual(['public-sitemap-slugs', '2026-11-25']);
  });

  it('uses the UTC date as the cache boundary', async () => {
    database.bot.findMany.mockResolvedValue([]);
    await getPublicSitemapSlugs({ now: new Date('2026-11-25T23:30:00-02:00') });
    expect(cacheBoundary.keys).toContainEqual(['public-sitemap-slugs', '2026-11-26']);
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/public-api/sitemap.test.ts`
Expected: FAIL because `@/lib/public-api/sitemap` does not exist.

- [x] **Step 3: Implement the additive service**

```ts
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/db';
import { publicCacheOptions } from './cache';
import { utcDateKey } from './localization';

export const SITEMAP_ARCHIVE_WINDOW_DAYS = 30;

function archiveCutoff(now: Date): Date {
  const utcMidnight = new Date(`${utcDateKey(now)}T00:00:00.000Z`);
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() - SITEMAP_ARCHIVE_WINDOW_DAYS);
  return utcMidnight;
}

export function isSitemapDetailIndexable(
  status: 'active' | 'archived',
  archivedAt: string | Date | null,
  now: Date,
): boolean {
  if (status === 'active') return true;
  if (archivedAt === null) return false;
  const timestamp = archivedAt instanceof Date ? archivedAt : new Date(archivedAt);
  return Number.isFinite(timestamp.getTime()) && timestamp >= archiveCutoff(now);
}

async function readPublicSitemapSlugs(snapshotDateKey: string): Promise<string[]> {
  const snapshotDate = new Date(`${snapshotDateKey}T00:00:00.000Z`);
  const rows = await prisma.bot.findMany({
    where: {
      status: { in: ['active', 'archived'] },
      OR: [
        { status: 'active' },
        {
          status: 'archived',
          archivedAt: { gte: archiveCutoff(snapshotDate) },
        },
      ],
    },
    select: { slug: true },
    orderBy: { slug: 'asc' },
  });
  return [...new Set(rows.map((row) => row.slug))].sort((a, b) => a.localeCompare(b));
}

export function getPublicSitemapSlugs(input: { now?: Date } = {}): Promise<string[]> {
  const dateKey = utcDateKey(input.now ?? new Date());
  return unstable_cache(
    readPublicSitemapSlugs,
    ['public-sitemap-slugs'],
    publicCacheOptions(),
  )(dateKey);
}
```

- [x] **Step 4: Write failing root-route tests**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';

const sitemapBoundary = vi.hoisted(() => ({ getPublicSitemapSlugs: vi.fn() }));
vi.mock('@/lib/public-api/sitemap', () => sitemapBoundary);

import sitemap from '@/app/sitemap';
import robots from '@/app/robots';

afterEach(() => vi.unstubAllEnvs());

describe('root sitemap and robots', () => {
  it('emits bilingual static pages and indexable detail alternates only', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    sitemapBoundary.getPublicSitemapSlugs.mockResolvedValue(['example-bot']);

    const entries = await sitemap();
    expect(entries).toHaveLength(18);
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/en/',
      alternates: {
        languages: {
          en: '/en/',
          'zh-Hans': '/zh/',
          'x-default': '/en/',
        },
      },
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      url: 'https://bothot.test/zh/bots/example-bot',
      alternates: {
        languages: {
          en: '/en/bots/example-bot',
          'zh-Hans': '/zh/bots/example-bot',
          'x-default': '/en/bots/example-bot',
        },
      },
    }));
    expect(entries.some((entry) => /[?]|\/api\/|\/admin\/|\/submit(?:\/|$)|\/appeal\/|\/me(?:\/|$)/.test(entry.url))).toBe(false);
  });

  it('allows public pages, blocks private/API routes, and advertises an absolute sitemap', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
    expect(robots()).toEqual({
      rules: {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/admin/',
          '/en/me',
          '/zh/me',
          '/en/submit',
          '/zh/submit',
          '/en/appeal/',
          '/zh/appeal/',
        ],
      },
      sitemap: 'https://bothot.test/sitemap.xml',
    });
  });
});
```

- [x] **Step 5: Run the root-route test and verify RED**

Run: `pnpm vitest run tests/unit/seo/sitemap-robots-routes.test.ts`
Expected: FAIL because `src/app/sitemap.ts` and `src/app/robots.ts` do not exist.

- [x] **Step 6: Implement the root routes**

```ts
// src/app/sitemap.ts
import type { MetadataRoute } from 'next';
import { getSiteUrl, publicLanguagePaths } from '@/components/public/seo-url';
import { getPublicSitemapSlugs } from '@/lib/public-api/sitemap';

export const revalidate = 300;

const STATIC_PATHS = [
  '/',
  '/new',
  '/trending',
  '/methodology',
  '/privacy',
  '/terms',
  '/disclaimer',
  '/contact',
] as const;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteUrl().origin;
  const slugs = await getPublicSitemapSlugs();
  const paths = [
    ...STATIC_PATHS,
    ...slugs.map((slug) => `/bots/${encodeURIComponent(slug)}`),
  ];

  return paths.flatMap((path) =>
    (['en', 'zh'] as const).map((locale) => ({
      url: new URL(locale === 'en' ? `/en${path === '/' ? '/' : path}` : `/zh${path === '/' ? '/' : path}`, `${origin}/`).toString(),
      changeFrequency: path === '/' || path === '/new' || path === '/trending' || path.startsWith('/bots/')
        ? 'daily' as const
        : 'monthly' as const,
      alternates: { languages: publicLanguagePaths(path) },
    })),
  );
}
```

```ts
// src/app/robots.ts
import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/components/public/seo-url';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/admin/',
        '/en/me',
        '/zh/me',
        '/en/submit',
        '/zh/submit',
        '/en/appeal/',
        '/zh/appeal/',
      ],
    },
    sitemap: `${getSiteUrl().origin}/sitemap.xml`,
  };
}
```

- [x] **Step 7: Run both focused suites and verify GREEN**

Run: `pnpm vitest run tests/unit/public-api/sitemap.test.ts tests/unit/seo/sitemap-robots-routes.test.ts`
Expected: PASS with the 30-day boundary, UTC cache key, 18-entry bilingual sitemap, and robots rules green.

---

### Task 3: Safe SoftwareApplication and BreadcrumbList JSON-LD

**Files:**
- Create: `src/components/public/structured-data.tsx`
- Test: `tests/unit/seo/structured-data.test.ts`

**Interfaces:**
- Consumes: `BotDetailDTO`, `Locale`.
- Produces:
  - `buildDetailJsonLd(detail: BotDetailDTO, locale: Locale, siteUrl: URL | string): Record<string, unknown>[]`
  - `serializeJsonLd(value: unknown): string`
  - `BotDetailJsonLd({ detail, locale, siteUrl }): ReactElement`

> **Execution reconciliation（2026-11-26）：** 测试复用现有 `botDetailFixture`，并额外渲染服务端组件确认只输出一个转义后的 JSON-LD script。完成证据：聚焦单元测试 4/4、TypeScript/ESLint 通过。

- [x] **Step 1: Write failing JSON-LD tests**

```ts
import { describe, expect, it } from 'vitest';
import type { BotDetailDTO } from '@/types/api-contract';
import { buildDetailJsonLd, serializeJsonLd } from '@/components/public/structured-data';

const detail: BotDetailDTO = {
  id: 'bot-1',
  slug: 'example-bot',
  name: 'Example Bot',
  officialUrl: 'https://x.ai/bot/example',
  status: 'active',
  archivedAt: null,
  authorHandle: 'author',
  categories: [{ key: 'office', name: 'Office Assistant' }],
  rankings: { allTime: 4, new: 2, trending: null, bestHistoricalRank: 2 },
  summary: 'A summary with </script><script>alert(1)</script> and \u2028 separators.',
  isSummaryMachineTranslated: false,
  rawUpvotes: 0,
  userUpvoted: false,
  userBookmarked: false,
  safetyCard: {
    safetyLevel: 'yellow',
    subTags: [],
    auditMode: 'manual',
    scannedAt: '2026-11-25T00:00:00.000Z',
    zhProofread: true,
    fallbackToEnglish: false,
    ruleHits: [],
    permissions: [],
  },
  citations: { githubCount: 0, xCount: 0, xDataCutoffDate: null, items: [] },
  appeals: {
    authorVerification: 'unauthenticated',
    canAppeal: false,
    cooldownUntil: null,
    activeAppeal: null,
    publicHistory: [],
  },
};

describe('detail JSON-LD', () => {
  it('emits only SoftwareApplication and BreadcrumbList with factual fields', () => {
    const data = buildDetailJsonLd(detail, 'zh', new URL('https://bothot.test'));
    expect(data.map((entry) => entry['@type'])).toEqual(['SoftwareApplication', 'BreadcrumbList']);
    expect(data[0]).toEqual({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Example Bot',
      url: 'https://x.ai/bot/example',
      description: detail.summary,
      applicationCategory: 'Office Assistant',
      operatingSystem: 'Web',
    });
    expect(data[1]).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BotHot', item: 'https://bothot.test/zh/' },
        { '@type': 'ListItem', position: 2, name: 'Example Bot', item: 'https://bothot.test/zh/bots/example-bot' },
      ],
    });
    expect(JSON.stringify(data)).not.toMatch(/AggregateRating|Review|ratingValue|reviewCount/);
  });

  it('escapes script closers and JavaScript line separators without changing parsed values', () => {
    const serialized = serializeJsonLd(buildDetailJsonLd(detail, 'en', 'https://bothot.test'));
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
    expect(serialized).toContain('\\u003c/script>');
    expect(JSON.parse(serialized)[0].description).toBe(detail.summary);
  });

  it('uses a neutral schema category when no public category exists', () => {
    const data = buildDetailJsonLd({ ...detail, categories: [] }, 'en', 'https://bothot.test');
    expect(data[0].applicationCategory).toBe('OtherApplication');
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/structured-data.test.ts`
Expected: FAIL because `@/components/public/structured-data` does not exist.

- [x] **Step 3: Implement the builders and script component**

```tsx
import type { BotDetailDTO, Locale } from '@/types/api-contract';

export function buildDetailJsonLd(
  detail: BotDetailDTO,
  locale: Locale,
  siteUrl: URL | string,
): Record<string, unknown>[] {
  const base = new URL(siteUrl);
  const home = new URL(locale === 'zh' ? '/zh/' : '/en/', base).toString();
  const page = new URL(`/${locale}/bots/${encodeURIComponent(detail.slug)}`, base).toString();
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: detail.name,
      url: detail.officialUrl,
      description: detail.summary,
      applicationCategory: detail.categories.length > 0
        ? detail.categories.map((category) => category.name).join(', ')
        : 'OtherApplication',
      operatingSystem: 'Web',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BotHot', item: home },
        { '@type': 'ListItem', position: 2, name: detail.name, item: page },
      ],
    },
  ];
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function BotDetailJsonLd({ detail, locale, siteUrl }: {
  detail: BotDetailDTO;
  locale: Locale;
  siteUrl: URL | string;
}) {
  const data = buildDetailJsonLd(detail, locale, siteUrl);
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
```

- [x] **Step 4: Run the test and verify GREEN**

Run: `pnpm vitest run tests/unit/seo/structured-data.test.ts`
Expected: PASS with exact schema types, factual fields, neutral fallback, and injection-safe round-trip serialization.

---

### Task 4: Wire bilingual metadata, canonical, robots, and JSON-LD into pages

**Files:**
- Modify: `src/components/public/seo-url.ts`
- Modify: `src/app/[locale]/layout.tsx`
- Modify: `src/app/[locale]/page.tsx`
- Modify: `src/app/[locale]/new/page.tsx`
- Modify: `src/app/[locale]/trending/page.tsx`
- Modify: `src/app/[locale]/bots/[slug]/page.tsx`
- Modify: `src/app/[locale]/submit/page.tsx`
- Modify: `src/app/[locale]/appeal/[slug]/page.tsx`
- Modify: `src/app/[locale]/me/page.tsx`
- Modify: `messages/en.json`, `messages/zh.json`
- Test: `tests/unit/seo/detail-metadata.test.ts`

**Interfaces:**
- Consumes: Task 1 metadata helpers, Task 2 `isSitemapDetailIndexable`, Task 3 `BotDetailJsonLd`, `getBotDetail`, T-08 locale validation and T-09/T-10 pages.
- Produces: `buildDetailMetadata(input: { detail: BotDetailDTO; locale: Locale; pathname: string; title: string; description: string; indexable: boolean }): Metadata`.

- [x] **Step 1: Add the detail metadata helper to the Task 1 test file and verify RED**

```ts
// Additional imports in tests/unit/seo/detail-metadata.test.ts
import type { BotDetailDTO } from '@/types/api-contract';
import { buildDetailMetadata } from '@/components/public/seo-url';

const detail = {
  slug: 'example-bot',
  name: 'Example Bot',
  status: 'active',
  archivedAt: null,
} as BotDetailDTO;

it('builds indexable detail metadata with a self canonical', () => {
  const metadata = buildDetailMetadata({
    detail,
    locale: 'en',
    pathname: '/bots/example-bot',
    title: 'Example Bot Security Audit & Permissions Review | BotHot',
    description: 'Example Bot public configuration summary.',
    indexable: true,
  });
  expect(metadata.alternates?.canonical).toBe('/en/bots/example-bot');
  expect(metadata.robots).toMatchObject({ index: true });
});

it('keeps stale archived details accessible but noindex', () => {
  const metadata = buildDetailMetadata({
    detail: { ...detail, status: 'archived', archivedAt: '2026-09-01T00:00:00.000Z' },
    locale: 'zh',
    pathname: '/bots/example-bot',
    title: 'Example Bot 安全体检报告与权限评测 | BotHot',
    description: '归档详情。',
    indexable: false,
  });
  expect(metadata.alternates?.canonical).toBe('/zh/bots/example-bot');
  expect(metadata.robots).toMatchObject({ index: false });
});
```

Run: `pnpm vitest run tests/unit/seo/detail-metadata.test.ts`
Expected: FAIL because `buildDetailMetadata` is not exported.

- [x] **Step 2: Implement the helper**

Add this complete function to `src/components/public/seo-url.ts`:

```ts
export function buildDetailMetadata(input: {
  detail: BotDetailDTO;
  locale: Locale;
  pathname: string;
  title: string;
  description: string;
  indexable: boolean;
}): Metadata {
  return {
    ...publicMetadata(input.locale, input.pathname, input.title, input.description),
    robots: input.indexable ? INDEXABLE_ROBOTS : NO_INDEX_ROBOTS,
  };
}
```

- [x] **Step 3: Add exact metadata copy to both message catalogs**

Add these keys beside the existing `meta` and `home` keys:

```json
"boards": {
  "homeTitle": "All Bots | BotHot",
  "homeDescription": "Browse the independent BotHot leaderboard for Grok Bots, including public citations, permissions, and audit risk levels.",
  "newTitle": "New Grok Bots | BotHot",
  "newDescription": "Discover Grok Bots first cited in the last 30 days, ranked from daily public-citation snapshots.",
  "trendingTitle": "Trending Grok Bots | BotHot",
  "trendingDescription": "See snapshot-driven Trending results, new citations this week, or the current availability state."
},
"detail": {
  "metaTitle": "{name} Security Audit & Permissions Review | BotHot",
  "metaDescription": "{name}: {risk}. Required permissions: {connectors}. Cited by {github} GitHub repositories and {x} X posts.",
  "noConnectors": "None listed"
}
```

```json
"boards": {
  "homeTitle": "Grok Bot 总榜 | BotHot",
  "homeDescription": "浏览独立的 BotHot Grok Bot 排行榜，查看公开引用、所需权限和审计风险档位。",
  "newTitle": "Grok Bot 新上榜 | BotHot",
  "newDescription": "发现最近 30 天首次被引用的 Grok Bot，排名来自每日公开引用快照。",
  "trendingTitle": "Grok Bot 本周飙升 | BotHot",
  "trendingDescription": "查看由快照驱动的 Trending 结果、本周新增引用或当前开放状态。"
},
"detail": {
  "metaTitle": "{name} 安全体检报告与权限评测 | BotHot",
  "metaDescription": "{name}：{risk}。所需权限：{connectors}。被 {github} 个 GitHub 仓库和 {x} 条 X 推文引用。",
  "noConnectors": "公开页未列出"
}
```

- [x] **Step 4: Wire the locale layout**

Replace the existing `generateMetadata` body in `src/app/[locale]/layout.tsx` with:

```tsx
import { getSiteUrl, publicMetadata } from '@/components/public/seo-url';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    ...publicMetadata(locale, '/', t('title'), t('description')),
    metadataBase: getSiteUrl(),
  };
}
```

The default OG file convention added in Task 5 supplies the route. `publicMetadata` emits its absolute URL explicitly so Next.js development-mode static metadata resolution cannot replace the configured origin with `localhost`; detail metadata selects the detail image route.

- [x] **Step 5: Wire home, new, and Trending metadata**

Add or replace `generateMetadata` in each server page with the matching complete implementation.

```tsx
// src/app/[locale]/page.tsx
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { buildBoardMetadata, type LeaderboardSearchParams } from '@/components/public/seo-url';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LeaderboardSearchParams>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'boards' });
  return buildBoardMetadata({
    locale,
    pathname: '/',
    expectedBoard: 'all_time',
    searchParams: query,
    title: t('homeTitle'),
    description: t('homeDescription'),
  });
}
```

```tsx
// src/app/[locale]/new/page.tsx
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { buildBoardMetadata, type LeaderboardSearchParams } from '@/components/public/seo-url';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LeaderboardSearchParams>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'boards' });
  return buildBoardMetadata({
    locale,
    pathname: '/new',
    expectedBoard: 'new',
    searchParams: query,
    title: t('newTitle'),
    description: t('newDescription'),
  });
}
```

```tsx
// src/app/[locale]/trending/page.tsx
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { buildBoardMetadata, type LeaderboardSearchParams } from '@/components/public/seo-url';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LeaderboardSearchParams>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'boards' });
  return buildBoardMetadata({
    locale,
    pathname: '/trending',
    expectedBoard: 'trending',
    searchParams: query,
    title: t('trendingTitle'),
    description: t('trendingDescription'),
  });
}
```

Preserve each page's T-09 data loading and `export const revalidate = 300`; only metadata changes in this step.

- [x] **Step 6: Wire detail metadata, robots, and JSON-LD**

Add these imports to the T-10 detail page:

```tsx
import type { Metadata } from 'next';
import type { BotDetailDTO } from '@/types/api-contract';
import { getBotDetail } from '@/lib/public-api/detail';
import { PublicApiError } from '@/lib/public-api/errors';
import { isSitemapDetailIndexable } from '@/lib/public-api/sitemap';
import { BotDetailJsonLd } from '@/components/public/structured-data';
import { buildDetailMetadata, getSiteUrl } from '@/components/public/seo-url';
```

Add or replace its metadata function with:

```tsx
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  let detail: BotDetailDTO;
  try {
    detail = await getBotDetail({ slug, locale, userId: null });
  } catch (error) {
    if (error instanceof PublicApiError && error.status === 404) return {};
    throw error;
  }

  const t = await getTranslations({ locale, namespace: 'detail' });
  const badges = await getTranslations({ locale, namespace: 'badges' });
  const connectors = detail.safetyCard.permissions.length > 0
    ? detail.safetyCard.permissions.map((permission) => permission.name).join(', ')
    : t('noConnectors');
  const indexable = isSitemapDetailIndexable(detail.status, detail.archivedAt, new Date());
  return buildDetailMetadata({
    detail,
    locale,
    pathname: `/bots/${encodeURIComponent(slug)}`,
    title: t('metaTitle', { name: detail.name }),
    description: t('metaDescription', {
      name: detail.name,
      risk: badges(detail.safetyCard.safetyLevel),
      connectors,
      github: detail.citations.githubCount,
      x: detail.citations.xCount,
    }),
    indexable,
  });
}
```

Reuse the already-loaded public `detail` in the page component rather than issuing a second uncached domain call. Immediately before the closing page fragment, render structured data only when the same indexability predicate is true:

```tsx
{indexable ? (
  <BotDetailJsonLd detail={detail} locale={locale} siteUrl={getSiteUrl()} />
) : null}
```

Compute `indexable` in the page component with the same `isSitemapDetailIndexable(detail.status, detail.archivedAt, new Date())` expression. Do not change archived-page access or T-10 install-button visibility.

- [x] **Step 7: Preserve noindex on account and form routes**

Preserve the exact T-11 private-page metadata in the existing export or `generateMetadata` result; do not add a second metadata export:

```ts
robots: { index: false, follow: false };
```

Verify it on `src/app/[locale]/submit/page.tsx`, `src/app/[locale]/appeal/[slug]/page.tsx`, and `src/app/[locale]/me/page.tsx`. Keep their existing canonicals or lack of canonicals unchanged; T-12 does not make private pages indexable or alter T-11's `nofollow` policy.

- [x] **Step 8: Run focused tests and static checks**

Run: `pnpm vitest run tests/unit/seo/seo-url.test.ts tests/unit/seo/detail-metadata.test.ts tests/unit/public-api/sitemap.test.ts tests/unit/seo/structured-data.test.ts`
Expected: PASS.

Run: `pnpm typecheck`
Expected: PASS with Next.js 16 Promise-based `params` and `searchParams`.

**Execution reconciliation (2026-11-26):**
- Reused the existing `generateBoardMetadata` / `buildBoardMetadata` architecture instead of duplicating board metadata in `seo-url.ts`; all three boards now use bilingual `boards` copy and append `| BotHot`.
- Added `buildDetailMetadata` beside the detail UI and kept canonical/hreflang absolute through `publicMetadata`.
- Extracted the pure archive-window predicate into `src/lib/public-api/indexability.ts` so the detail page does not import the database-backed sitemap service merely to compute robots/JSON-LD visibility.
- Preserved the request-cached `loadDetail()` and its single UTC-noon timestamp; metadata and JSON-LD use the same loaded detail and indexability result.
- Archived details with missing or invalid archive dates now consistently remain accessible but are `noindex`, omitted from sitemap, and do not emit JSON-LD.
- Submit, appeal, and `/me` retain their exact `noindex, nofollow` metadata.
- Evidence: 27 focused Vitest tests passed; `pnpm typecheck`, `pnpm lint`, and `pnpm check:compliance` passed; all 15 leaderboard Chromium tests passed, including bilingual canonicals, hreflang, and query `noindex` cases.

---

### Task 5: Default and detail bilingual OG ImageResponse routes

**Files:**
- Create: `src/components/public/og.tsx`
- Create: `src/app/[locale]/opengraph-image.tsx`
- Create: `src/app/[locale]/bots/[slug]/opengraph-image.tsx`
- Modify: `messages/en.json`, `messages/zh.json`
- Test: `tests/unit/seo/og.test.ts`

**Interfaces:**
- Consumes: `SafetyLevel`, `Locale`, `getBotDetail`, `getTranslations`, `ImageResponse`.
- Produces:
  - `OG_SIZE = { width: 1200, height: 630 }`
  - `truncateOgText(value: string, maxCharacters?: number): string`
  - `getRiskBadge(level: SafetyLevel, locale: Locale): { color: string; label: string }`
  - Default image exports `alt`, `size`, `contentType`, and `revalidate = 300`
  - Detail image exports `alt`, `size`, `contentType`, and `revalidate = 300`

- [x] **Step 1: Write failing OG policy tests**

```ts
import { describe, expect, it } from 'vitest';
import { getRiskBadge, OG_SIZE, truncateOgText } from '@/components/public/og';

describe('OG presentation policy', () => {
  it('uses the required dimensions', () => {
    expect(OG_SIZE).toEqual({ width: 1200, height: 630 });
  });

  it('truncates by Unicode code point and includes an ellipsis within the limit', () => {
    expect(truncateOgText('短文本', 10)).toBe('短文本');
    expect(truncateOgText('😀'.repeat(20), 10)).toBe(`${'😀'.repeat(9)}…`);
  });

  it('pairs a visible risk color with the exact icon-and-text label', () => {
    expect(getRiskBadge('green', 'en')).toEqual({ color: '#16a34a', label: 'BotHot Audit · Low Risk' });
    expect(getRiskBadge('yellow', 'zh')).toEqual({ color: '#d97706', label: 'BotHot 审计 · 中风险' });
    expect(getRiskBadge('gray', 'en')).toEqual({ color: '#6b7280', label: 'BotHot Audit · Insufficient Info' });
    expect(getRiskBadge('red', 'zh')).toEqual({ color: '#dc2626', label: 'BotHot 审计 · 高风险' });
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/og.test.ts`
Expected: FAIL because `@/components/public/og` does not exist.

- [x] **Step 3: Implement shared OG policy**

```ts
import type { Locale, SafetyLevel } from '@/types/api-contract';

export const OG_SIZE = { width: 1200, height: 630 } as const;

export function truncateOgText(value: string, maxCharacters = 80): string {
  const characters = Array.from(value.trim());
  if (characters.length <= maxCharacters) return characters.join('');
  return `${characters.slice(0, Math.max(0, maxCharacters - 1)).join('')}…`;
}

export function getRiskBadge(level: SafetyLevel, locale: Locale): {
  color: string;
  label: string;
} {
  const labels: Record<SafetyLevel, { en: string; zh: string }> = {
    green: { en: 'BotHot Audit · Low Risk', zh: 'BotHot 审计 · 低风险' },
    yellow: { en: 'BotHot Audit · Medium Risk', zh: 'BotHot 审计 · 中风险' },
    gray: { en: 'BotHot Audit · Insufficient Info', zh: 'BotHot 审计 · 信息不足' },
    red: { en: 'BotHot Audit · High Risk', zh: 'BotHot 审计 · 高风险' },
  };
  const colors: Record<SafetyLevel, string> = {
    green: '#16a34a',
    yellow: '#d97706',
    gray: '#6b7280',
    red: '#dc2626',
  };
  return { color: colors[level], label: labels[level][locale] };
}
```

- [x] **Step 4: Add OG copy**

```json
"og": {
  "defaultTitle": "BotHot — Independent Grok Bot Rankings",
  "defaultDescription": "Compare public citations, requested permissions, and BotHot audit risk levels.",
  "defaultAlt": "BotHot leaderboard and audit preview",
  "detailAlt": "BotHot audit preview",
  "ranked": "All-time rank: #{rank}",
  "unranked": "No all-time rank",
  "citations": "GitHub {github} · X {x}",
  "independent": "Public configuration review · Independent third-party site"
}
```

```json
"og": {
  "defaultTitle": "BotHot — 独立 Grok Bot 排行榜",
  "defaultDescription": "比较公开引用、所需权限和 BotHot 审计风险档位。",
  "defaultAlt": "BotHot 排行榜与审计预览",
  "detailAlt": "BotHot 审计预览",
  "ranked": "总榜名次：#{rank}",
  "unranked": "暂无总榜名次",
  "citations": "GitHub {github} · X {x}",
  "independent": "公开配置审查 · 独立第三方网站"
}
```

- [x] **Step 5: Implement the default locale image**

```tsx
// src/app/[locale]/opengraph-image.tsx
import { ImageResponse } from 'next/og';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { OG_SIZE } from '@/components/public/og';

export const alt = 'BotHot leaderboard and audit preview';
export const size = OG_SIZE;
export const contentType = 'image/png';
export const revalidate = 300;

export default async function Image({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: 'og' });

  return new ImageResponse(
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: 72,
      background: '#f8fafc',
      color: '#111827',
      fontFamily: 'sans-serif',
      border: '16px solid #e2e8f0',
    }}>
      <div style={{ display: 'flex', fontSize: 28, color: '#475569' }}>BotHot</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ display: 'flex', fontSize: 68, fontWeight: 700, lineHeight: 1.08 }}>
          {t('defaultTitle')}
        </div>
        <div style={{ display: 'flex', fontSize: 34, color: '#475569', lineHeight: 1.3 }}>
          {t('defaultDescription')}
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 26, color: '#64748b' }}>{t('independent')}</div>
    </div>,
    OG_SIZE,
  );
}
```

- [x] **Step 6: Implement the detail locale image**

```tsx
// src/app/[locale]/bots/[slug]/opengraph-image.tsx
import { ImageResponse } from 'next/og';
import { notFound } from 'next/navigation';
import type { BotDetailDTO } from '@/types/api-contract';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { getBotDetail } from '@/lib/public-api/detail';
import { PublicApiError } from '@/lib/public-api/errors';
import { getRiskBadge, OG_SIZE, truncateOgText } from '@/components/public/og';

export const alt = 'BotHot audit preview';
export const size = OG_SIZE;
export const contentType = 'image/png';
export const revalidate = 300;

export default async function Image({ params }: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  let detail: BotDetailDTO;
  try {
    detail = await getBotDetail({ slug, locale, userId: null });
  } catch (error) {
    if (error instanceof PublicApiError && error.status === 404) notFound();
    throw error;
  }

  const t = await getTranslations({ locale, namespace: 'og' });
  const badge = getRiskBadge(detail.safetyCard.safetyLevel, locale);
  const rank = detail.rankings.allTime;

  return new ImageResponse(
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: 64,
      background: '#f8fafc',
      color: '#111827',
      fontFamily: 'sans-serif',
      border: '16px solid #e2e8f0',
    }}>
      <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', width: 24, height: 24, borderRadius: 12, background: badge.color }} />
        <div style={{ display: 'flex', fontSize: 28, color: '#334155' }}>{badge.label}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', fontSize: 66, fontWeight: 700, lineHeight: 1.08 }}>
          {truncateOgText(detail.name, 56)}
        </div>
        <div style={{ display: 'flex', fontSize: 32, color: '#475569', lineHeight: 1.3 }}>
          {truncateOgText(detail.summary, 120)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: 25, color: '#64748b' }}>
        <div style={{ display: 'flex' }}>{rank === null ? t('unranked') : t('ranked', { rank })}</div>
        <div style={{ display: 'flex' }}>{t('citations', { github: detail.citations.githubCount, x: detail.citations.xCount })}</div>
      </div>
    </div>,
    OG_SIZE,
  );
}
```

The colored circle is the required non-color-only icon, and the adjacent text carries the exact risk label. No remote image, font download, Grok mark, rating, or review is used.

- [x] **Step 7: Run the OG test and static checks**

Run: `pnpm vitest run tests/unit/seo/og.test.ts`
Expected: PASS.

Run: `pnpm typecheck`
Expected: PASS.

执行记录：共享策略与双语默认/详情 `ImageResponse` 路由已完成；详情图仅使用公开字段，并以独立彩色圆点配合中/英风险文字。`pnpm vitest run tests/unit/seo/og.test.ts`（6 passed）、`pnpm typecheck`、`pnpm lint`、`pnpm check:compliance` 均通过。实际 PNG 响应与页面元数据联动留待 Task 9 Chromium 验收。

---

### Task 6: Bilingual methodology page and public rule presentation

**Files:**
- Create: `src/components/public/methodology.tsx`
- Create: `src/app/[locale]/methodology/page.tsx`
- Modify: `messages/en.json`, `messages/zh.json`
- Test: `tests/unit/seo/methodology.test.ts`

**Interfaces:**
- Consumes: T-10 `auditRules` record, existing `badges` and `footer.disclaimer`, `publicMetadata`.
- Produces:
  - `PUBLIC_RULE_ORDER`
  - `publicRuleEntries(value: unknown): { id: string; name: string; description: string }[]`
  - Default methodology server page with `revalidate = 300`

- [x] **Step 1: Write failing public-rule tests**

```ts
import { describe, expect, it } from 'vitest';
import { PUBLIC_RULE_ORDER, publicRuleEntries } from '@/components/public/methodology';

describe('public methodology rules', () => {
  it('orders exactly the 15 public rule IDs', () => {
    expect(PUBLIC_RULE_ORDER).toEqual([
      'R-01', 'R-02', 'R-03', 'R-04', 'R-05',
      'G-01', 'G-02', 'G-03', 'G-04',
      'Y-01', 'Y-02', 'Y-03', 'Y-04', 'Y-05', 'Y-06',
    ]);
  });

  it('keeps only public names and descriptions and ignores private fields', () => {
    const entries = publicRuleEntries({
      'Y-02': { name: 'Repository write', description: 'Requests repository write access.', keywords: ['private'] },
      'R-01': { name: 'External data destination', description: 'Requests data sent to an external destination.' },
    });
    expect(entries).toEqual([
      { id: 'R-01', name: 'External data destination', description: 'Requests data sent to an external destination.' },
      { id: 'Y-02', name: 'Repository write', description: 'Requests repository write access.' },
    ]);
    expect(JSON.stringify(entries)).not.toContain('private');
  });

  it('ignores malformed entries rather than inventing rule meaning', () => {
    expect(publicRuleEntries({ 'R-01': { name: 42, description: 'x' }, bad: null })).toEqual([]);
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/methodology.test.ts`
Expected: FAIL because `@/components/public/methodology` does not exist.

- [x] **Step 3: Implement the public-rule boundary**

```ts
export const PUBLIC_RULE_ORDER = [
  'R-01', 'R-02', 'R-03', 'R-04', 'R-05',
  'G-01', 'G-02', 'G-03', 'G-04',
  'Y-01', 'Y-02', 'Y-03', 'Y-04', 'Y-05', 'Y-06',
] as const;

export interface PublicRuleEntry {
  id: string;
  name: string;
  description: string;
}

export function publicRuleEntries(value: unknown): PublicRuleEntry[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  return PUBLIC_RULE_ORDER.flatMap((id) => {
    const entry = record[id];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return [];
    const copy = entry as Record<string, unknown>;
    if (typeof copy.name !== 'string' || typeof copy.description !== 'string') return [];
    return [{ id, name: copy.name, description: copy.description }];
  });
}
```

- [x] **Step 4: Add complete methodology copy**

The public `auditRules` record remains owned by T-10. Its 15 entries must describe only these public behaviors from PRD §5.3: external data destinations/webhooks, hidden or deceptive instructions, credential collection, unconfirmed destructive/payment/bulk-send actions, obfuscated content, custom code, custom MCP services, private skills, incomplete public information, send permissions, repository write permissions, command/file-write permissions, financial connectors, unattended Routine writes, and sensitive-data read permissions. Do not publish detection keywords, expressions, or allowlists.

```json
"methodology": {
  "title": "Audit Methodology",
  "description": "How BotHot reviews public Bot configuration, calculates Phase 1 rankings, operates Trending, and handles appeals.",
  "intro": "This page explains the current Phase 1 rules and formulas. It describes risk signals, not a promise about runtime behavior.",
  "updated": "Last updated: 2026-11-25",
  "scopeTitle": "Audit scope",
  "scopeBody": "BotHot audits only the configuration shown on a Bot's public page, including instructions, skill descriptions, and requested connectors. It cannot inspect custom code, scripts, MCP services, or private skills. Audit results are risk indicators, do not represent actual runtime behavior, and are not a safety guarantee. Review permissions on the official page before installing.",
  "levelsTitle": "Four risk levels",
  "levels": {
    "green": "No listed risk rule matched.",
    "yellow": "High-impact permissions are present; review the requested scopes carefully.",
    "gray": "The Bot depends on parts BotHot cannot inspect, so hidden risk cannot be ruled out.",
    "red": "A high-risk rule matched."
  },
  "priorityTitle": "Decision priority",
  "priorityBody": "When multiple rules match, the highest level wins: red high risk, then gray insufficient info, then yellow medium risk, then green low risk. Gray ranks above yellow because an uninspectable dependency can hide high-risk behavior.",
  "rulesTitle": "Public rule catalog",
  "rulesIntro": "The catalog lists public rule IDs, names, and descriptions only. Detection keywords, regular expressions, domain allowlists, and connector-risk implementation details are not published.",
  "reviewTitle": "Human review process",
  "reviewSteps": [
    "Scripts perform an initial rule pass.",
    "Reviewer A assigns labels and writes evidence summaries.",
    "Reviewer B reviews every red, yellow, and gray Bot and a random 20% sample of green Bots.",
    "If reviewers disagree, the higher-risk level is used.",
    "English evidence is the source text; Chinese risk reasons, rule explanations, and permission explanations are proofread before publication.",
    "An unproofread Chinese report shows the English dynamic safety block as a whole while static labels remain Chinese."
  ],
  "scoringTitle": "Phase 1 ColdStart Score",
  "scoringBody": "For each channel s in GitHub and X, N_s is the number of distinct citing authors after removing self and team citations. Channel contribution is capped at 1.0. If a channel has fewer than 20 Bots with N_s > 0, its maximum observed log value is used instead of P95; at 20 or more, P95 is used.",
  "scoreFormula": "Ĉ_s = min(1, ln(1 + N_s) / P95_s)\nColdStart Score = Σ_s w_s × Ĉ_s × safety multiplier\nDisplay score = round(100 × ColdStart Score / 0.80)",
  "weightsTitle": "Phase 1 channel weights",
  "githubWeight": "GitHub: 0.45",
  "xWeight": "X: 0.35",
  "blogWeight": "Blog/Reddit: 0.20, with no Phase 1 data",
  "denominator": "Phase 1 display denominator: 0.80",
  "safetyMultipliers": "Safety multipliers: green 1.0, yellow 1.0, gray 0.8; red receives no rank.",
  "tieBreak": "Equal scores are ordered by the most recent citation, then earlier collection time. Safety level is not a tie-break bonus.",
  "trendingTitle": "Trending formulas and availability",
  "trendingFormula": "d(c) = (2 / (age_days(c) + 2)) ^ G, with G = 1.8\nTrending Score = Σ_s w_s × ln(1 + Σ recent citations d(c)) × safety multiplier\nWeekly growth = (recent 7-day citation score − previous 7-day citation score) / max(previous 7-day citation score, 1)",
  "trendingFormal": "Formal Trending requires at least 3 new distinct citing authors in 7 days. It opens after 14 days when at least 10 Bots have new citations in the last 7 days. Each row shows weekly growth.",
  "trendingSimple": "Starting on day 15, if formal conditions are not met, the simplified board requires at least 1 new distinct citing author, applies no time decay, and shows the count of new citations in the last 7 days.",
  "trendingClosed": "Before the simplified board is available, the page explains that Trending is not open and provides an empty state. The frontend uses the snapshot-provided mode and does not calculate an opening date.",
  "appealTitle": "Appeal process",
  "appealSteps": [
    "Authors of red, yellow, or gray Bots can appeal a specific rule.",
    "The signed-in X handle must match the author handle; otherwise manual identity review is required.",
    "The author selects rules, gives a reason, and may provide supporting URLs.",
    "A reviewer who did not participate in the original decision handles the appeal within 7 calendar days.",
    "The outcome and bilingual reason are public. A rejected rule has a 30-day cooldown for the same Bot version; a changed configuration hash permits a new appeal and recheck."
  ],
  "fairnessTitle": "Fairness principles",
  "fairnessPoints": [
    "Payment never affects ranking or risk level.",
    "Authors cannot pay for an audit or re-review.",
    "Any future sponsored content must be labeled and separated from the organic leaderboard.",
    "Safety levels only penalize or filter results; green never receives a bonus."
  ],
  "changesTitle": "Change record",
  "changesBody": "Initial Phase 1 methodology published 2026-11-25. Rule or parameter changes must record their effective date on this page."
}
```

```json
"methodology": {
  "title": "审计方法论",
  "description": "BotHot 如何审查公开 Bot 配置、计算 Phase 1 排名、运行 Trending 并处理申诉。",
  "intro": "本页说明当前 Phase 1 的规则与公式。审计结果描述风险信号，不代表实际运行行为。",
  "updated": "最近更新：2026-11-25",
  "scopeTitle": "审计范围",
  "scopeBody": "BotHot 只检查 Bot 公开页面展示的配置，包括指令、skills 描述和所需连接器；无法检查自定义代码、脚本、MCP 服务或私有 skills。审计结果是风险提示，不代表 Bot 的实际运行行为，也不构成任何安全保证。安装前请在官方页面核对授权范围。",
  "levelsTitle": "四档风险定义",
  "levels": {
    "green": "未命中任何已列出的风险规则。",
    "yellow": "涉及高权限操作，需要仔细核对授权范围。",
    "gray": "Bot 依赖无法审计的部分，因此不能排除隐藏风险。",
    "red": "命中高风险规则。"
  },
  "priorityTitle": "判定优先级",
  "priorityBody": "命中多条规则时取最高档：🔴 高风险 > ⚪ 信息不足 > 🟡 中风险 > 🟢 低风险。⚪ 排在 🟡 之前，是因为无法审计的依赖可能隐藏高风险行为。",
  "rulesTitle": "公开规则目录",
  "rulesIntro": "目录只公开规则 ID、名称和描述，不公开检测关键词、正则、域名白名单或连接器风险表实现细节。",
  "reviewTitle": "人工复核流程",
  "reviewSteps": [
    "脚本先按规则库进行初筛。",
    "审核员 A 打标并撰写证据摘要。",
    "审核员 B 复核所有 🔴、🟡、⚪ Bot，并随机抽检 20% 的 🟢 Bot。",
    "两人意见不一致时采用更高风险档位。",
    "英文为审计文案原稿；中文风险理由、规则说明和权限说明必须经过人工校对。",
    "中文未校对时，动态安全文案整块显示英文，静态标签仍显示中文。"
  ],
  "scoringTitle": "Phase 1 冷启动分",
  "scoringBody": "对 GitHub 和 X 每个渠道 s，N_s 是去除自引和团队引用后的去重引用作者数。单渠道贡献上限为 1.0。某渠道 N_s > 0 的 Bot 少于 20 个时，用该渠道最大值代替 P95；达到 20 个后使用 P95。",
  "scoreFormula": "Ĉ_s = min(1, ln(1 + N_s) / P95_s)\nColdStart Score = Σ_s w_s × Ĉ_s × 安全系数\n展示分 = round(100 × ColdStart Score / 0.80)",
  "weightsTitle": "Phase 1 渠道权重",
  "githubWeight": "GitHub：0.45",
  "xWeight": "X：0.35",
  "blogWeight": "博客/Reddit：0.20，Phase 1 无数据",
  "denominator": "Phase 1 展示分分母：0.80",
  "safetyMultipliers": "安全系数：🟢 1.0、🟡 1.0、⚪ 0.8；🔴 不计名次。",
  "tieBreak": "同分时按最近引用时间排序，仍相同则按更早收录时间排序；不按安全等级加分。",
  "trendingTitle": "Trending 公式与开放状态",
  "trendingFormula": "d(c) = (2 / (age_days(c) + 2)) ^ G，其中 G = 1.8\nTrending Score = Σ_s w_s × ln(1 + Σ 近 7 天引用 d(c)) × 安全系数\n周涨跌幅 = (近 7 天新增引用分 − 前 7 天新增引用分) / max(前 7 天新增引用分, 1)",
  "trendingFormal": "正式 Trending 要求近 7 天至少有 3 个新增去重引用作者。上线满 14 天且近 7 天有新增引用的 Bot 不少于 10 个时开放，每行显示周涨跌幅。",
  "trendingSimple": "第 15 天起若未满足正式条件，先显示简化版：至少 1 个新增去重引用作者，不做时间衰减，每行显示近 7 天新增引用数。",
  "trendingClosed": "简化版开放前，页面显示 Trending 尚未开放、空状态和投稿入口。前端只使用快照提供的模式，不自行计算开放日期。",
  "appealTitle": "申诉流程",
  "appealSteps": [
    "🔴、🟡、⚪ Bot 的作者可以针对具体规则申诉。",
    "登录的 X Handle 必须与作者 Handle 一致，否则需要人工核实身份。",
    "作者选择规则、填写理由，并可提供补充材料链接。",
    "由未参与原判定的人处理，提交后 7 个自然日内结案。",
    "处理结果和中英文理由公开。同一 Bot、同一版本、同一规则被驳回后有 30 天冷却期；配置哈希变化后可立即重新申诉并触发复检。"
  ],
  "fairnessTitle": "公正性原则",
  "fairnessPoints": [
    "任何付费都不影响排名或风险评级。",
    "禁止作者付费购买审计或复审。",
    "未来赞助内容必须明确标注，并与自然榜单分开展示。",
    "安全评级只做惩罚和筛选，🟢 不加分。"
  ],
  "changesTitle": "变更记录",
  "changesBody": "Phase 1 初始方法论发布于 2026-11-25。规则或参数变更时，必须在本页记录生效日期。"
}
```

- [x] **Step 5: Implement the methodology page**

```tsx
// src/app/[locale]/methodology/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { publicRuleEntries } from '@/components/public/methodology';

export const revalidate = 300;

interface MethodologyCopy {
  title: string;
  description: string;
  intro: string;
  updated: string;
  scopeTitle: string;
  scopeBody: string;
  levelsTitle: string;
  levels: Record<'green' | 'yellow' | 'gray' | 'red', string>;
  priorityTitle: string;
  priorityBody: string;
  rulesTitle: string;
  rulesIntro: string;
  reviewTitle: string;
  reviewSteps: string[];
  scoringTitle: string;
  scoringBody: string;
  scoreFormula: string;
  weightsTitle: string;
  githubWeight: string;
  xWeight: string;
  blogWeight: string;
  denominator: string;
  safetyMultipliers: string;
  tieBreak: string;
  trendingTitle: string;
  trendingFormula: string;
  trendingFormal: string;
  trendingSimple: string;
  trendingClosed: string;
  appealTitle: string;
  appealSteps: string[];
  fairnessTitle: string;
  fairnessPoints: string[];
  changesTitle: string;
  changesBody: string;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'methodology' });
  return publicMetadata(locale, '/methodology', t('title'), t('description'));
}

export default async function MethodologyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages({ locale });
  const copy = messages.methodology as unknown as MethodologyCopy;
  const rules = publicRuleEntries(messages.auditRules);
  const badges = await getTranslations({ locale, namespace: 'badges' });
  const disclaimer = await getTranslations({ locale, namespace: 'footer' });
  const sectionStyle = 'scroll-mt-24 border-b border-neutral-200 py-8';

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-3xl font-bold">{copy.title}</h1>
      <p className="mt-4 text-neutral-600">{copy.intro}</p>
      <p className="mt-2 text-sm text-neutral-500">{copy.updated}</p>

      <section id="scope" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.scopeTitle}</h2>
        <p className="mt-3 leading-7 text-neutral-700">{copy.scopeBody}</p>
      </section>

      <section id="levels" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.levelsTitle}</h2>
        <dl className="mt-4 space-y-4">
          {(['green', 'yellow', 'gray', 'red'] as const).map((level) => (
            <div key={level} className="rounded-lg border border-neutral-200 p-4">
              <dt className="font-medium">{badges(level)}</dt>
              <dd className="mt-1 text-sm text-neutral-600">{copy.levels[level]}</dd>
            </div>
          ))}
        </dl>
        <h3 className="mt-6 font-semibold">{copy.priorityTitle}</h3>
        <p className="mt-2 leading-7 text-neutral-700">{copy.priorityBody}</p>
      </section>

      <section id="rules" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.rulesTitle}</h2>
        <p className="mt-3 text-neutral-600">{copy.rulesIntro}</p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-300">
                <th className="py-3 pr-4">ID</th>
                <th className="py-3 pr-4">{locale === 'zh' ? '规则' : 'Rule'}</th>
                <th className="py-3">{locale === 'zh' ? '公开描述' : 'Public description'}</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id} className="border-b border-neutral-200 align-top">
                  <td className="py-3 pr-4 font-mono">{rule.id}</td>
                  <td className="py-3 pr-4 font-medium">{rule.name}</td>
                  <td className="py-3 text-neutral-600">{rule.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="review" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.reviewTitle}</h2>
        <ol className="mt-4 list-decimal space-y-2 pl-6 text-neutral-700">
          {copy.reviewSteps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </section>

      <section id="scoring" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.scoringTitle}</h2>
        <p className="mt-3 leading-7 text-neutral-700">{copy.scoringBody}</p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-neutral-100 p-4 text-sm">{copy.scoreFormula}</pre>
        <h3 className="mt-6 font-semibold">{copy.weightsTitle}</h3>
        <ul className="mt-3 list-disc space-y-2 pl-6 text-neutral-700">
          <li>{copy.githubWeight}</li>
          <li>{copy.xWeight}</li>
          <li>{copy.blogWeight}</li>
          <li>{copy.denominator}</li>
          <li>{copy.safetyMultipliers}</li>
          <li>{copy.tieBreak}</li>
        </ul>
      </section>

      <section id="trending" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.trendingTitle}</h2>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-neutral-100 p-4 text-sm">{copy.trendingFormula}</pre>
        <p className="mt-4 leading-7 text-neutral-700">{copy.trendingFormal}</p>
        <p className="mt-3 leading-7 text-neutral-700">{copy.trendingSimple}</p>
        <p className="mt-3 leading-7 text-neutral-700">{copy.trendingClosed}</p>
      </section>

      <section id="appeals" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.appealTitle}</h2>
        <ol className="mt-4 list-decimal space-y-2 pl-6 text-neutral-700">
          {copy.appealSteps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </section>

      <section id="fairness" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.fairnessTitle}</h2>
        <ul className="mt-4 list-disc space-y-2 pl-6 text-neutral-700">
          {copy.fairnessPoints.map((point) => <li key={point}>{point}</li>)}
        </ul>
      </section>

      <section id="changes" className={sectionStyle}>
        <h2 className="text-xl font-semibold">{copy.changesTitle}</h2>
        <p className="mt-3 text-neutral-700">{copy.changesBody}</p>
      </section>

      <aside className="mt-8 rounded-lg border border-neutral-300 bg-neutral-50 p-5 text-sm leading-6 text-neutral-600">
        {disclaimer('disclaimer')}
      </aside>
    </main>
  );
}
```

- [x] **Step 6: Run focused tests and static checks**

Run: `pnpm vitest run tests/unit/seo/methodology.test.ts tests/unit/seo/seo-url.test.ts`
Expected: PASS.

Run: `pnpm typecheck && pnpm lint && pnpm check:compliance`
Expected: PASS; the methodology page exposes 15 public rules and no private detection data.

执行记录：公开规则边界、双语方法论页与完整公式说明已完成。页面不新增嵌套 `<main>`；周增长按实际服务在 previous 缺失或为 0 时返回 `null`，未采用计划示例中的 `max(previous, 1)`；复核与申诉文案未声称 Reviewer-B 抽检、分歧处理或独立申诉复核。聚焦 Vitest 10 passed，类型检查、Lint、合规检查均通过。

---

### Task 7: Factual privacy, terms, disclaimer, and optional contact pages

**Files:**
- Create: `src/components/public/content-page.tsx`
- Create: `src/components/public/legal-page.tsx`
- Create: `src/components/public/contact.ts`
- Create: `src/app/[locale]/privacy/page.tsx`
- Create: `src/app/[locale]/terms/page.tsx`
- Create: `src/app/[locale]/disclaimer/page.tsx`
- Create: `src/app/[locale]/contact/page.tsx`
- Modify: `messages/en.json`, `messages/zh.json`
- Modify: `.env.example`
- Test: `tests/unit/seo/contact-content.test.ts`

**Interfaces:**
- Consumes: `publicMetadata`, `Locale`, `getMessages`, `getTranslations`, `setRequestLocale`, existing footer links.
- Produces:
  - `normalizeContactEmail(value: string | undefined): string | null`
  - `ContentPage({ title, description, sections, updated? })`
  - `LegalPageKey = 'privacy' | 'terms' | 'disclaimer'`
  - `readLegalCopy(locale: Locale, key: LegalPageKey): Promise<LegalPageCopy>`
  - `generateLegalMetadata(locale: Locale, key: LegalPageKey): Promise<Metadata>`
  - Four server pages with `revalidate = 300`

- [x] **Step 1: Write failing contact and content tests**

```ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ContentPage } from '@/components/public/content-page';
import { normalizeContactEmail } from '@/components/public/contact';

describe('optional contact email', () => {
  it('returns null for empty or invalid values', () => {
    expect(normalizeContactEmail(undefined)).toBeNull();
    expect(normalizeContactEmail('   ')).toBeNull();
    expect(normalizeContactEmail('not-an-email')).toBeNull();
  });

  it('trims a valid configured address without inventing a fallback', () => {
    expect(normalizeContactEmail(' team@example.test ')).toBe('team@example.test');
  });
});

describe('static content page', () => {
  it('renders titled sections with stable anchor IDs', () => {
    const html = renderToStaticMarkup(createElement(ContentPage, {
      title: 'Privacy Policy',
      description: 'Current Phase 1 data behavior.',
      sections: [{
        id: 'accounts',
        title: 'Accounts',
        paragraphs: ['BotHot uses GitHub and X sign-in.'],
      }],
    }));
    expect(html).toContain('<h1>Privacy Policy</h1>');
    expect(html).toContain('id="accounts"');
    expect(html).toContain('<h2>Accounts</h2>');
    expect(html).toContain('BotHot uses GitHub and X sign-in.');
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/contact-content.test.ts`
Expected: FAIL because the content and contact modules do not exist.

- [x] **Step 3: Implement the shared content and contact helpers**

```tsx
// src/components/public/content-page.tsx
export interface ContentSection {
  id: string;
  title: string;
  paragraphs: string[];
}

export function ContentPage({ title, description, sections, updated }: {
  title: string;
  description: string;
  sections: ContentSection[];
  updated?: string;
}) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-4 leading-7 text-neutral-600">{description}</p>
      {updated ? <p className="mt-2 text-sm text-neutral-500">{updated}</p> : null}
      <div className="mt-8 space-y-8">
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-24 border-b border-neutral-200 pb-8">
            <h2 className="text-xl font-semibold">{section.title}</h2>
            <div className="mt-3 space-y-3">
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="leading-7 text-neutral-700">{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
```

```ts
// src/components/public/contact.ts
export function normalizeContactEmail(value: string | undefined): string | null {
  const email = value?.trim() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
```

- [x] **Step 4: Add complete factual legal and contact copy**

```json
"legal": {
  "privacy": {
    "title": "Privacy Policy",
    "description": "How the current BotHot Phase 1 service handles account, interaction, submission, appeal, and tracking data.",
    "sections": [
      {
        "id": "accounts",
        "title": "Account identity",
        "paragraphs": [
          "BotHot uses Auth.js with GitHub and X sign-in and requests only the basic profile access needed for those flows. BotHot stores the provider account identifier, handle, account creation date when available, and an account-weight value. It does not request permission to post or write on the provider's behalf.",
          "GitHub and X receive the sign-in request and apply their own privacy policies. BotHot does not claim that those providers share data with BotHot beyond the sign-in response."
        ]
      },
      {
        "id": "cookies",
        "title": "Session and language cookies",
        "paragraphs": [
          "Auth.js uses a JWT session cookie with a seven-day maximum session age. A short-lived account-linking cookie is used only while linking another provider. If a language preference is stored, the locale cookie contains only the selected language.",
          "Phase 1 does not add advertising or analytics cookies."
        ]
      },
      {
        "id": "interactions",
        "title": "Votes and bookmarks",
        "paragraphs": [
          "Votes and bookmarks are associated with the signed-in user and Bot. The service records the selected state and timestamps; vote records can also include the navigation source. Daily aggregate metrics count votes, bookmarks, and outbound clicks. Phase 1 displays raw vote counts and does not use votes in ranking scores."
        ]
      },
      {
        "id": "submissions-appeals",
        "title": "Submissions and appeals",
        "paragraphs": [
          "A submission can contain the official Bot URL, an optional reason, and up to five citation URLs. An appeal can contain the Bot ID, selected rule IDs, a reason, an optional contact email, and up to five supporting URLs. Status and timestamps are retained for review and public appeal outcomes.",
          "Do not place passwords, API keys, session tokens, private configuration, or other secrets in these fields."
        ]
      },
      {
        "id": "outbound",
        "title": "Outbound click tracking",
        "paragraphs": [
          "When an install click sends a beacon, BotHot records the Bot ID, source page, board and rank when available, locale, session identifier when available, sanitized referrer, a daily-keyed IP hash, and duplicate or exclusion flags. The event does not store the raw IP address. Hashed values are also used for rate limiting and deduplication."
        ]
      },
      {
        "id": "logs",
        "title": "Operational logs",
        "paragraphs": [
          "Error monitoring can process technical request and error metadata when enabled. Application code must not write credentials, private configuration, prompts, or raw skill content to logs."
        ]
      },
      {
        "id": "deletion",
        "title": "Account deletion",
        "paragraphs": [
          "An ordinary user can request account deletion from the personal center. The service removes linked identities, votes, and bookmarks; clears direct user identifiers from outbound events and citation records; and clears identifying submission and appeal fields. The user row is soft-deleted rather than physically removed.",
          "De-identified review and statistical references, including role and account creation time needed for audit integrity, are retained. Staff accounts cannot use self-service deletion and must contact an administrator. This is not a claim that every pseudonymous record is physically erased."
        ]
      }
    ]
  },
  "terms": {
    "title": "Terms of Service",
    "description": "Current product rules for using BotHot rankings, audit information, submissions, and appeals.",
    "sections": [
      {
        "id": "independent",
        "title": "Independent third-party service",
        "paragraphs": [
          "BotHot is an independent third-party website and is not affiliated with, endorsed by, or authorized by SpaceXSI, xAI, or X. Grok and related names and marks belong to their respective owners."
        ]
      },
      {
        "id": "rankings",
        "title": "Rankings and snapshots",
        "paragraphs": [
          "Rankings are calculated from daily UTC snapshots and can change as public citations, Bot status, or published parameters change. The methodology page explains the current formulas and change date. Phase 1 votes are displayed as raw counts and do not affect ranking."
        ]
      },
      {
        "id": "audit-scope",
        "title": "Audit scope",
        "paragraphs": [
          "BotHot reviews only configuration shown on a Bot's public page. It cannot inspect custom code, scripts, MCP services, or private skills. Results are risk indicators, do not represent actual runtime behavior, and are not a safety guarantee. Check the official page and requested permissions before installing."
        ]
      },
      {
        "id": "appeals",
        "title": "Appeals",
        "paragraphs": [
          "Authors can appeal red, yellow, or gray results after identity verification. Appeals are handled within seven calendar days, outcomes and bilingual reasons are public, and a rejected rule has a 30-day cooldown for the same Bot version. A changed configuration hash allows a new appeal and recheck."
        ]
      },
      {
        "id": "fairness",
        "title": "Fairness",
        "paragraphs": [
          "Payment does not affect ranking or risk level. Authors cannot pay for an audit or re-review. Any future sponsored content must be labeled and separated from the organic leaderboard."
        ]
      },
      {
        "id": "third-party",
        "title": "Third-party links and sign-in",
        "paragraphs": [
          "Official install links open x.ai directly. GitHub and X sign-in and external citation links are governed by those third-party services. BotHot does not control their availability or policies."
        ]
      }
    ]
  },
  "disclaimer": {
    "title": "Independent Disclaimer",
    "description": "BotHot's independence, audit limits, and third-party relationship statement.",
    "sections": [
      {
        "id": "independence",
        "title": "Independent statement",
        "paragraphs": [
          "BotHot is an independent third-party website and is not affiliated with, endorsed by, or authorized by SpaceXSI, xAI, or X. Grok and related names and marks belong to their respective owners. BotHot audits only review the configuration shown on a Bot's public page and cannot inspect custom code, MCP servers, or private skills. Audit results do not represent a Bot's actual runtime behavior and are not a safety guarantee. Please review the permissions on the official page before installing."
        ]
      },
      {
        "id": "ranking",
        "title": "Rankings can change",
        "paragraphs": [
          "Rankings can be adjusted when snapshots, public citations, Bot status, rules, or parameters change. Audit levels describe the reviewed public configuration and are not a statement about every possible runtime behavior."
        ]
      },
      {
        "id": "appeals",
        "title": "Appeal mechanism",
        "paragraphs": [
          "Authors can use the appeal process described in the methodology page. Published outcomes and reasons are available on the relevant detail page."
        ]
      }
    ]
  },
  "contact": {
    "title": "Contact",
    "description": "Product questions, rights requests, and appeal assistance.",
    "intro": "Use the configured contact email for product questions, rights requests, or appeal assistance.",
    "missing": "Contact email must be configured before publication.",
    "emailLabel": "Email"
  }
}
```

```json
"legal": {
  "privacy": {
    "title": "隐私政策",
    "description": "BotHot 当前 Phase 1 服务如何处理账号、互动、投稿、申诉和埋点数据。",
    "sections": [
      {
        "id": "accounts",
        "title": "账号身份",
        "paragraphs": [
          "BotHot 通过 Auth.js 提供 GitHub 和 X 登录，只申请这些流程所需的基础资料权限。BotHot 保存提供方账号标识、Handle、可获取的账号创建时间，以及账号权重值；不申请代表用户发帖或写入的权限。",
          "GitHub 和 X 会收到登录请求，并适用其自身的隐私政策。除登录响应外，BotHot 不声称这些提供方会向 BotHot 共享其他数据。"
        ]
      },
      {
        "id": "cookies",
        "title": "Session 与语言 Cookie",
        "paragraphs": [
          "Auth.js 使用最长七天的 JWT Session Cookie。绑定其他提供方时只使用短期绑定 Cookie。如果保存语言偏好，语言 Cookie 只包含所选语言。",
          "Phase 1 不新增广告或分析 Cookie。"
        ]
      },
      {
        "id": "interactions",
        "title": "投票与收藏",
        "paragraphs": [
          "投票和收藏与登录用户及 Bot 关联。服务记录目标状态和时间；投票记录还可能包含导航来源。每日聚合指标统计投票、收藏和出站点击。Phase 1 展示原始票数，投票不影响排名分数。"
        ]
      },
      {
        "id": "submissions-appeals",
        "title": "投稿与申诉",
        "paragraphs": [
          "投稿可包含官方 Bot URL、可选理由和最多五个引用 URL。申诉可包含 Bot ID、所选规则 ID、理由、可选联系邮箱和最多五个补充材料 URL。服务保留状态和时间用于审核，并公开申诉处理结果。",
          "不要在表单中填写密码、API Key、Session 令牌、私有配置或其他秘密。"
        ]
      },
      {
        "id": "outbound",
        "title": "出站点击埋点",
        "paragraphs": [
          "安装点击发送 beacon 时，BotHot 记录 Bot ID、来源页面、可获取的榜单和名次、语言、可获取的会话标识、清洗后的 Referrer、按日期加盐的 IP 哈希，以及重复或排除标记。事件不保存原始 IP 地址。哈希值还用于限流和去重。"
        ]
      },
      {
        "id": "logs",
        "title": "运行日志",
        "paragraphs": [
          "启用错误监控时，可能处理技术请求和错误元数据。应用代码不得把凭证、私有配置、提示词或 skills 原文写入日志。"
        ]
      },
      {
        "id": "deletion",
        "title": "账户删除",
        "paragraphs": [
          "普通用户可在个人中心申请删除账户。服务会移除已绑定身份、投票和收藏；清除出站事件和引用记录中的直接用户标识；并清除投稿和申诉中的身份字段。用户行采用软删除，不物理删除。",
          "为保持审核完整性，保留去标识化审核和统计引用，包括角色和账号创建时间。员工账号不能自助删除，必须联系管理员。这不表示所有假名化记录都被物理清除。"
        ]
      }
    ]
  },
  "terms": {
    "title": "用户协议",
    "description": "当前 BotHot 排行榜、审计信息、投稿和申诉的产品规则。",
    "sections": [
      {
        "id": "independent",
        "title": "独立第三方服务",
        "paragraphs": [
          "BotHot 是独立的第三方网站，与 SpaceXSI、xAI 及 X 均无关联，也未获得其认可或授权。Grok 及相关名称和商标归其各自权利人所有。"
        ]
      },
      {
        "id": "rankings",
        "title": "排名与快照",
        "paragraphs": [
          "排名根据每日 UTC 快照计算，并可能随公开引用、Bot 状态或已发布参数的变化而调整。方法论页说明当前公式和变更日期。Phase 1 展示原始票数，投票不影响排名。"
        ]
      },
      {
        "id": "audit-scope",
        "title": "审计范围",
        "paragraphs": [
          "BotHot 只检查 Bot 公开页面展示的配置，无法检查自定义代码、脚本、MCP 服务或私有 skills。审计结果是风险提示，不代表实际运行行为，也不构成任何安全保证。安装前请在官方页面核对授权范围。"
        ]
      },
      {
        "id": "appeals",
        "title": "申诉",
        "paragraphs": [
          "作者完成身份核实后可申诉 🔴、🟡、⚪ 结果。申诉在七个自然日内处理，处理结果和中英文理由公开。同一 Bot、同一版本、同一规则被驳回后有 30 天冷却期；配置哈希变化后可重新申诉并复检。"
        ]
      },
      {
        "id": "fairness",
        "title": "公正性",
        "paragraphs": [
          "付费不影响排名或风险评级。禁止作者付费购买审计或复审。未来赞助内容必须明确标注，并与自然榜单分开展示。"
        ]
      },
      {
        "id": "third-party",
        "title": "第三方链接与登录",
        "paragraphs": [
          "官方安装链接直接打开 x.ai。GitHub 和 X 登录及外部引用链接适用这些第三方服务的可用性和政策，BotHot 无法控制其服务。"
        ]
      }
    ]
  },
  "disclaimer": {
    "title": "独立免责声明",
    "description": "BotHot 的独立性、审计范围限制和第三方关系声明。",
    "sections": [
      {
        "id": "independence",
        "title": "独立声明",
        "paragraphs": [
          "BotHot 是独立的第三方网站，与 SpaceXSI、xAI 及 X 均无关联，也未获得其认可或授权。Grok 及相关名称和商标归其各自权利人所有。BotHot 审计只检查 Bot 公开页面展示的配置，无法检查自定义代码、MCP 服务和私有 skills；审计结果不代表 Bot 的实际运行行为，也不构成任何安全保证。安装前请在官方页面核对授权范围。"
        ]
      },
      {
        "id": "ranking",
        "title": "排名可能调整",
        "paragraphs": [
          "快照、公开引用、Bot 状态、规则或参数变化时，排名可能调整。审计档位描述所审查的公开配置，不代表所有可能的运行行为。"
        ]
      },
      {
        "id": "appeals",
        "title": "申诉机制",
        "paragraphs": [
          "作者可使用方法论页说明的申诉流程。已公布的处理结果和理由显示在对应详情页。"
        ]
      }
    ]
  },
  "contact": {
    "title": "联系我们",
    "description": "产品问题、权利请求和申诉协助。",
    "intro": "产品问题、权利请求或申诉协助，请使用已配置的联系邮箱。",
    "missing": "发布前需配置联系邮箱。",
    "emailLabel": "邮箱"
  }
}
```

- [x] **Step 5: Implement the legal loader and renderer**

```tsx
// src/components/public/legal-page.tsx
import type { Metadata } from 'next';
import { getMessages, getTranslations } from 'next-intl/server';
import { ContentPage, type ContentSection } from './content-page';
import { publicMetadata, type Locale } from './seo-url';

export type LegalPageKey = 'privacy' | 'terms' | 'disclaimer';

export interface LegalPageCopy {
  title: string;
  description: string;
  sections: ContentSection[];
}

export async function readLegalCopy(locale: Locale, key: LegalPageKey): Promise<LegalPageCopy> {
  const messages = await getMessages({ locale });
  const legal = messages.legal as unknown as Record<LegalPageKey, LegalPageCopy>;
  return legal[key];
}

export async function generateLegalMetadata(
  locale: Locale,
  key: LegalPageKey,
): Promise<Metadata> {
  const copy = await readLegalCopy(locale, key);
  return publicMetadata(locale, `/${key}`, copy.title, copy.description);
}

export function LegalPage({ copy }: { copy: LegalPageCopy }) {
  return <ContentPage title={copy.title} description={copy.description} sections={copy.sections} />;
}
```

- [x] **Step 6: Implement the privacy, terms, and disclaimer routes**

```tsx
// src/app/[locale]/privacy/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { generateLegalMetadata, LegalPage, readLegalCopy } from '@/components/public/legal-page';

export const revalidate = 300;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? generateLegalMetadata(locale, 'privacy') : {};
}

export default async function PrivacyPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <LegalPage copy={await readLegalCopy(locale, 'privacy')} />;
}
```

```tsx
// src/app/[locale]/terms/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { generateLegalMetadata, LegalPage, readLegalCopy } from '@/components/public/legal-page';

export const revalidate = 300;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? generateLegalMetadata(locale, 'terms') : {};
}

export default async function TermsPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <LegalPage copy={await readLegalCopy(locale, 'terms')} />;
}
```

```tsx
// src/app/[locale]/disclaimer/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { generateLegalMetadata, LegalPage, readLegalCopy } from '@/components/public/legal-page';

export const revalidate = 300;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? generateLegalMetadata(locale, 'disclaimer') : {};
}

export default async function DisclaimerPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <LegalPage copy={await readLegalCopy(locale, 'disclaimer')} />;
}
```

- [x] **Step 7: Implement the contact route and empty template**

```tsx
// src/app/[locale]/contact/page.tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { normalizeContactEmail } from '@/components/public/contact';

export const revalidate = 300;

interface ContactCopy {
  title: string;
  description: string;
  intro: string;
  missing: string;
  emailLabel: string;
}

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const messages = await getMessages({ locale });
  const copy = messages.legal.contact as unknown as ContactCopy;
  return publicMetadata(locale, '/contact', copy.title, copy.description);
}

export default async function ContactPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages({ locale });
  const copy = messages.legal.contact as unknown as ContactCopy;
  const email = normalizeContactEmail(process.env.NEXT_PUBLIC_CONTACT_EMAIL);

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold">{copy.title}</h1>
      <p className="mt-4 leading-7 text-neutral-600">{copy.intro}</p>
      {email ? (
        <p className="mt-6">
          <span className="font-medium">{copy.emailLabel}: </span>
          <a className="underline focus-visible:outline-2 focus-visible:outline-offset-4" href={buildContactMailto(email)}>
            {email}
          </a>
        </p>
      ) : (
        <p className="mt-6 rounded-lg border border-neutral-300 bg-neutral-50 p-4 text-neutral-700">
          {copy.missing}
        </p>
      )}
    </main>
  );
}
```

Append this line to the `Site` section of `.env.example` without adding an address:

```dotenv
# Optional public contact address; leave empty until product/legal supplies one.
NEXT_PUBLIC_CONTACT_EMAIL=
```

- [x] **Step 8: Run focused tests and static checks**

Run: `pnpm vitest run tests/unit/seo/contact-content.test.ts tests/unit/seo/seo-url.test.ts`
Expected: PASS.

Run: `pnpm typecheck && pnpm lint && pnpm check:compliance`
Expected: PASS. No legal entity, jurisdiction, data-sharing claim, or fallback email address is introduced.

> **Execution reconciliation（2026-11-26）：** 所有内容页与 Layout 一样只保留一个 `<main>`；`Locale` 从 `@/types/api-contract` 导入；出站埋点披露明确包含已登录用户的 `userId`；邮箱为空或非法时不生成 `mailto:`，也不虚构地址。第二轮独立复审发现合法 dot-atom 本地部分中的 `?`/`#` 会被直接拼入 `mailto:` 后解析为 query/fragment；已先添加失败回归，再通过 `buildContactMailto` 编码本地部分并保留字面量 `+`，中英文服务端渲染均使用该 helper。最终联系页聚焦测试 18/18 通过，修复后独立复审无新发现。实际路由与移动端呈现已由 Task 9 Chromium 验收。

---

### Task 8: Trending closed, simple, and formal presentation

**Files:**
- Create: `src/components/public/trending.tsx`
- Modify: `src/components/public/leaderboard/bot-card.tsx`
- Modify: `src/components/public/leaderboard/board-view.tsx`
- Modify: `messages/en.json`, `messages/zh.json`
- Test: `tests/unit/seo/trending.test.ts`

**Interfaces:**
- Consumes: `LeaderboardItemDTO`, `LeaderboardResponseDTO['trendingMode']`, `Locale`, existing T-09 board data.
- Produces:
  - `trendingItemText(input: { item: LeaderboardItemDTO; mode: 'closed' | 'simple' | 'formal'; locale: Locale; simpleLabel: (count: number) => string; unavailableLabel: string }): string | null`
  - `TrendingModePanel({ mode, locale, title, description, emptyText?, submitHref?, submitLabel? })`
  - `TrendingItemMeta({ item, mode, locale })` client component

- [x] **Step 1: Write failing Trending tests**

```ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LeaderboardItemDTO } from '@/types/api-contract';
import { TrendingModePanel, trendingItemText } from '@/components/public/trending';

const item = {
  newCitations7d: 4,
  weeklyGrowthRate: 1.45,
} as LeaderboardItemDTO;

const labels = {
  simpleLabel: (count: number) => `${count} new citations`,
  unavailableLabel: 'Not available',
};

describe('Trending presentation', () => {
  it('renders no per-item metric while closed', () => {
    expect(trendingItemText({ item, mode: 'closed', locale: 'en', ...labels })).toBeNull();
  });

  it('uses new citation counts in simple mode', () => {
    expect(trendingItemText({ item, mode: 'simple', locale: 'en', ...labels })).toBe('4 new citations');
  });

  it('uses signed weekly growth in formal mode', () => {
    expect(trendingItemText({ item, mode: 'formal', locale: 'en', ...labels })).toBe('+145%');
    expect(trendingItemText({
      item: { ...item, weeklyGrowthRate: -0.2 },
      mode: 'formal',
      locale: 'en',
      ...labels,
    })).toBe('-20%');
  });

  it('does not fabricate zero for missing metrics', () => {
    expect(trendingItemText({
      item: { ...item, newCitations7d: undefined, weeklyGrowthRate: null },
      mode: 'simple',
      locale: 'en',
      ...labels,
    })).toBe('Not available');
    expect(trendingItemText({
      item: { ...item, weeklyGrowthRate: null },
      mode: 'formal',
      locale: 'zh',
      ...labels,
    })).toBe('Not available');
  });

  it('renders a closed state with an empty message and submission link', () => {
    const html = renderToStaticMarkup(createElement(TrendingModePanel, {
      mode: 'closed',
      locale: 'en',
      title: 'Trending is not open yet',
      description: 'Availability comes from the latest snapshot.',
      emptyText: 'No Trending rows are available.',
      submitHref: '/en/submit',
      submitLabel: 'Submit a Bot',
    }));
    expect(html).toContain('Trending is not open yet');
    expect(html).toContain('No Trending rows are available.');
    expect(html).toContain('href="/en/submit"');
  });
});
```

- [x] **Step 2: Run the test and verify RED**

Run: `pnpm vitest run tests/unit/seo/trending.test.ts`
Expected: FAIL because `@/components/public/trending` does not exist.

- [x] **Step 3: Implement the mode and item presentation**

```tsx
// src/components/public/trending.tsx
'use client';

import { useTranslations } from 'next-intl';
import type { LeaderboardItemDTO, Locale } from '@/types/api-contract';

export type TrendingMode = 'closed' | 'simple' | 'formal';

export function trendingItemText(input: {
  item: LeaderboardItemDTO;
  mode: TrendingMode;
  locale: Locale;
  simpleLabel: (count: number) => string;
  unavailableLabel: string;
}): string | null {
  if (input.mode === 'closed') return null;
  if (input.mode === 'simple') {
    return input.item.newCitations7d === undefined
      ? input.unavailableLabel
      : input.simpleLabel(input.item.newCitations7d);
  }
  if (input.item.weeklyGrowthRate === undefined || input.item.weeklyGrowthRate === null) {
    return input.unavailableLabel;
  }
  const formatted = new Intl.NumberFormat(input.locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(input.item.weeklyGrowthRate);
  return input.item.weeklyGrowthRate > 0 ? `+${formatted}` : formatted;
}

export function TrendingModePanel({ mode, locale, title, description, emptyText, submitHref, submitLabel }: {
  mode: TrendingMode;
  locale: Locale;
  title: string;
  description: string;
  emptyText?: string;
  submitHref?: string;
  submitLabel?: string;
}) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-5" data-trending-mode={mode}>
      <h2 className="text-xl font-semibold" lang={locale}>{title}</h2>
      <p className="mt-2 text-sm leading-6 text-neutral-600">{description}</p>
      {mode === 'closed' && emptyText ? <p className="mt-3 text-sm text-neutral-700">{emptyText}</p> : null}
      {mode === 'closed' && submitHref && submitLabel ? (
        <a className="mt-4 inline-flex font-medium underline focus-visible:outline-2 focus-visible:outline-offset-4" href={submitHref}>
          {submitLabel}
        </a>
      ) : null}
    </section>
  );
}

export function TrendingItemMeta({ item, mode, locale }: {
  item: LeaderboardItemDTO;
  mode: TrendingMode;
  locale: Locale;
}) {
  const t = useTranslations('trending');
  const text = trendingItemText({
    item,
    mode,
    locale,
    simpleLabel: (count) => t('itemNewCitations', { count }),
    unavailableLabel: t('itemUnavailable'),
  });
  if (text === null) return null;
  return <p className="mt-1 text-sm font-medium text-neutral-700">{text}</p>;
}
```

- [x] **Step 4: Add exact Trending copy**

```json
"trending": {
  "closedTitle": "Trending is not open yet",
  "closedDescription": "Formal Trending opens after 14 days when at least 10 Bots have new citations in the last 7 days. The current snapshot has not enabled a Trending board.",
  "closedEmpty": "No Trending rows are available yet. You can submit a Bot for review.",
  "simpleTitle": "New Citations This Week",
  "simpleDescription": "Simplified board: at least one new distinct citing author in the last 7 days, with no time decay.",
  "formalTitle": "Trending",
  "formalDescription": "Formal board: at least three new distinct citing authors in the last 7 days, using time decay G = 1.8.",
  "itemNewCitations": "{count} new citations",
  "itemUnavailable": "Not available",
  "submit": "Submit a Bot"
}
```

```json
"trending": {
  "closedTitle": "Trending 尚未开放",
  "closedDescription": "上线满 14 天且近 7 天有新增引用的 Bot 不少于 10 个时开放正式 Trending。当前快照尚未启用 Trending 榜单。",
  "closedEmpty": "暂时没有 Trending 数据。你可以投稿 Bot 供审核。",
  "simpleTitle": "本周新增引用",
  "simpleDescription": "简化版：近 7 天至少有一个新增去重引用作者，不做时间衰减。",
  "formalTitle": "本周飙升",
  "formalDescription": "正式版：近 7 天至少有三个新增去重引用作者，使用 G = 1.8 的时间衰减。",
  "itemNewCitations": "本周新增 {count} 条引用",
  "itemUnavailable": "暂无数据",
  "submit": "投稿 Bot"
}
```

- [x] **Step 5: Integrate with the actual T-09 board components without changing data flow**

T-09 mounts boards through `src/components/public/leaderboard/board-page.tsx`; keep its server data loading, `revalidate = 300`, filtering, pagination, red-group handling, API requests, and personal-state merging unchanged.

In `src/components/public/leaderboard/bot-card.tsx`, add this import:

```tsx
import { TrendingItemMeta, type TrendingMode } from '@/components/public/trending';
```

Extend the existing `BotCardProps` interface with `trendingMode?: TrendingMode` and add `trendingMode` to the existing `BotCard` parameter destructuring. Remove T-09's `weeklyGrowthRate` grid cell and its now-unused `percent` formatter so formal growth is rendered exactly once by the shared mode formatter. Insert this complete JSX immediately after the existing `</dl>` citation grid and before the vote/bookmark/install row:

```tsx
{boardType === 'trending' && trendingMode ? (
  <TrendingItemMeta item={item} mode={trendingMode} locale={locale} />
) : null}
```

In `src/components/public/leaderboard/board-view.tsx`, add these imports and translations:

```tsx
import { TrendingModePanel } from '@/components/public/trending';

const trendingT = useTranslations('trending');
```

Keep the existing `data`, `trendingClosed`, title, and control rendering. Replace the old closed-only `BoardNotice` with the mode panel rendered immediately after the board heading/result line:

```tsx
{board === 'trending' && data ? (
  <div className="mt-6">
    <TrendingModePanel
      mode={data.trendingMode}
      locale={locale}
      title={data.trendingMode === 'closed'
        ? trendingT('closedTitle')
        : data.trendingMode === 'simple'
          ? trendingT('simpleTitle')
          : trendingT('formalTitle')}
      description={data.trendingMode === 'closed'
        ? trendingT('closedDescription')
        : data.trendingMode === 'simple'
          ? trendingT('simpleDescription')
          : trendingT('formalDescription')}
      emptyText={data.trendingMode === 'closed' ? trendingT('closedEmpty') : undefined}
      submitHref={data.trendingMode === 'closed' ? `/${locale}/submit` : undefined}
      submitLabel={data.trendingMode === 'closed' ? trendingT('submit') : undefined}
    />
  </div>
) : null}
```

Remove only the T-09 line `{data && trendingClosed && <BoardNotice>{t('trendingClosed')}</BoardNotice>}`; retain `trendingClosed` and the `data && !trendingClosed` row guard so closed mode never renders fake rows.

Forward the snapshot mode to both ordinary and collapsed-red cards by adding this prop to each existing `<BotCard>` occurrence in `BoardView`:

```tsx
trendingMode={board === 'trending' ? data.trendingMode : undefined}
```

No frontend date, score, ordering, or mode derivation is introduced. The panel reads only `data.trendingMode`, and each item label reads only the corresponding existing DTO metric.

- [x] **Step 6: Run the Trending test and static checks**

Run: `pnpm vitest run tests/unit/seo/trending.test.ts`
Expected: PASS for closed, simple count, formal signed growth, missing metrics, and closed empty/submit state.

Run: `pnpm typecheck && pnpm lint`
Expected: PASS.

> **Execution reconciliation（2026-11-26）：** 在计划测试之外补充了 simple/formal 面板差异，以及 `BotCard` 集成回归：非 Trending 卡片不再显示周增长，simple/formal 只显示对应指标。完成证据：聚焦单元测试 20/20、TypeScript/ESLint/合规检查通过。

---

### Task 9: Chromium E2E fixtures, acceptance spec, and shared test configuration

**Files:**
- Create: `tests/e2e/t12-fixtures.ts`
- Create: `tests/e2e/t12-seo-methodology-trending.spec.ts`
- Verify: `package.json`
- Modify: `playwright.config.ts`

**Interfaces:**
- Consumes: installed `@playwright/test`, generated Prisma client, explicitly supplied local-only `DATABASE_URL`, the T-09/T-11 Playwright configuration, T-12 public routes.
- Produces:
  - `seedT12PublicFixtures(): Promise<void>`
  - `cleanupT12PublicFixtures(): Promise<void>`
  - Existing `test:e2e = playwright test`

- [x] **Step 1: Verify the test script without changing dependencies**

T-09/T-11 already owns the script. Confirm `package.json` contains exactly one `test:e2e` entry and leave it unchanged when present:

```json
"test:e2e": "playwright test",
```

Do not run `pnpm add`, edit the lockfile, or download a browser.

- [x] **Step 2: Reconcile the shared Playwright configuration for real local public routes**

T-11's mocked suite uses port 3100 and a dummy database URL, while T-12 needs server-rendered detail, sitemap, and Trending data. Preserve the T-11 port and mocked-request tests, but pass the explicitly supplied local test `DATABASE_URL` to both the test process and Playwright-managed server. Confirm these fields before writing assertions:

```ts
const requiredConfig = {
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3100',
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'pnpm dev -- --port 3100',
    url: 'http://127.0.0.1:3100/en',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      AUTH_SECRET: 'e2e-only-secret-not-a-real-credential-0000000000',
      DATABASE_URL: process.env.DATABASE_URL ?? '',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3100',
      NEXT_PUBLIC_CONTACT_EMAIL: '',
      NEXT_TELEMETRY_DISABLED: '1',
      SENTRY_DSN: '',
    },
  },
} as const;
```

Preserve the existing Desktop Chrome device options, reporter, and failure screenshots while merging these fields. The caller must explicitly supply a local BotHot test `DATABASE_URL` in the process environment; do not source or print a real `.env`. Do not add Firefox/WebKit projects, external hosts, or a public listener. The fixture below refuses non-local databases.

- [x] **Step 3: Add guarded local fixtures and cleanup**

```ts
// tests/e2e/t12-fixtures.ts
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

const slugs = ['e2e-t12-active', 'e2e-t12-archived-30', 'e2e-t12-archived-31'];
let createdRevision: { snapshotDate: Date; revision: number } | null = null;

function localDatabase(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('T-12 E2E requires an explicitly supplied local DATABASE_URL');
  const parsed = new URL(connectionString);
  const localHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (!localHost || !/^\/bothot(?:[_-][a-z0-9_-]+)?$/i.test(parsed.pathname)) {
    throw new Error('T-12 E2E fixtures only run against a local BotHot test database');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export async function seedT12PublicFixtures(): Promise<void> {
  const prisma = localDatabase();
  try {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const archived30 = new Date(today);
    archived30.setUTCDate(archived30.getUTCDate() - 30);
    const archived31 = new Date(today);
    archived31.setUTCDate(archived31.getUTCDate() - 31);
    const firstCitedAt = new Date(today);
    firstCitedAt.setUTCDate(firstCitedAt.getUTCDate() - 10);

    let revision = await prisma.snapshotRevision.findFirst({
      where: { snapshotDate: today },
      orderBy: { revision: 'desc' },
    });
    if (!revision) {
      revision = await prisma.snapshotRevision.create({
        data: { snapshotDate: today, revision: 0, triggerType: 'daily', createdAt: now },
      });
      createdRevision = { snapshotDate: today, revision: revision.revision };
    }

    for (const [index, slug] of slugs.entries()) {
      const status = index === 0 ? 'active' : 'archived';
      const archivedAt = index === 1 ? archived30 : index === 2 ? archived31 : null;
      const bot = await prisma.bot.create({
        data: {
          slug,
          name: slug === 'e2e-t12-active' ? 'E2E Active Bot' : slug,
          officialUrl: `https://x.ai/bot/${slug}`,
          canonicalKey: `x.ai/bot/${slug}`,
          summaryEn: 'Public fixture summary for SEO and social preview checks.',
          summaryZh: '用于 SEO 和社交预览检查的公开测试摘要。',
          summaryZhProofread: true,
          authorHandle: 'e2e-author',
          source: 'official_marketplace',
          status,
          archivedAt,
          firstCitedAt,
          collectedAt: now,
        },
      });
      const version = await prisma.botVersion.create({
        data: {
          botId: bot.id,
          contentHash: `e2e-${slug}`,
          fetchedAt: now,
        },
      });
      await prisma.verificationReport.create({
        data: {
          botId: bot.id,
          botVersionId: version.id,
          safetyLevel: 'yellow',
          subTags: [],
          ruleHits: [{
            rule_id: 'Y-01',
            evidence_en: 'The public page requests a send-capable connector.',
            evidence_zh: '公开页请求具有发送能力的连接器。',
          }],
          auditMode: 'manual',
          zhProofread: true,
          status: 'published',
          isCurrent: true,
          scannedAt: now,
          publishedAt: now,
        },
      });
    }

    const active = await prisma.bot.findUniqueOrThrow({ where: { slug: slugs[0] } });
    await prisma.rankingsSnapshot.createMany({
      data: [
        { boardType: 'all_time', rank: 9001, newCitations7d: 4 },
        { boardType: 'new', rank: 9001, newCitations7d: 4 },
        { boardType: 'trending_simple', rank: 1, newCitations7d: 4 },
      ].map((row) => ({
        snapshotDate: today,
        revision: revision.revision,
        categoryKey: '_all',
        botId: active.id,
        score: 0.8,
        displayScore: 100,
        safetyLevel: 'yellow',
        rankDelta7d: null,
        newCitations7d: row.newCitations7d,
        paramsVersion: 'v1',
        boardType: row.boardType,
        rank: row.rank,
      })),
    });
  } finally {
    await prisma.$disconnect();
  }
}

export async function cleanupT12PublicFixtures(): Promise<void> {
  const prisma = localDatabase();
  try {
    const bots = await prisma.bot.findMany({
      where: { slug: { in: slugs } },
      select: { id: true },
    });
    const ids = bots.map((bot) => bot.id);
    if (ids.length > 0) {
      await prisma.rankingsSnapshot.deleteMany({ where: { botId: { in: ids } } });
      await prisma.verificationReport.deleteMany({ where: { botId: { in: ids } } });
      await prisma.botVersion.deleteMany({ where: { botId: { in: ids } } });
      await prisma.bot.deleteMany({ where: { id: { in: ids } } });
    }
    if (createdRevision) {
      await prisma.snapshotRevision.deleteMany({
        where: {
          snapshotDate: createdRevision.snapshotDate,
          revision: createdRevision.revision,
        },
      });
      createdRevision = null;
    }
  } finally {
    await prisma.$disconnect();
  }
}
```

Run the seed once through the E2E `beforeAll` hook in the next step; do not run a separate database-mutating command.

- [x] **Step 4: Add the Chromium acceptance spec**

```ts
// tests/e2e/t12-seo-methodology-trending.spec.ts
import { expect, test } from '@playwright/test';
import { cleanupT12PublicFixtures, seedT12PublicFixtures } from './t12-fixtures';

test.describe.serial('T-12 SEO, methodology, legal pages, and Trending', () => {
  test.beforeAll(async () => {
    await seedT12PublicFixtures();
  });

  test.afterAll(async () => {
    await cleanupT12PublicFixtures();
  });

  test.beforeEach(async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) {
        await route.abort();
        return;
      }
      await route.continue();
    });
  });

  test('home and detail expose self canonicals and complete bilingual hreflang', async ({ page }) => {
    await page.goto('/zh/');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/zh');
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/en');
    await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/zh');
    await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/en');

    await page.goto('/en/bots/e2e-t12-active');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/en/bots/e2e-t12-active');
    await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/zh/bots/e2e-t12-active');
  });

  test('filtered and paginated boards are noindex with clean board canonicals', async ({ page }) => {
    await page.goto('/en/?q=mail&page=2');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/en');

    await page.goto('/zh/new?connectors=gmail');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/zh/new');
  });

  test('detail JSON-LD is factual and stale archived details are noindex without JSON-LD', async ({ page }) => {
    await page.goto('/en/bots/e2e-t12-active');
    const scripts = page.locator('script[type="application/ld+json"]');
    await expect(scripts).toHaveCount(1);
    const data = await scripts.evaluate((node) => JSON.parse(node.textContent ?? '[]'));
    expect(data.map((entry: { '@type': string }) => entry['@type'])).toEqual(['SoftwareApplication', 'BreadcrumbList']);
    expect(JSON.stringify(data)).not.toMatch(/AggregateRating|Review|ratingValue|reviewCount/);
    expect(data[0]).toMatchObject({
      name: 'E2E Active Bot',
      url: 'https://x.ai/bot/e2e-t12-active',
      operatingSystem: 'Web',
    });

    await page.goto('/zh/bots/e2e-t12-archived-30');
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute('content', /noindex/);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);

    await page.goto('/zh/bots/e2e-t12-archived-31');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  });

  test('sitemap and robots respect public/private and 30-day boundaries', async ({ request }) => {
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.ok()).toBeTruthy();
    const xml = await sitemap.text();
    expect(xml).toContain('http://127.0.0.1:3100/en/bots/e2e-t12-active');
    expect(xml).toContain('http://127.0.0.1:3100/zh/bots/e2e-t12-archived-30');
    expect(xml).not.toContain('e2e-t12-archived-31');
    expect(xml).not.toMatch(/[?]|\/api\/|\/admin\/|\/submit(?:\/|$)|\/appeal\/|\/me(?:\/|$)/);

    const robots = await request.get('/robots.txt');
    expect(robots.ok()).toBeTruthy();
    const text = await robots.text();
    expect(text).toContain('Allow: /');
    expect(text).toContain('Disallow: /api/');
    expect(text).toContain('Disallow: /admin/');
    expect(text).toContain('Disallow: /en/me');
    expect(text).toContain('Disallow: /zh/submit');
    expect(text).toContain('Disallow: /zh/appeal/');
    expect(text).toContain('Sitemap: http://127.0.0.1:3100/sitemap.xml');
  });

  test('default and detail OG routes return 1200x630 PNGs in both locales', async ({ request }) => {
    for (const path of [
      '/en/opengraph-image',
      '/zh/opengraph-image',
      '/en/bots/e2e-t12-active/opengraph-image',
      '/zh/bots/e2e-t12-active/opengraph-image',
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toContain('image/png');
      const bytes = await response.body();
      expect(bytes.subarray(1, 4).toString(), path).toBe('PNG');
      expect(bytes.readUInt32BE(16), path).toBe(1200);
      expect(bytes.readUInt32BE(20), path).toBe(630);
    }
  });

  test('methodology and legal pages are bilingual, linked, factual, and contact-safe', async ({ page }) => {
    await page.goto('/en/methodology');
    await expect(page.getByRole('heading', { name: 'Audit Methodology' })).toBeVisible();
    await expect(page.locator('#rules tbody tr')).toHaveCount(15);
    await expect(page.getByText('GitHub: 0.45')).toBeVisible();
    await expect(page.getByText('Phase 1 display denominator: 0.80')).toBeVisible();
    await expect(page.getByText('Payment never affects ranking or risk level.')).toBeVisible();

    for (const [path, heading] of [
      ['/zh/privacy', '隐私政策'],
      ['/zh/terms', '用户协议'],
      ['/zh/disclaimer', '独立免责声明'],
      ['/en/privacy', 'Privacy Policy'],
      ['/en/terms', 'Terms of Service'],
      ['/en/disclaimer', 'Independent Disclaimer'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `http://127.0.0.1:3100${path}`);
    }

    await page.goto('/en/contact');
    await expect(page.getByText('Contact email must be configured before publication.')).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await page.goto('/zh/contact');
    await expect(page.getByText('发布前需配置联系邮箱。')).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  });

  test('simple Trending uses snapshot counts and closed/formal policy remains unit-tested', async ({ page }) => {
    await page.goto('/en/trending');
    await expect(page.locator('[data-trending-mode="simple"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'New Citations This Week' })).toBeVisible();
    await expect(page.getByText('4 new citations')).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'http://127.0.0.1:3100/en/trending');
  });

  test('private routes stay noindex and mobile footer links retain visible focus', async ({ page }) => {
    for (const path of ['/en/me', '/zh/submit', '/zh/appeal/e2e-t12-active']) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/zh/methodology');
    const contact = page.getByRole('link', { name: '联系我们' });
    await contact.focus();
    await expect(contact).toBeFocused();
    const focusVisible = await contact.evaluate((node) => {
      const style = getComputedStyle(node);
      return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
    });
    expect(focusVisible).toBeTruthy();
    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalOverflow).toBeFalsy();
  });
});
```

The fixture intentionally creates only `trending_simple`; closed and formal rendering are exhaustively covered by the pure Vitest cases in Task 8, while Chromium verifies the real snapshot-driven simple route, mobile layout, focus, metadata, JSON-LD, sitemap/robots, legal pages, and PNG routes.

- [x] **Step 5: Run the focused E2E spec and verify GREEN**

Run: `pnpm test:e2e --project=chromium tests/e2e/t12-seo-methodology-trending.spec.ts`
Expected: PASS with all T-12 Chromium tests green, no Firefox/WebKit launch, no browser installation, and no external browser request. If the installed Chromium executable is unavailable, stop and report the blocker; do not download it.

**Execution reconciliation (2026-11-26):**
- The repository actually uses `http://127.0.0.1:3000`, not port 3100. Existing Playwright configuration, environment guards, dependency versions, and the single `test:e2e` script were retained unchanged.
- No real test `DATABASE_URL` is available. Step 3's database seed/cleanup fixture is therefore intentionally not implemented; `tests/e2e/t12-fixtures.ts` was not created. Browser acceptance reuses `blockExternalRequests`, `mockLeaderboard`, `boardDto`, and `botItem` without fabricating server-rendered database responses.
- Real Chromium evidence: 11/11 focused tests passed for bilingual canonical/hreflang, query `noindex`, robots boundaries, default OG/Twitter image URLs and real 1200×630 PNG bytes, bilingual methodology and 15-rule table, legal/contact/footer links, private-route metadata, all three Trending states, mobile focus, and horizontal overflow. The existing closed-Trending regression also passed separately.
- Server-module Vitest evidence remains responsible for database-backed valid detail SSR/JSON-LD, detail metadata/OG, sitemap slug selection and archive boundaries, and clean SSR board loading. Added actual default/detail OG route execution tests generate real PNG bytes in both locales and verify anonymous detail loading and not-found handling; sitemap tests continue to verify typed entries and public/private URL policy rather than synthetic XML.
- Chromium exposed a Next.js 16 development behavior: file-convention OG metadata ignores `metadataBase` and falls back to `localhost`. A failing metadata regression was recorded first; `publicMetadata` now emits an explicit absolute image URL, and detail metadata selects the detail image route. The focused Chromium suite is green after the fix.

---

### Task 10: Full gates, scope review, and T-12 acceptance record

**Files:**
- No code changes in this task. Review only the T-12 allowlisted files and the shared worktree diff.

**Interfaces:**
- Consumes: all completed T-12 tasks and the project-local test environment.
- Produces: recorded command results and a T-12 acceptance checklist; no commit or deployment.

- [x] **Step 1: Run focused Vitest suites**

```bash
pnpm vitest run tests/unit/seo tests/unit/public-api/sitemap.test.ts
```

Expected: PASS across URL/metadata policy, sitemap boundaries/routes, JSON-LD, OG policy, methodology rules, legal/contact helpers, and all three Trending modes.

> **Execution evidence（2026-11-26）：** 文档命令在 mailto 修复后复跑为 10 files / 69 tests，全部通过；连同 board metadata/page 回归测试的完整 T12 focused suite 为 12 files / 80 tests，全部通过。

- [x] **Step 2: Run full Vitest**

```bash
pnpm test
```

Expected: PASS with every existing and new unit/integration test green.

> **Execution evidence（2026-11-26）：** mailto 修复后的 `pnpm test:coverage` 完整执行 Vitest，89 files / 1452 tests 全部通过，0 failed。

- [x] **Step 3: Run full coverage**

```bash
pnpm test:coverage
```

Expected: PASS; lines, functions, statements, and branches each remain at least 90%, including `src/lib/public-api/sitemap.ts`.

> **Execution evidence（2026-11-26）：** 97.57% statements / 94.3% branches / 99.75% functions / 99.1% lines。

- [x] **Step 4: Run typecheck and lint**

```bash
pnpm typecheck
pnpm lint
```

Expected: PASS with strict TypeScript and Next.js/React lint rules.

> **Execution evidence（2026-11-26）：** `pnpm typecheck` 与 `pnpm lint` 均退出码 0。

- [x] **Step 5: Run the compliance gate**

```bash
pnpm check:compliance
```

Expected: PASS with `Compliance check passed: no banned guarantee wording found.` The only guarantee terms are inside approved independent-disclaimer negations.

- [x] **Step 6: Run the complete Chromium E2E suite**

```bash
pnpm test:e2e --project=chromium
```

Expected: PASS with all projects limited to Chromium, the dev server bound to `127.0.0.1`, fixtures cleaned up, and external browser traffic blocked.

> **Execution evidence（2026-11-26）：** mailto 修复后的完整重跑退出码为 0，共 148 项：120 passed、28 skipped、0 failed；其中 T12 focused spec 11/11 通过。WebServer 关闭阶段仍出现一次非致命的目标输出流提示；测试汇总与命令退出码均正常，未为此改动代码。

- [x] **Step 7: Run the production build without external uploads**

```bash
NEXT_TELEMETRY_DISABLED=1 SENTRY_AUTH_TOKEN= NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3000 NEXT_PUBLIC_CONTACT_EMAIL= pnpm build
```

Expected: PASS using the explicitly supplied project-local database environment. Sentry source-map upload stays disabled, OG generation performs no remote fetch, and static/ISR routes compile successfully. A deployed production build must repeat this gate with the real HTTPS `NEXT_PUBLIC_SITE_URL`; never place that value or any credential in this plan.

> **Execution reconciliation（2026-11-26）：** 首次隔离构建在 `/sitemap.xml` 预渲染时因无可用测试数据库而失败；已先添加请求边界回归测试，再在 sitemap 查询前调用 `connection()`，使数据库读取延迟到请求期。`getPublicSitemapSlugs` 的 `unstable_cache` 仍保留 `revalidate: 300` 与 `rankings` 标签。mailto 修复后在项目本地临时副本中再次直接调用 Next CLI，排除全部 `.env*` 并仅注入合成/本地安全环境变量；真实 `.env` 未被读取、复制或用于构建。隔离环境禁用遥测、Sentry 上传和外部 Provider 凭证；Next.js 16.4.6 构建通过，24/24 静态页面生成成功，`/sitemap.xml` 为请求期动态路由，临时目录随后清理且项目依赖保持完整。

- [x] **Step 8: Run diff and shared-worktree checks**

```bash
git diff --check
git status --short
git diff --stat
git diff --name-only
```

Expected: `git diff --check` prints no whitespace errors. Review every changed path against the File Structure table and the baseline captured before T-12. Preserve unrelated agent changes; do not reset or clean them. Confirm T-12 introduced no changes to Prisma schema, protected contracts/documents, ranking/audit/adapter logic, T-07 leaderboard/detail services, real `.env`, lockfile, dependencies, Windows settings, network settings, or external services.

> **Execution evidence（2026-11-26）：** 最终 `git diff --check` 通过，临时构建目录已清理且未出现在状态中。受保护路径检查仅输出此前 T11 已批准的 `src/types/api-contract.ts` 增量；T12 未修改该文件，也未修改 Prisma、排名/审计/适配器或 T07 榜单/详情服务。`pnpm-lock.yaml` 无变化；`package.json` 仅保留此前新增的 `test:e2e` 脚本，无依赖变更。

- [x] **Step 9: Record the T-12 acceptance matrix**

Mark each item only after its command or browser evidence is available:

| Acceptance item | Evidence |
| --- | --- |
| US-14 AC1: default/detail OG in English and Chinese, including name, rank/status, risk icon + text, summary, and citation counts | PASS: OG unit/policy tests and six real route executions generate valid 1200×630 PNGs; Chromium verifies both default locale routes and absolute OG/Twitter URLs. |
| US-14 AC2: OG and public detail reads are cached and invalidated with rankings | PASS: detail/OG data reads use `publicCacheOptions` with `revalidate: 300` and `rankings`; production build succeeds. |
| US-15 AC1: methodology, privacy, terms, disclaimer, and contact exist in both languages and are reachable from the footer | PASS: bilingual server-page tests and Chromium footer/canonical checks. |
| US-15 AC2: Cookie banner | Not implemented by explicit approved design; Phase 1 adds no advertising/analytics cookies. Product/legal review remains a release gate. |
| US-16 AC1: closed Trending explains availability and shows an empty state without invented dates | PASS: pure closed-mode tests and Chromium closed-state test. |
| US-16 AC2: simple mode shows new-citation counts; formal mode shows signed weekly growth | PASS: pure simple/formal tests and Chromium tests for both modes, including missing values. |
| US-16 AC3: mode changes follow the snapshot DTO without a frontend release | PASS: presentation consumes only `trendingMode`, `newCitations7d`, and `weeklyGrowthRate`; no frontend score/date/reorder logic. |
| SEO: self canonical, `en`/`zh-Hans`/`x-default`, filtered/private/stale `noindex` | PASS: URL/metadata/detail tests and Chromium checks for clean, filtered, paged, private, and archive boundaries. |
| JSON-LD: only `SoftwareApplication` and `BreadcrumbList`, injection-safe, no ratings/reviews | PASS: serialization/policy tests and server-rendered detail tests. |
| Sitemap/robots: bilingual public URLs, 30 UTC-day boundary, private/API exclusions, absolute sitemap URL | PASS: sitemap service/route tests; request-boundary regression; robots Chromium test; production build. Real XML with database fixtures remains uncovered because no test database was supplied. |
| Compliance/security: no guarantee wording, raw configuration, private rule implementation, official branding, or invented contact/legal claims | PASS: compliance gate and T12 scoped review; no real `.env`, credentials, lockfile, or protected T12 service changes. |
| Full quality gates | PASS: final focused T12 Vitest 80; full Vitest 1452; coverage 97.57% statements / 94.3% branches / 99.75% functions / 99.1% lines; typecheck, lint, compliance, isolated production build (24/24 static pages), and diff checks. Final full Chromium: 120 passed, 28 skipped, 0 failed; the 28 skips are existing database-backed T10 cases because no test `DATABASE_URL` was supplied. T12 Chromium: 11/11 passed. First independent review's 3 Important and 4 Minor findings are fixed; the second review's Important `mailto:` finding is fixed and its independent post-fix re-review returned no findings. The real `.env` was excluded from the final build copy and never read. |

Do not commit, push, open a pull request, or deploy. Return the command results, any blockers, and the checked acceptance matrix to the caller.
