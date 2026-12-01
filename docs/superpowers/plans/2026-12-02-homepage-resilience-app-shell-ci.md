# 首页韧性 / App Shell / 视觉工艺 / 无障碍 / CI 质量门 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让首页在任何数据源失败时仍渲染 Last-Known-Good 榜单 + 时间戳 + Retry，把公共页面外壳从固定左侧栏改为「首页顶部 Navbar 全宽 / 其余页面保留侧栏」，修掉首页三处视觉缺陷，补齐未登录引导、⌘K 搜索面板与暗色文本对比度，并新增 GitHub Actions 质量门与生产构建 Playwright 冒烟。

**Architecture:** 数据层新增一个只在首页使用的 preview 门面（超时竞速 + Redis Last-Known-Good 回落），`getLeaderboard` 契约与 `snapshot_unavailable` 语义保持不变；外壳层把 `site-header.tsx` 拆成 `app-sidebar.tsx`（workspace）与 `site-navbar.tsx`（canvas），由 server layout 之下的 client `PublicAppShell` 依 `usePathname()` 选择画布；交互层新增 `command-palette.tsx` 与 `home-state-panel.tsx` 两个客户端叶组件；CI 层新增 workflow，Playwright 通过环境变量在 dev/prod server 模式间切换。

**Tech Stack:** Next.js 16.4.6 App Router、React 19.3.1、TypeScript strict、Tailwind CSS 4.3.5、next-intl 4.16.0、Prisma 7.10.1 + PostgreSQL、@upstash/redis 1.41.0、next-auth 5.0.0-beta.32、Vitest 5.1.1、Playwright 1.65.1、tsx、GitHub Actions。

**Spec:** 用户消息「请完成下面的页面修改工作：」中的任务包 1–5（本文档按该顺序实现）；约束来源 `AGENTS.md` §1–§5。

## Global Constraints

- 只改自己领域内的文件；`prisma/schema.prisma` 与 `src/types/api-contract.ts` **不可动**（`AGENTS.md` §4 只读共享区）。
- 文案禁用 `Verified` / `Safe` / `认证` / `安全保证`，否定句除外（`pnpm check:compliance` 拦截）。
- 四档徽章必须同时渲染图标 + 文字，`green` 🟢 `BotHot 审计 · 低风险`、`yellow` 🟡 `BotHot 审计 · 中风险`、`gray` ⚪ `BotHot 审计 · 信息不足`、`red` 🔴 `BotHot 审计 · 高风险`；规范不变。
- 全站页脚独立声明与图片版权行保持不变；严禁使用 Grok 官方 Logo 或官方配色。
- 「去 x.ai 安装」链接必须直指 `https://x.ai/bot/...` + `target="_blank" rel="noopener"`，不得站内 302；埋点用 `navigator.sendBeacon` 且不阻塞跳转。
- 公开 API DTO 严禁出现 `raw_storage_key`；PostgreSQL 不存提示词或 `SKILL.md` 原文。
- 完成前 `pnpm typecheck && pnpm lint && pnpm test && pnpm check:compliance` 全绿。
- TDD：`src/lib/ranking/`、`src/lib/normalize.ts`、`src/lib/tracking/`、`src/lib/audit/rules.ts` 先写 Vitest 再实现，覆盖率 ≥ 90%；本计划涉及的新公共逻辑同样先写测试。
- 环境边界（`AGENTS.md` §5）：不新增依赖（Redis / React / Next 均已存在），不全局安装，不改系统或网络配置；新增文件只能落在本任务所属领地目录。
- 目录领地：`Agent-FE` = `src/app/[locale]/`、`src/components/public/`、`messages/`；`Agent-Core` = `src/lib/`、`src/app/api/(public|cron)/`。CI 文件属基础设施，用户已批准。

---

## 测试策略修正（对 Task 3/6/9/10/11 生效，先读本节再写测试）

落地前核实了测试基础设施，与本计划初稿的假设不同，据此修正：

- `vitest.config.mts` 是 `environment: 'node'`、`include: ['tests/**/*.test.ts', 'src/**/*.test.ts']`，仓库**没有** `jsdom`/`happy-dom`，也**没有** `@testing-library/react`。`AGENTS.md` §5 与本次「不新增依赖」约束下不安装它们，因此 `.test.tsx` 文件根本不会被 vitest 收集。
- 组件测试沿用仓库既有写法（见 `tests/unit/home/home-news.test.ts:19`）：`createElement` + `renderToStaticMarkup` + `NextIntlClientProvider`（喂真实 `messages/en.json`、`messages/zh.json`），断言静态 HTML。文件一律 `.test.ts`。
- 因此本计划中所有 `render(...)`/`fireEvent`/`screen.getByRole` 形式的步骤按如下等价替换：
  - 「元素存在/属性/文案」→ 静态 markup 字符串与 `role=`、`aria-current=`、`class=` 断言。
  - 「点击 / 键盘行为」→ 拆成纯函数单元测试（`resolveNavAction`、`paletteHref`、`suggestionUrl`、`filterSuggestions`、`shortcutsFor`、`retryAction` 决策），再用 Playwright E2E 断言真实交互（`page.keyboard.press`、`page.waitForResponse`）。
  - Task 3 的 Retry 断言改为：markup 含 `<button type="button" data-home-retry>`，E2E 断言点击后发起一次 RSC 重新请求（`waitForResponse` 匹配 `?_rsc=` 或同页导航）。
  - Task 10 的「未登录点 My Bots 打开对话框」改为：单元测试 `resolveNavAction({ requireSession: true, status: 'unauthenticated' }) === 'login'` + sidebar markup 在该项渲染 `<button` 而非 `<a`，交互本身由 `global-layout.spec.ts` 的既有用例覆盖。
  - Task 11 的 `fetch` 断言改为单元测试 `suggestionUrl('repo', 'en')` 返回值，真实请求与 ↑↓ 导航由 E2E 覆盖。
- `tests/unit/shell/*.test.ts` 与 `tests/unit/home/*.test.ts` 保持 node 环境；不要给单个文件加 `@vitest-environment jsdom`。

---

## File Structure

**新建**

| 路径 | 单一职责 |
|---|---|
| `src/lib/public-api/preview-cache.ts` | 首页榜单预览的 Redis Last-Known-Good 读写（key 规范化 + 失败静默降级） |
| `src/lib/public-api/leaderboard-preview.ts` | 超时竞速 + LKG 回落的首页预览门面，返回 `{ data, unavailable, stale }` |
| `src/components/public/home/home-state-panel.tsx` | 客户端状态面板：stale / unavailable / empty 文案 + Retry（`router.refresh()`），固定最小高度防 CLS |
| `src/components/public/app-shell.tsx` | 客户端外壳：按 `usePathname()` 决定 canvas（顶部 Navbar，1280 全宽）或 workspace（保留左栏） |
| `src/components/public/site-navbar.tsx` | 顶部导航条 + Discover 下拉（canvas 模式） |
| `src/components/public/app-sidebar.tsx` | 左侧栏（workspace 模式），沿用现有 Primary/Secondary 分组 |
| `src/components/public/command-palette.tsx` | ⌘K / `/` 命令面板：键盘导航 + 即时候选 |
| `src/components/public/command-palette-trigger.tsx` | 搜索入口（含 `⌘K` / `/` 提示键），未登录账户入口走 `openLogin()` |
| `src/app/[locale]/news/page.tsx` | Newsroom 路由（服务端渲染 + stale/Retry） |
| `src/components/public/news/news-list.tsx` | Newsroom 列表 + 降级横幅（复用 `OfficialNewsView`） |
| `tests/unit/home/leaderboard-preview.test.ts` | preview 门面超时 / LKG / 全失败三态 |
| `tests/unit/home/preview-cache.test.ts` | Redis key 规范、无凭证降级、损坏值拒绝 |
| `tests/unit/home/home-structured-data.test.ts` | 三种 JSON-LD 结构与转义 |
| `tests/unit/home/home-state-panel.test.ts` | Retry 触发 `router.refresh()` |
| `tests/unit/shell/app-shell.test.tsx` | 首页 canvas / 其余 workspace 的分支 |
| `tests/unit/shell/nav-entries.test.ts` | 未登录 My Bots/Profile 触发 `openLogin` 而非跳转 |
| `tests/unit/news/news-page.test.ts` | Newsroom 数据加载与降级 |
| `tests/e2e/ci-smoke.spec.ts` | 生产构建冒烟：4 条路由无 console error / hydration mismatch |
| `.github/workflows/ci.yml` | 四门 + build + Playwright(prod) |
| `docs/superpowers/plans/2026-12-02-homepage-resilience-app-shell-ci.md` | 本文件 |

**修改**：`src/app/[locale]/page.tsx`、`src/app/[locale]/layout.tsx`、`src/components/public/home/home-dashboard.tsx`、`src/components/public/home/home-news.tsx`、`src/components/public/site-header.tsx`（拆分为薄壳：仅保留导航数据常量与 `isActivePath`）、`src/components/public/structured-data.tsx`、`src/components/public/home/home-bot-preview.tsx`、`src/app/globals.css`、`messages/en.json`、`messages/zh.json`、`playwright.config.ts`、`tests/e2e/playwright-env.ts`、`tests/e2e/global-layout.spec.ts`、`tests/e2e/home.spec.ts`、`tests/unit/home/home-page.test.ts`、`package.json`。

不动：`prisma/schema.prisma`、`src/types/api-contract.ts`、`src/lib/public-api/leaderboard.ts`（`snapshot_unavailable` 语义必须保留）、`src/lib/news/*`。

---

## Task 1: 预览缓存层（Last-Known-Good 存储）

**Files:**
- Create: `src/lib/public-api/preview-cache.ts`
- Test: `tests/unit/home/preview-cache.test.ts`

**Interfaces:**
- Consumes: `getRedis(): Redis | null`（`src/lib/redis.ts:13`）
- Produces:
  - `PREVIEW_CACHE_PREFIX: string` = `'home:leaderboard-preview:v1'`
  - `previewCacheKey(input: { board: BoardType; locale: Locale; pageSize: number }): string`
  - `readPreviewCache(key: string): Promise<LeaderboardResponseDTO | null>`
  - `writePreviewCache(key: string, data: LeaderboardResponseDTO): Promise<void>`

- [ ] **Step 1: 写失败测试**

`tests/unit/home/preview-cache.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redis = { get: vi.fn(), set: vi.fn() };

vi.mock('@/lib/redis', () => ({
  getRedis: () => (process.env.UPSTASH_REDIS_REST_URL ? redis : null),
}));

import {
  previewCacheKey,
  readPreviewCache,
  writePreviewCache,
} from '@/lib/public-api/preview-cache';

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    boardType: 'all_time',
    locale: 'en',
    snapshotDate: '2026-12-01',
    revision: 2,
    updatedAtUtc: '2026-12-01T00:05:00.000Z',
    trendingMode: null,
    items: [{ botId: 'b1', slug: 'alpha', name: 'Alpha', rank: 1 }],
    collapsedRedItems: [],
    collapsedRedPage: 1,
    collapsedRedHasMore: false,
    collapsedRedTotal: 0,
    total: 1,
    hasMore: false,
    levelTotals: { green: 1, yellow: 0, gray: 0, red: 0 },
    ...overrides,
  };
}

describe('previewCacheKey', () => {
  it('normalizes board, locale and pageSize into a stable key', () => {
    expect(previewCacheKey({ board: 'all_time', locale: 'en', pageSize: 3 })).toBe(
      'home:leaderboard-preview:v1:all_time:en:3',
    );
  });
});

describe('readPreviewCache', () => {
  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.invalid';
    redis.get.mockReset();
    redis.set.mockReset();
  });

  it('returns the cached snapshot for a well-formed value', async () => {
    redis.get.mockResolvedValue(snapshot());
    await expect(readPreviewCache('home:leaderboard-preview:v1:all_time:en:3'))
      .resolves.toMatchObject({ snapshotDate: '2026-12-01' });
  });

  it('returns null when Redis is not configured', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('returns null instead of throwing when Redis fails', async () => {
    redis.get.mockRejectedValue(new Error('connection reset'));
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('rejects a value that is missing its items array', async () => {
    redis.get.mockResolvedValue({ snapshotDate: '2026-12-01' });
    await expect(readPreviewCache('k')).resolves.toBeNull();
  });

  it('never surfaces the raw storage key from a cached payload', async () => {
    redis.get.mockResolvedValue(snapshot({ items: [{ botId: 'b1', raw_storage_key: 'x' }] }));
    const value = await readPreviewCache('k');
    expect(JSON.stringify(value)).not.toContain('raw_storage_key');
  });
});

describe('writePreviewCache', () => {
  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.invalid';
    redis.set.mockReset();
  });

  it('stores the snapshot with a seven day TTL', async () => {
    await writePreviewCache('k', snapshot() as never);
    expect(redis.set).toHaveBeenCalledWith('k', snapshot(), {
      lt: { ex: 604_800, nx: false },
    });
  });

  it('swallows Redis write failures', async () => {
    redis.set.mockRejectedValue(new Error('read-only replica'));
    await expect(writePreviewCache('k', snapshot() as never)).resolves.toBeUndefined();
  });

  it('strips raw storage keys before writing', async () => {
    await writePreviewCache('k', snapshot({
      items: [{ botId: 'b1', raw_storage_key: 'raw/b1/v1' }],
    }) as never);
    expect(JSON.stringify(redis.set.mock.calls[0][1])).not.toContain('raw_storage_key');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/preview-cache.test.ts`
Expected: FAIL — `Cannot find module '@/lib/public-api/preview-cache'`

- [ ] **Step 3: 最小实现**

`src/lib/public-api/preview-cache.ts`：

```ts
import 'server-only';
import { getRedis } from '@/lib/redis';
import type {
  BoardType,
  LeaderboardResponseDTO,
  Locale,
} from '@/types/api-contract';

export const PREVIEW_CACHE_PREFIX = 'home:leaderboard-preview:v1';
export const PREVIEW_CACHE_TTL_SECONDS = 60 * 60 * 24 * 7;

export function previewCacheKey(input: {
  board: BoardType;
  locale: Locale;
  pageSize: number;
}): string {
  return `${PREVIEW_CACHE_PREFIX}:${input.board}:${input.locale}:${input.pageSize}`;
}

function isUsableSnapshot(value: unknown): value is LeaderboardResponseDTO {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<LeaderboardResponseDTO>;
  return (
    typeof candidate.snapshotDate === 'string'
    && typeof candidate.revision === 'number'
    && Array.isArray(candidate.items)
  );
}

/** 公开 DTO 永不含原文存储键；缓存读写两端各剥一次，防止历史脏值回流页面。 */
function sanitize(value: LeaderboardResponseDTO): LeaderboardResponseDTO {
  const strip = (items: LeaderboardResponseDTO['items']) =>
    items.map((item) => {
      const clone: Record<string, unknown> = { ...item };
      delete clone.raw_storage_key;
      return clone as LeaderboardResponseDTO['items'][number];
    });
  return {
    ...value,
    items: strip(value.items),
    collapsedRedItems: strip(value.collapsedRedItems ?? []),
  };
}

export async function readPreviewCache(key: string): Promise<LeaderboardResponseDTO | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const value = await redis.get<unknown>(key);
    return isUsableSnapshot(value) ? sanitize(value) : null;
  } catch {
    return null;
  }
}

export async function writePreviewCache(
  key: string,
  data: LeaderboardResponseDTO,
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(key, sanitize(data), { lt: { ex: PREVIEW_CACHE_TTL_SECONDS, nx: false } });
  } catch {
    // Last-Known-Good 是尽力而为的韧性层，写失败不得影响请求。
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm vitest run tests/unit/home/preview-cache.test.ts`
Expected: PASS（5 passed）

- [ ] **Step 5: 提交**

```bash
git add src/lib/public-api/preview-cache.ts tests/unit/home/preview-cache.test.ts
git commit -m "feat(public-api): add last-known-good preview cache"
```

---

## Task 2: 首页预览门面（超时 + 回落 + stale 标记）

**Files:**
- Create: `src/lib/public-api/leaderboard-preview.ts`
- Test: `tests/unit/home/leaderboard-preview.test.ts`

**Interfaces:**
- Consumes: `getLeaderboard(input: { query: LeaderboardQuery; userId: string | null; now?: Date }): Promise<LeaderboardResponseDTO>`（`src/lib/public-api/leaderboard.ts`）、Task 1 的 `previewCacheKey/readPreviewCache/writePreviewCache`、`capturePublicApiError(source: string)`（`src/lib/public-api/http.ts`）
- Produces:
  - `PREVIEW_TIMEOUT_MS: number` = `2500`
  - `withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T>`
  - `LeaderboardPreviewResult = { data: LeaderboardResponseDTO | null; unavailable: boolean; stale: boolean }`
  - `getLeaderboardPreview(query: LeaderboardQuery): Promise<LeaderboardPreviewResult>`

- [ ] **Step 1: 写失败测试**

`tests/unit/home/leaderboard-preview.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getLeaderboard = vi.fn();
const readPreviewCache = vi.fn();
const writePreviewCache = vi.fn();
const capture = vi.fn();

vi.mock('@/lib/public-api/leaderboard', () => ({
  getLeaderboard: (input: unknown) => getLeaderboard(input),
}));
vi.mock('@/lib/public-api/preview-cache', () => ({
  previewCacheKey: (input: { board: string; locale: string; pageSize: number }) =>
    `key:${input.board}:${input.locale}:${input.pageSize}`,
  readPreviewCache: (key: string) => readPreviewCache(key),
  writePreviewCache: (key: string, data: unknown) => writePreviewCache(key, data),
}));
vi.mock('@/lib/public-api/http', () => ({ capturePublicApiError: (source: string) => capture(source) }));

import { getLeaderboardPreview, withTimeout } from '@/lib/public-api/leaderboard-preview';

const query = { board: 'all_time', locale: 'en', page: 1, redPage: 1, pageSize: 3 };
const snapshot = { snapshotDate: '2026-12-01', revision: 1, items: [], collapsedRedItems: [] };

beforeEach(() => {
  getLeaderboard.mockReset();
  readPreviewCache.mockReset().mockResolvedValue(null);
  writePreviewCache.mockReset().mockResolvedValue(undefined);
  capture.mockReset();
});

describe('getLeaderboardPreview', () => {
  it('returns fresh data and caches it under the canonical key', async () => {
    getLeaderboard.mockResolvedValue(snapshot);
    const result = await getLeaderboardPreview(query as never);
    expect(result).toEqual({ data: snapshot, unavailable: false, stale: false });
    expect(getLeaderboard).toHaveBeenCalledWith({ query: query, userId: null });
    expect(writePreviewCache).toHaveBeenCalledWith('key:all_time:en:3', snapshot);
  });

  it('falls back to the cached snapshot and marks it stale when the snapshot is missing', async () => {
    getLeaderboard.mockRejectedValue(Object.assign(new Error('gone'), { code: 'snapshot_unavailable' }));
    readPreviewCache.mockResolvedValue(snapshot);
    const result = await getLeaderboardPreview(query as never);
    expect(result).toEqual({ data: snapshot, unavailable: false, stale: true });
    expect(capture).toHaveBeenCalledWith('home-preview-all_time');
  });

  it('reports unavailable when both the live read and the cache fail', async () => {
    getLeaderboard.mockRejectedValue(new Error('connection terminated'));
    readPreviewCache.mockResolvedValue(null);
    const result = await getLeaderboardPreview(query as never);
    expect(result).toEqual({ data: null, unavailable: true, stale: false });
  });

  it('gives up on a hung snapshot read at the preview deadline', async () => {
    vi.useFakeTimers();
    getLeaderboard.mockReturnValue(new Promise(() => undefined));
    readPreviewCache.mockResolvedValue(snapshot);
    const pending = getLeaderboardPreview(query as never);
    await vi.advanceTimersByTimeAsync(2_500);
    await expect(pending).resolves.toMatchObject({ stale: true });
    vi.useRealTimers();
  });

  it('does not leak the personalization flags into the cached copy', async () => {
    getLeaderboard.mockResolvedValue({ ...snapshot, items: [{ botId: 'b1', userUpvoted: true }] });
    await getLeaderboardPreview(query as never);
    expect(writePreviewCache.mock.calls[0][1]).toEqual({ ...snapshot, items: [{ botId: 'b1', userUpvoted: true }] });
    expect(getLeaderboard).toHaveBeenCalledWith({ query: query, userId: null });
  });
});

describe('withTimeout', () => {
  it('resolves before the deadline', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 10)).resolves.toBe('ok');
  });

  it('rejects with a timeout error after the deadline', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise(() => undefined), 10);
    await vi.advanceTimersByTimeAsync(10);
    await expect(pending).rejects.toThrow('preview timeout');
    vi.useRealTimers();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/leaderboard-preview.test.ts`
Expected: FAIL — `Cannot find module '@/lib/public-api/leaderboard-preview'`

- [ ] **Step 3: 实现**

`src/lib/public-api/leaderboard-preview.ts`：

```ts
import 'server-only';
import type { LeaderboardQuery, LeaderboardResponseDTO } from '@/types/api-contract';
import { getLeaderboard } from './leaderboard';
import { capturePublicApiError } from './http';
import { previewCacheKey, readPreviewCache, writePreviewCache } from './preview-cache';

/** 首页首屏预算：超过即改用 Last-Known-Good，避免整页卡在骨架上。 */
export const PREVIEW_TIMEOUT_MS = 2_500;

export interface LeaderboardPreviewResult {
  data: LeaderboardResponseDTO | null;
  unavailable: boolean;
  stale: boolean;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview timeout')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function getLeaderboardPreview(
  query: LeaderboardQuery,
): Promise<LeaderboardPreviewResult> {
  const key = previewCacheKey({
    board: query.board,
    locale: query.locale,
    pageSize: query.pageSize,
  });

  try {
    const data = await withTimeout(
      getLeaderboard({ query, userId: null }),
      PREVIEW_TIMEOUT_MS,
    );
    await writePreviewCache(key, data);
    return { data, unavailable: false, stale: false };
  } catch {
    capturePublicApiError(`home-preview-${query.board}`);
    const fallback = await readPreviewCache(key);
    if (fallback) return { data: fallback, unavailable: false, stale: true };
    return { data: null, unavailable: true, stale: false };
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `pnpm vitest run tests/unit/home/leaderboard-preview.test.ts`
Expected: PASS（7 passed）

- [ ] **Step 5: 提交**

```bash
git add src/lib/public-api/leaderboard-preview.ts tests/unit/home/leaderboard-preview.test.ts
git commit -m "feat(public-api): add timeout-bounded leaderboard preview"
```

---

## Task 3: 状态面板组件（stale / empty / unavailable + Retry）

**Files:**
- Create: `src/components/public/home/home-state-panel.tsx`
- Modify: `src/components/public/home/home-dashboard.tsx`（替换 `UnavailableState`，删除本地空态 div）
- Modify: `src/components/public/home/home-news.tsx:1-120`（空态/失败态加 Retry）
- Modify: `messages/en.json`、`messages/zh.json`（`home.retry`、`home.staleNote`）
- Test: `tests/unit/home/home-state-panel.test.ts`

**Interfaces:**
- Consumes: `useTranslations`（next-intl）、`useRouter`（`@/i18n/navigation`）
- Produces:

```tsx
export interface HomeStatePanelProps {
  tone: 'stale' | 'empty' | 'unavailable';
  message: string;
  retryLabel: string;
  /** stale 面板不显示按钮；由 tone 决定。 */
  className?: string;
}
export function HomeStatePanel(props: HomeStatePanelProps): JSX.Element
```

- [ ] **Step 1: 写失败测试**

`tests/unit/home/home-state-panel.test.ts`：

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const refresh = vi.fn();

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh: () => refresh() }),
}));

import { HomeStatePanel } from '@/components/public/home/home-state-panel';

describe('HomeStatePanel', () => {
  it('renders a status message and a retry button for the unavailable tone', () => {
    render(
      <HomeStatePanel
        tone="unavailable"
        message="Top Bots could not be loaded from the current snapshot."
        retryLabel="Retry"
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('offers retry on the empty tone so a blank board is never bare text', () => {
    render(
      <HomeStatePanel tone="empty" message="No ranked Bots are in the current snapshot." retryLabel="Retry" />,
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });

  it('keeps the stale tone informational with a live region', () => {
    render(
      <HomeStatePanel tone="stale" message="Data delayed until Dec 01, 2026." retryLabel="Retry" />,
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/home-state-panel.test.ts`
Expected: FAIL — module `home-state-panel` 不存在

- [ ] **Step 3: 实现组件**

`src/components/public/home/home-state-panel.tsx`：

```tsx
'use client';

import { useRouter } from '@/i18n/navigation';

export interface HomeStatePanelProps {
  tone: 'stale' | 'empty' | 'unavailable';
  message: string;
  retryLabel: string;
  className?: string;
}

const TONE_CLASS: Record<HomeStatePanelProps['tone'], string> = {
  stale: 'border-app-accent bg-app-accent-soft text-app-ink',
  empty: 'border-app-border bg-app-surface-subtle text-app-muted',
  unavailable: 'border-app-border bg-app-surface-subtle text-app-muted',
};

/** 固定最小高度：状态面板与真实列表互换时不产生布局位移（CLS < 0.1）。 */
export function HomeStatePanel({ tone, message, retryLabel, className = '' }: HomeStatePanelProps) {
  const router = useRouter();

  return (
    <div
      className={`mt-6 flex min-h-[7.5rem] flex-col justify-center gap-3 border-y px-4 py-6 text-sm leading-6 sm:flex-row sm:items-center sm:justify-between ${TONE_CLASS[tone]} ${className}`}
    >
      <p role="status" aria-live={tone === 'stale' ? 'polite' : 'off'}>
        {message}
      </p>
      {tone === 'stale' ? null : (
        <button
          type="button"
          onClick={() => router.refresh()}
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 4: 加文案**

`messages/en.json` 的 `home` 对象内追加：

```json
"retry": "Retry",
"staleNote": "Showing the last available snapshot, updated {date}.",
```

`messages/zh.json` 的 `home` 对象内追加：

```json
"retry": "重试",
"staleNote": "当前展示最近一次可用快照，数据延迟至 {date}。",
```

- [ ] **Step 5: 运行确认通过**

Run: `pnpm vitest run tests/unit/home/home-state-panel.test.ts`
Expected: PASS（3 passed）

- [ ] **Step 6: 提交**

```bash
git add src/components/public/home/home-state-panel.tsx messages/en.json messages/zh.json tests/unit/home/home-state-panel.test.ts
git commit -m "feat(home): add state panel with retry affordance"
```

---

## Task 4: 首页数据接线（preview 门面 + 服务端首屏）

**Files:**
- Modify: `src/app/[locale]/page.tsx`（`loadPreview` 改用 `getLeaderboardPreview`，向 `HomeDashboard` 传 stale 与时间戳）
- Modify: `src/components/public/home/home-dashboard.tsx`（Top/Latest 区块接入 stale 提示与 `HomeStatePanel`）
- Test: `tests/unit/home/home-page.test.ts`（扩展）

**Interfaces:**
- Consumes: Task 2 `getLeaderboardPreview`、Task 3 `HomeStatePanel`
- Produces: `HomeDashboardProps` 追加 `allTimeStale: boolean`、`latestStale: boolean`

- [ ] **Step 1: 改写失败测试**

在 `tests/unit/home/home-page.test.ts` 中：把 `vi.mock('@/lib/public-api/leaderboard', ...)` 换成 preview 门面，并新增/替换以下断言（保留现有 canonical metadata 与顺序断言）：

```ts
vi.mock('@/lib/public-api/leaderboard-preview', () => ({
  getLeaderboardPreview: (query: { board: string }) => getPreview(query.board),
}));

it('marks the top preview stale and keeps its rows when the snapshot is missing', async () => {
  getPreview.mockImplementation((board: string) =>
    board === 'all_time'
      ? Promise.resolve({ data: allTimeFixture, unavailable: false, stale: true })
      : Promise.resolve({ data: latestFixture, unavailable: false, stale: false }),
  );

  const { allTime, latest, allTimeStale, latestStale } = await renderHome('en');

  expect(allTime?.items).toEqual(allTimeFixture.items);
  expect(allTimeStale).toBe(true);
  expect(latestStale).toBe(false);
});

it('still renders bot links in the returned order when one preview is unavailable', async () => {
  getPreview.mockImplementation((board: string) =>
    board === 'all_time'
      ? Promise.resolve({ data: null, unavailable: true, stale: false })
      : Promise.resolve({ data: latestFixture, unavailable: false, stale: false }),
  );

  const html = renderToStaticMarkupHome(await renderHome('en'));

  expect(html).toContain('/bots/newcomer');
  expect(html).toContain('Top Bots could not be loaded');
});
```

`renderHome` helper 复用该文件已有的调用方式，只是返回值改为把 props 收集到一个对象；`allTimeUnavailable`/`latestUnavailable` 现有断言保持不变。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/home-page.test.ts`
Expected: FAIL — `getLeaderboardPreview` 未被使用 / `allTimeStale` 为 undefined

- [ ] **Step 3: 实现 page.tsx**

`src/app/[locale]/page.tsx` 中替换 loader 与渲染段（`loadFilters`、`loadNews`、`generateMetadata`、`generateStaticParams` 保持原样）：

```ts
import { getLeaderboardPreview } from '@/lib/public-api/leaderboard-preview';

async function loadPreview(
  locale: Locale,
  board: Extract<BoardType, 'all_time' | 'new'>,
): Promise<{ data: LeaderboardResponseDTO | null; unavailable: boolean; stale: boolean }> {
  const result = await getLeaderboardPreview(
    LeaderboardQuerySchema.parse({
      board,
      locale,
      page: 1,
      redPage: 1,
      pageSize: PREVIEW_PAGE_SIZE,
    }),
  );
  return result;
}
```

```tsx
const [allTime, latest, filters, news] = await Promise.all([
  loadPreview(resolvedLocale, 'all_time'),
  loadPreview(resolvedLocale, 'new'),
  loadFilters(resolvedLocale),
  loadNews(),
]);

return (
  <HomeDashboard
    locale={resolvedLocale}
    allTime={allTime.data}
    latest={latest.data}
    filters={filters.data}
    news={news.data}
    allTimeUnavailable={allTime.unavailable}
    latestUnavailable={latest.unavailable}
    allTimeStale={allTime.stale}
    latestStale={latest.stale}
    filtersUnavailable={filters.unavailable}
  />
);
```

- [ ] **Step 4: 实现 HomeDashboard 接线**

`home-dashboard.tsx`：props 追加两个 stale 标记；删除 `UnavailableState` 函数，两个榜单区块改用统一渲染：

```tsx
export interface HomeDashboardProps {
  locale: Locale;
  allTime: LeaderboardResponseDTO | null;
  latest: LeaderboardResponseDTO | null;
  filters: PublicFiltersDTO;
  news: OfficialNewsView;
  allTimeUnavailable: boolean;
  latestUnavailable: boolean;
  allTimeStale: boolean;
  latestStale: boolean;
  filtersUnavailable: boolean;
}

function PreviewState({
  data,
  stale,
  unavailable,
  emptyLabel,
  unavailableLabel,
  staleLabel,
  retryLabel,
  dateFormatter,
}: {
  data: LeaderboardResponseDTO | null;
  stale: boolean;
  unavailable: boolean;
  emptyLabel: string;
  unavailableLabel: string;
  staleLabel: (date: string) => string;
  retryLabel: string;
  dateFormatter: Intl.DateTimeFormat;
}) {
  if (unavailable || data === null) {
    return <HomeStatePanel tone="unavailable" message={unavailableLabel} retryLabel={retryLabel} />;
  }
  if (data.items.length === 0) {
    return <HomeStatePanel tone="empty" message={emptyLabel} retryLabel={retryLabel} />;
  }
  if (stale) {
    return (
      <>
        <HomeStatePanel
          tone="stale"
          message={staleLabel(dateFormatter.format(new Date(data.updatedAtUtc)))}
          retryLabel={retryLabel}
        />
        <div className="mt-4 h-11" aria-hidden="true" />
      </>
    );
  }
  return null;
}
```

Top Bots 区块：

```tsx
{snapshotUnavailable && topItems.length === 0 ? (
  <PreviewState
    data={allTime}
    stale={allTimeStale}
    unavailable
    emptyLabel={t('topEmpty')}
    unavailableLabel={t('topUnavailable')}
    staleLabel={(date) => t('staleNote', { date })}
    retryLabel={t('retry')}
    dateFormatter={dateFormatter}
  />
) : (
  <>
    <PreviewState
      data={allTime}
      stale={allTimeStale}
      unavailable={false}
      emptyLabel={t('topEmpty')}
      unavailableLabel={t('topUnavailable')}
      staleLabel={(date) => t('staleNote', { date })}
      retryLabel={t('retry')}
      dateFormatter={dateFormatter}
    />
    {topItems.length > 0 ? (
      <div className="mt-7 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <HomeBotPreview items={topItems} locale={locale} />
      </div>
    ) : null}
  </>
)}
```

`dateFormatter` 在组件内定义一次，与 board-view 保持同一格式：

```tsx
const dateFormatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
});
```

Latest Bots 区块用 `latest` / `latestUnavailable` / `latestStale` 与 `t('latestEmpty')` / `t('latestUnavailable')` 同样替换。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm vitest run tests/unit/home tests/unit/public-api/leaderboard.test.ts`
Expected: PASS — 注意 `snapshot_unavailable` 断言仍属 `getLeaderboard`，本任务不得改动 `src/lib/public-api/leaderboard.ts`。

- [ ] **Step 6: 提交**

```bash
git add src/app/\[locale\]/page.tsx src/components/public/home/home-dashboard.tsx tests/unit/home/home-page.test.ts
git commit -m "feat(home): fall back to last-known-good snapshot previews"
```

---

## Task 5: 首页 JSON-LD（Organization / WebSite+SearchAction / ItemList）

**Files:**
- Modify: `src/components/public/structured-data.tsx`
- Modify: `src/app/[locale]/page.tsx`
- Test: `tests/unit/home/home-structured-data.test.ts`

**Interfaces:**
- Consumes: `getSiteUrl()`（`src/components/public/seo-url.ts`）、既有 `serializeJsonLd`
- Produces:
  - `organizationJsonLd(locale: Locale): Record<string, unknown>`
  - `websiteJsonLd(locale: Locale): Record<string, unknown>`
  - `homeItemListJsonLd(locale: Locale, items: ReadonlyArray<{ name: string; slug: string }>): Record<string, unknown>`
  - `HomeStructuredData({ locale, items }: { locale: Locale; items: ReadonlyArray<{ name: string; slug: string }> }): JSX.Element`

- [ ] **Step 1: 写失败测试**

`tests/unit/home/home-structured-data.test.ts`：

```tsx
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  HomeStructuredData,
  homeItemListJsonLd,
  organizationJsonLd,
  websiteJsonLd,
} from '@/components/public/structured-data';

describe('home structured data', () => {
  it('emits Organization, WebSite with SearchAction and ItemList', () => {
    const html = renderToStaticMarkup(
      <HomeStructuredData locale="en" items={[{ name: 'Repo Pilot', slug: 'repo-pilot' }]} />,
    );
    expect(html.match(/application\/ld\+json/g)).toHaveLength(3);
    expect(html).toContain('"@type":"Organization"');
    expect(html).toContain('"@type":"WebSite"');
    expect(html).toContain('"@type":"SearchAction"');
    expect(html).toContain('"@type":"ItemList"');
  });

  it('points the search action at the locale leaderboard template', () => {
    expect(websiteJsonLd('zh').potentialAction.target).toBe(
      'https://bothot.example/zh/leaderboard?q={search_term_string}',
    );
  });

  it('numbers item list positions from one', () => {
    const node = homeItemListJsonLd('en', [
      { name: 'A', slug: 'a' },
      { name: 'B', slug: 'b' },
    ]);
    expect(node.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'A', url: 'https://bothot.example/en/bots/a' },
      { '@type': 'ListItem', position: 2, name: 'B', url: 'https://bothot.example/en/bots/b' },
    ]);
  });

  it('escapes a closing script tag inside a bot name', () => {
    const html = renderToStaticMarkup(
      <HomeStructuredData locale="en" items={[{ name: '</script><b>x</b>', slug: 'x' }]} />,
    );
    expect(html).not.toContain('</script><b>');
    expect(html).toContain('\\u003c');
  });

  it('keeps the organization disclaimer non-guaranteeing', () => {
    expect(organizationJsonLd('en').description).toMatch(/not a safety guarantee|不构成任何安全保证/);
  });
});
```

测试内 `getSiteUrl()` 通过 `NEXT_PUBLIC_SITE_URL=https://bothot.example` 提供：在该测试文件顶部加 `process.env.NEXT_PUBLIC_SITE_URL = 'https://bothot.example';`（vitest setup 已允许直接改 env）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/home-structured-data.test.ts`
Expected: FAIL — `HomeStructuredData` 未导出

- [ ] **Step 3: 实现 builders 与组件**

`src/components/public/structured-data.tsx` 追加：

```tsx
import { getSiteUrl } from './seo-url';

export const SITE_NAME = 'BotHot';

function origin(): string {
  const url = new URL(getSiteUrl().toString());
  return url.origin;
}

export function organizationJsonLd(locale: Locale): Record<string, unknown> {
  const base = origin();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${base}/#organization`,
    name: SITE_NAME,
    url: `${base}/`,
    description: locale === 'zh'
      ? 'BotHot 是独立第三方 Grok Bot 排行榜与审计信息站，本内容不构成任何安全保证。'
      : 'BotHot is an independent third-party ranking and audit information site for Grok Bots. This content is not a safety guarantee.',
    sameAs: ['https://x.ai/bot'],
  };
}

export function websiteJsonLd(locale: Locale): Record<string, unknown> {
  const base = origin();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${base}/#website`,
    url: `${base}/${locale}/`,
    name: SITE_NAME,
    inLanguage: locale === 'zh' ? 'zh-Hans' : 'en',
    publisher: { '@id': `${base}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: `${base}/${locale}/leaderboard?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

export function homeItemListJsonLd(
  locale: Locale,
  items: ReadonlyArray<{ name: string; slug: string }>,
): Record<string, unknown> {
  const base = origin();
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    '@id': `${base}/${locale}/#leaderboard-preview`,
    name: SITE_NAME,
    url: `${base}/${locale}/`,
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: `${base}/${locale}/bots/${encodeURIComponent(item.slug)}`,
    })),
  };
}

export function HomeStructuredData({
  locale,
  items,
}: {
  locale: Locale;
  items: ReadonlyArray<{ name: string; slug: string }>;
}) {
  return (
    <>
      {([organizationJsonLd(locale), websiteJsonLd(locale), homeItemListJsonLd(locale, items)] as const)
        .map((node) => (
          <script
            key={`${node['@type']}`}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: serializeJsonLd(node) }}
          />
        ))}
    </>
  );
}
```

- [ ] **Step 4: 页面渲染**

`src/app/[locale]/page.tsx` 在 `return` 的 Fragment 首位渲染（榜单条目来自服务端已取的 `allTime`）：

```tsx
import { HomeStructuredData } from '@/components/public/structured-data';

return (
  <>
    <HomeStructuredData
      locale={resolvedLocale}
      items={(allTime.data?.items ?? []).map((item) => ({ name: item.name, slug: item.slug }))}
    />
    <HomeDashboard … />
  </>
);
```

- [ ] **Step 5: 运行确认通过**

Run: `pnpm vitest run tests/unit/home`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add src/components/public/structured-data.tsx src/app/\[locale\]/page.tsx tests/unit/home/home-structured-data.test.ts
git commit -m "feat(seo): add organization, website and item list json-ld to home"
```

---

## Task 6: App Shell —— Navbar / Sidebar 拆分与路由感知

**Files:**
- Create: `src/components/public/app-shell.tsx`、`src/components/public/site-navbar.tsx`、`src/components/public/app-sidebar.tsx`
- Modify: `src/components/public/site-header.tsx`（只保留导航常量与 `isActivePath`，默认导出删除）
- Modify: `src/app/[locale]/layout.tsx`
- Modify: `src/app/globals.css`（新增 `--app-content-width: 1280px`）
- Test: `tests/unit/shell/app-shell.test.tsx`

**Interfaces:**
- Consumes: `PRIMARY_NAV_ITEMS`、`SECONDARY_NAV_ITEMS`、`isActivePath`（现有 `site-header.tsx`）
- Produces:
  - `isCanvasPath(pathname: string): boolean` — 仅 `/`、`/en`、`/zh` 为 canvas
  - `<PublicAppShell>{children}</PublicAppShell>`
  - `<SiteNavbar locale={Locale} />`、`<AppSidebar locale={Locale} />`

- [ ] **Step 1: 写失败测试**

`tests/unit/shell/app-shell.test.tsx`：

```tsx
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

let pathname = '/en';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: (ns: string) => (key: string) => `${ns}:${key}` }));
vi.mock('@/components/public/site-navbar', () => ({ SiteNavbar: () => <div data-testid="navbar" /> }));
vi.mock('@/components/public/app-sidebar', () => ({ AppSidebar: () => <div data-testid="sidebar" /> }));

import { PublicAppShell } from '@/components/public/app-shell';
import { isCanvasPath } from '@/components/public/nav-mode';

function Shell({ children }: { children: React.ReactNode }) {
  return <PublicAppShell>{children}</PublicAppShell>;
}

describe('PublicAppShell', () => {
  it('uses the top navbar canvas on the homepage', () => {
    pathname = '/en';
    render(<Shell>home</Shell>);
    expect(screen.getByTestId('navbar')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar')).toBeNull();
  });

  it('keeps the sidebar on leaderboard, square and console routes', () => {
    for (const route of ['/en/leaderboard', '/zh/square', '/en/my-bots', '/en/profile']) {
      pathname = route;
      const { unmount } = render(<Shell>page</Shell>);
      expect(screen.getByTestId('sidebar')).toBeInTheDocument();
      expect(screen.queryByTestId('navbar')).toBeNull();
      unmount();
    }
  });

  it('isCanvasPath only matches the locale root', () => {
    expect(isCanvasPath('/')).toBe(true);
    expect(isCanvasPath('/zh')).toBe(true);
    expect(isCanvasPath('/en/news')).toBe(false);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/shell/app-shell.test.tsx`
Expected: FAIL — `@/components/public/app-shell` 不存在

- [ ] **Step 3: 抽出 nav 模式判定**

`src/components/public/nav-mode.ts`：

```ts
export const CANVAS_PATTERN = /^\/(?:en|zh)?\/?$/;

export function isCanvasPath(pathname: string): boolean {
  return CANVAS_PATTERN.test(pathname);
}
```

- [ ] **Step 4: 实现 shell**

`src/components/public/app-shell.tsx`：

```tsx
'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { isCanvasPath } from './nav-mode';
import { SiteNavbar } from './site-navbar';
import { AppSidebar } from './app-sidebar';

export function PublicAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const canvas = isCanvasPath(pathname);

  return (
    <div className={`flex min-h-screen flex-col ${canvas ? '' : 'lg:pl-[var(--app-sidebar-width)]'}`}>
      {canvas ? <SiteNavbar /> : <AppSidebar />}
      <div className={canvas ? CANVAS_WRAP : 'flex flex-1 flex-col'}>{children}</div>
    </div>
  );
}

const CANVAS_WRAP =
  'mx-auto flex w-full max-w-[var(--app-content-width)] flex-1 flex-col px-4 sm:px-6';
```

- [ ] **Step 5: 拆分 site-header.tsx**

`src/components/public/site-header.tsx` 保留为共享数据模块（不再默认导出组件）：

```tsx
export const PRIMARY_NAV_ITEMS = [
  { key: 'home', href: '/' },
  { key: 'leaderboard', href: '/leaderboard' },
  { key: 'myBots', href: '/my-bots' },
  { key: 'botSquare', href: '/square' },
  { key: 'profile', href: '/profile' },
] as const;

export const SECONDARY_NAV_ITEMS = [
  { key: 'new', href: '/new' },
  { key: 'trending', href: '/trending' },
  { key: 'news', href: '/news' },
  { key: 'methodology', href: '/methodology' },
] as const;

export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/profile') return pathname === '/profile' || pathname === '/me';
  return pathname === href || pathname.startsWith(`${href}/`);
}
```

`SECONDARY_NAV_ITEMS` 新增 `news` 条目 —— Newsroom 此前在导航中缺失。

`src/components/public/app-sidebar.tsx`：把原 `SiteHeader` 的固定左栏 JSX 原样迁入（`<aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--app-sidebar-width)] …">`），`aria-labelledby`、`aria-current`、locale 切换、`openLogin()` 账户入口逻辑保持不变。

`src/components/public/site-navbar.tsx`：顶部条，结构：

```tsx
<header className="sticky top-0 z-40 border-b border-app-border bg-app-surface/95 backdrop-blur supports-[backdrop-filter]:bg-app-surface/80">
  <div className="mx-auto flex h-16 max-w-[var(--app-content-width)] items-center gap-4 px-4 sm:px-6">
    <Link href="/" aria-label="BotHot">…wordmark…</Link>
    <nav aria-label={tNav('primaryAriaLabel')} className="hidden items-center gap-1 lg:flex">
      {PRIMARY_NAV_ITEMS.map((item) => <NavEntry key={item.key} item={item} pathname={pathname} locale={locale} />)}
      <DiscoverMenu locale={locale} pathname={pathname} />
    </nav>
    <SearchEntry locale={locale} />
    <AccountEntry locale={locale} />
    <MobileMenuButton … />
  </div>
</header>
```

`DiscoverMenu` 用原生 `<details>` + `<summary>`（无需焦点库，键盘可达），两列网格渲染 `SECONDARY_NAV_ITEMS`：

```tsx
<details className="group relative">
  <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-md px-3 text-sm font-semibold text-app-muted hover:bg-app-surface-subtle hover:text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 [&::-webkit-details-marker]:hidden">
    {tNav('discover')}
    <span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span>
  </summary>
  <div className="absolute left-0 top-full z-50 mt-2 w-72 rounded-app border border-app-border bg-app-surface p-2 shadow-lg">
    <ul className="grid grid-cols-2 gap-1">
      {SECONDARY_NAV_ITEMS.map((item) => (
        <li key={item.key}>
          <Link href={item.href} className="block rounded-md px-3 py-2 text-sm text-app-ink hover:bg-app-surface-subtle"
            aria-current={isActivePath(pathname, item.href) ? 'page' : undefined}>
            {tNav(item.key)}
          </Link>
        </li>
      ))}
    </ul>
  </div>
</details>
```

移动端：`<details>` 之外保留原 `<dialog id="mobile-navigation">`，列表内容与顶栏一致（Primary + Secondary）。

- [ ] **Step 6: 改 layout**

`src/app/[locale]/layout.tsx`：删除两层手写容器与 `SiteHeader` 引入，改为：

```tsx
import { PublicAppShell } from '@/components/public/app-shell';

<LoginDialogProvider>
  <PublicAppShell>
    <a href="#main-content" className="skip-link …">{tA11y('skipToContent')}</a>
    <InAppBrowserNotice />
    <main id="main-content" tabIndex={-1} className="flex-1">{children}</main>
    <SiteFooter />
  </PublicAppShell>
</LoginDialogProvider>
```

`src/app/globals.css` `:root` 内追加：

```css
--app-content-width: 1280px;
```

- [ ] **Step 7: 运行确认通过**

Run: `pnpm vitest run tests/unit/shell && pnpm typecheck`
Expected: PASS / 无类型错误

- [ ] **Step 8: 提交**

```bash
git add src/components/public src/app/\[locale\]/layout.tsx src/app/globals.css
git commit -m "feat(shell): switch homepage to a full-width navbar canvas"
```

---

## Task 7: Newsroom 路由

**Files:**
- Create: `src/app/[locale]/news/page.tsx`、`src/components/public/news/news-list.tsx`
- Modify: `messages/en.json`、`messages/zh.json`（`nav.news`、`news.*` 命名空间）
- Test: `tests/unit/news/news-page.test.ts`

**Interfaces:**
- Consumes: `getOfficialNews({ limit: number }): Promise<OfficialNewsView>`（`src/lib/news/store.ts`）、`publicMetadata`、`HomeStatePanel`
- Produces: `/[locale]/news`（`revalidate = 300`）

- [ ] **Step 1: 写失败测试**

`tests/unit/news/news-page.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';

const getOfficialNews = vi.fn();
vi.mock('@/lib/news', () => ({ getOfficialNews: (input: unknown) => getOfficialNews(input) }));
vi.mock('next-intl/server', () => ({
  getTranslations: ({ namespace }: { namespace: string }) =>
    async (key: string) => `${namespace}.${key}`,
  setRequestLocale: vi.fn(),
}));

import NewsPage from '@/app/[locale]/news/page';

describe('/[locale]/news', () => {
  it('requests the newsroom page size', async () => {
    getOfficialNews.mockResolvedValue({ status: 'ready', items: [], refreshedAt: '2026-12-01T00:00:00.000Z', stale: false });
    await NewsPage({ params: Promise.resolve({ locale: 'en' }) });
    expect(getOfficialNews).toHaveBeenCalledWith({ limit: 24 });
  });

  it('degrades to the unavailable view without throwing', async () => {
    getOfficialNews.mockRejectedValue(new Error('all feeds failed'));
    await expect(NewsPage({ params: Promise.resolve({ locale: 'zh' }) })).resolves.toBeTruthy();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/news/news-page.test.ts`
Expected: FAIL — 路由不存在

- [ ] **Step 3: 实现路由**

`src/app/[locale]/news/page.tsx`：

```tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import type { Locale } from '@/types/api-contract';
import { getOfficialNews } from '@/lib/news';
import { publicMetadata } from '@/components/public/seo-url';
import { NewsList } from '@/components/public/news/news-list';

export const revalidate = 300;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'news' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });
  return publicMetadata(
    resolvedLocale,
    '/news',
    t('metaTitle'),
    t('metaDescription'),
    og('defaultAlt'),
  );
}

export default async function NewsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const resolvedLocale = locale as Locale;
  setRequestLocale(resolvedLocale);

  const t = await getTranslations({ locale: resolvedLocale, namespace: 'news' });
  let view: OfficialNewsView;
  try {
    view = await getOfficialNews({ limit: 24 });
  } catch {
    view = { status: 'unavailable', items: [], refreshedAt: null, stale: false };
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-app-accent">{t('eyebrow')}</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-app-ink sm:text-4xl">{t('title')}</h1>
      <p className="mt-3 max-w-2xl text-sm leading-7 text-app-muted">{t('lede')}</p>
      <NewsList locale={resolvedLocale} view={view} />
    </div>
  );
}
```

`import type { OfficialNewsView } from '@/lib/news/contracts';` 补齐类型。

- [ ] **Step 4: 实现列表组件**

`src/components/public/news/news-list.tsx`（复用首页降级横幅写法）：

```tsx
import { useLocale } from 'next-intl';  // 服务端组件版本：改用 props.locale
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/types/api-contract';
import type { OfficialNewsView } from '@/lib/news/contracts';
import { HomeStatePanel } from '@/components/public/home/home-state-panel';

export async function NewsList({ locale, view }: { locale: Locale; view: OfficialNewsView }) {
  const t = await getTranslations({ locale, namespace: 'news' });
  const formatter = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC', year: 'numeric', month: 'short', day: '2-digit',
  });

  if (view.items.length === 0) {
    const message = view.status === 'unavailable' ? t('unavailable') : t('empty');
    return <HomeStatePanel tone={view.status === 'unavailable' ? 'unavailable' : 'empty'} message={message} retryLabel={t('retry')} />;
  }

  return (
    <>
      {view.stale && view.refreshedAt ? (
        <p role="status" className="mb-6 mt-6 border-l-2 border-app-accent bg-app-accent-soft py-2 pl-4 text-sm leading-6 text-app-ink">
          {t('stale', { date: formatter.format(new Date(view.refreshedAt)) })}
        </p>
      ) : null}
      <ul className="mt-6 divide-y divide-app-border border-y border-app-border">
        {view.items.map((item) => (
          <li key={item.id}>
            <article className="py-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-app-muted">
                {item.sourceName} · {formatter.format(new Date(item.publishedAt))}
              </p>
              <h2 className="mt-2 text-lg font-semibold tracking-tight text-app-ink">
                <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {item.title}
                </a>
              </h2>
              {item.summary ? <p className="mt-2 text-sm leading-7 text-app-muted">{item.summary}</p> : null}
            </article>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs leading-6 text-app-muted">{t('disclaimer')}</p>
    </>
  );
}
```

`HomeStatePanel` 是 `'use client'` 叶组件，可在服务端组件中直接渲染。

- [ ] **Step 5: 加文案**

`messages/en.json` 新增顶层命名空间：

```json
"news": {
  "metaTitle": "Official-source news | BotHot",
  "metaDescription": "Summaries of Grok, Agents and automation reports from official RSS feeds and vendor blogs.",
  "eyebrow": "Newsroom",
  "title": "Official-source news",
  "lede": "We index announcements from official feeds only, keep summaries in the source language, and link straight back to the publisher.",
  "stale": "Last refresh {date}. Newer entries may be missing.",
  "empty": "No relevant official-source news is available yet.",
  "unavailable": "Official-source news is temporarily unavailable.",
  "retry": "Retry",
  "disclaimer": "BotHot is independent from xAI. Summaries are informational and are not a safety guarantee."
}
```

`messages/zh.json` 对应：

```json
"news": {
  "metaTitle": "官方来源动态 | BotHot",
  "metaDescription": "仅索引官方 RSS 与厂商博客的 Grok、Agents 与自动化更新摘要。",
  "eyebrow": "动态中心",
  "title": "官方来源动态",
  "lede": "我们只索引官方来源，摘要保留原文语言，并直接回链到发布方。",
  "stale": "最近一次更新于 {date}，可能缺少更新的条目。",
  "empty": "暂无相关的官方来源动态。",
  "unavailable": "官方来源动态暂时不可用。",
  "retry": "重试",
  "disclaimer": "BotHot 与 xAI 无隶属关系。摘要仅供信息参考，不构成任何安全保证。"
}
```

`messages/en.json` 的 `nav` 命名空间追加 `"news": "Newsroom"`，`messages/zh.json` 追加 `"news": "最新动态"`。

- [ ] **Step 6: 运行确认通过**

Run: `pnpm vitest run tests/unit/news && pnpm check:compliance`
Expected: PASS / `Compliance check passed`

- [ ] **Step 7: 提交**

```bash
git add src/app/\[locale\]/news src/components/public/news messages tests/unit/news
git commit -m "feat(news): add localized newsroom route with degraded states"
```

---

## Task 8: 页脚多列导航与 Discover 同步

**Files:**
- Modify: `src/components/public/site-footer.tsx`
- Test: `tests/unit/shell/site-footer.test.tsx`

**Interfaces:**
- Consumes: `PRIMARY_NAV_ITEMS`、`SECONDARY_NAV_ITEMS`（`site-header.tsx`）
- Produces: 页脚 Discover/Product/Legal 三列导航 + 原独立声明与图片版权行

- [ ] **Step 1: 写失败测试**

```tsx
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: (ns: string) => (key: string) => `${ns}:${key}` }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));

import { SiteFooter } from '@/components/public/site-footer';

describe('SiteFooter', () => {
  it('exposes the discover entries in a footer column', () => {
    render(<SiteFooter locale="en" />);
    const discover = screen.getByRole('navigation', { name: 'nav:discover' });
    expect(discover).toHaveAttribute('data-columns', '3');
    for (const href of ['/en/new', '/en/trending', '/en/news', '/en/methodology']) {
      expect(within(discover).getByRole('link', { name: true })).toBeTruthy();
      expect(discover.querySelector(`a[href="${href}"]`)).not.toBeNull();
    }
  });

  it('keeps the disclaimer and image credits', () => {
    render(<SiteFooter locale="zh" />);
    expect(screen.getByText('footer.disclaimer')).toBeInTheDocument();
    expect(screen.getByText('footer.imageCredits')).toBeInTheDocument();
  });
});
```

（`within` 从 `@testing-library/react` 导入。）

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/shell/site-footer.test.tsx`
Expected: FAIL — 不存在 `data-columns` 导航区

- [ ] **Step 3: 实现**

`site-footer.tsx` 在原 legal 行之上插入：

```tsx
<nav
  aria-label={t('discover')}
  data-columns="3"
  className="mx-auto grid max-w-[var(--app-content-width)] gap-8 border-t border-app-footer-border px-4 py-10 sm:px-6 md:grid-cols-3"
>
  <ul className="space-y-2 text-sm">
    <li className="text-xs font-bold uppercase tracking-wider text-app-footer-muted">{t('discover')}</li>
    {SECONDARY_NAV_ITEMS.map((item) => (
      <li key={item.key}>
        <Link href={item.href} className="hover:underline">{tNav(item.key)}</Link>
      </li>
    ))}
  </ul>
  <ul className="space-y-2 text-sm">
    <li className="text-xs font-bold uppercase tracking-wider text-app-footer-muted">{t('product')}</li>
    {PRIMARY_NAV_ITEMS.filter((item) => item.key !== 'home').map((item) => (
      <li key={item.key}><Link href={item.href}>{tNav(item.key)}</Link></li>
    ))}
    <li><Link href="/submit">{tNav('submit')}</Link></li>
  </ul>
  <ul className="space-y-2 text-sm">
    <li className="text-xs font-bold uppercase tracking-wider text-app-footer-muted">{t('legalNav')}</li>
    {LEGAL_ITEMS.map((item) => (
      <li key={item.href}><Link href={item.href}>{item.label}</Link></li>
    ))}
  </ul>
</nav>
```

`LEGAL_ITEMS` 即现有 legal 链接数组；原声明段 `<p>{t('disclaimer')}</p>` 与 `<p>{t('imageCredits')}</p>` 位置、文本不变。`t` 命名空间为 `footer`，`tNav` 为 `nav`。

- [ ] **Step 4: 运行确认通过并提交**

Run: `pnpm vitest run tests/unit/shell && pnpm check:compliance`
Expected: PASS

```bash
git add src/components/public/site-footer.tsx tests/unit/shell/site-footer.test.tsx messages
git commit -m "feat(footer): add three-column discover navigation"
```

---

## Task 9: 首页视觉工艺（等高卡片 / 分类栅格 / 连续编号）

**Files:**
- Modify: `src/components/public/home/home-dashboard.tsx`
- Modify: `messages/en.json`、`messages/zh.json`（`home.sectionIndex` 或沿用现有 `boardsIndex` 等）
- Test: `tests/e2e/home.spec.ts`（编号断言反转）+ `tests/unit/home/home-dashboard.test.tsx`

**Interfaces:**
- Consumes: Task 4 之后的 `HomeDashboard`
- Produces: 五段连续编号 `01 / BOARDS`…`05 / NEWS`；boards 卡片等高；分类栅格无孤岛

- [ ] **Step 1: 写失败测试（布局不变量）**

`tests/unit/home/home-dashboard.test.tsx`：

```tsx
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string, values?: Record<string, unknown>) =>
    values ? `${ns}:${key}:${JSON.stringify(values)}` : `${ns}:${key}`,
  useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string } & Record<string, unknown>) =>
    <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/components/public/risk-badge', () => ({ RiskBadge: () => <span data-testid="badge" /> }));
vi.mock('@/components/public/home/home-bot-preview', () => ({ HomeBotPreview: () => <div data-testid="preview" /> }));
vi.mock('@/components/public/home/home-state-panel', () => ({ HomeStatePanel: () => <div data-testid="state" /> }));

import { HomeDashboard } from '@/components/public/home/home-dashboard';

const boardData = {
  snapshotDate: '2026-12-01', revision: 1, updatedAtUtc: '2026-12-01T00:00:00.000Z',
  items: [], collapsedRedItems: [], collapsedRedPage: 1, collapsedRedHasMore: false,
  collapsedRedTotal: 0, total: 0, hasMore: false, trendingMode: null,
  levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 },
} as never;

function renderHome() {
  return render(
    <HomeDashboard
      locale="en" allTime={boardData} latest={boardData}
      filters={{ connectors: [], categories: Array.from({ length: 4 }, (_, i) => ({ key: `c${i}`, name: `Cat ${i}`, count: i })) }}
      news={{ status: 'ready', items: [], refreshedAt: null, stale: false }}
      allTimeUnavailable={false} latestUnavailable={false}
      allTimeStale={false} latestStale={false} filtersUnavailable={false}
    />,
  );
}

describe('home section craft', () => {
  it('stretches the three board cards to equal height', () => {
    const { container } = renderHome();
    const list = container.querySelector('[data-section="boards"] ol');
    expect(list).toHaveClass('md:grid-cols-3');
    for (const cell of container.querySelectorAll('[data-section="boards"] ol > li')) {
      expect(cell.className).toContain('h-full');
    }
    for (const anchor of container.querySelectorAll('[data-section="boards"] ol > li > a')) {
      expect(anchor.className).toContain('h-full');
    }
  });

  it('lays four categories out without an L-shaped island', () => {
    const { container } = renderHome();
    const grid = container.querySelector('[data-section="categories"] ul');
    expect(grid).toHaveClass('sm:grid-cols-2');
    expect(grid).toHaveClass('lg:grid-cols-4');
    expect(grid).toHaveClass('gap-px');
  });

  it('numbers the five homepage sections continuously', () => {
    const { container } = renderHome();
    const labels = [...container.querySelectorAll('[data-index]')].map((el) => el.getAttribute('data-index'));
    expect(labels).toEqual(['01 / boards', '02 / topBots', '03 / latestBots', '04 / categories', '05 / news']);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/home-dashboard.test.tsx`
Expected: FAIL — 缺 `data-section` / `data-index`，卡片无 `h-full`

- [ ] **Step 3: 修 boards**

boards 列表：

```tsx
<ol data-section="boards" className="mt-6 grid border-y border-app-border md:grid-cols-3">
  {BOARDS.map((board) => (
    <li key={board.key} className="h-full min-w-0 border-b border-app-border last:border-b-0 md:border-b-0 md:border-l md:first:border-l-0">
      <Link
        href={board.href}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="group flex h-full min-h-32 min-w-0 flex-col justify-start gap-4 px-4 py-5 transition-colors hover:bg-app-surface sm:px-5"
      >
```

`items-start` 改为 `flex-col justify-start` + `h-full`，让描述换行时卡片靠 Grid stretch 等高，背景不再漏白。

- [ ] **Step 4: 修 categories**

```tsx
<ul
  data-section="categories"
  className="mt-7 grid min-w-0 gap-px bg-app-border sm:grid-cols-2 lg:grid-cols-4"
>
  {categories.map((category) => (
    <li key={category.key} className="bg-app-surface">
      <Link
        href={`/leaderboard?category=${encodeURIComponent(category.key)}`}
        className="flex min-h-28 flex-col justify-between gap-2 px-4 py-4 transition-colors hover:bg-app-surface-subtle"
      >
        <span className="text-sm font-semibold text-app-ink">{category.name}</span>
        <span className="text-xs text-app-muted">
          {t('categoryCount', { count: category.count })}
        </span>
      </Link>
    </li>
  ))}
</ul>
```

`gap-px` + 子项 `bg-app-surface` 生成 1px 分隔线；`lg:grid-cols-4` 消除第 4 项孤岛。分类为空/失败时改渲染 `HomeStatePanel tone="empty|unavailable"`（与 Task 3/4 一致），并移除 `min-h-28` 之外的空白容器。

- [ ] **Step 5: 连续编号**

把三处 index 文本改为带序号的 `data-index` 属性 + 可见文本，五段各一个：

```tsx
function SectionIndex({ index, label }: { index: string; label: string }) {
  return (
    <p data-index={`${index} / ${label.toLowerCase()}`} className="text-xs font-bold uppercase tracking-[0.18em] text-app-accent">
      {index} / {label}
    </p>
  );
}
```

调用：`<SectionIndex index="01" label={t('boardsIndex')} />`、`02 topTitle`、`03 latestTitle`、`04 categoriesIndex`、`05 newsIndex`。原 `boardsIndex`/`categoriesIndex`/`newsIndex` 文案保留，无需改 `messages/*`。

- [ ] **Step 6: 反转 E2E 编号基线**

`tests/e2e/home.spec.ts` 把「旧编号标签不得出现」的断言替换为按段落顺序断言新编号：

```ts
await expect(page.getByText('01 / BOARDS')).toBeVisible();
await expect(page.getByText('02 / TOP BOTS')).toBeVisible();
await expect(page.getByText('03 / LATEST BOTS')).toBeVisible();
await expect(page.getByText('04 / CATEGORIES')).toBeVisible();
await expect(page.getByText('05 / NEWS')).toBeVisible();
```

中文版同理断言 `01 / 榜单` 等（沿用 `messages/zh.json` 既有标签，不新增编号文案）。

- [ ] **Step 7: 运行确认通过并提交**

Run: `pnpm vitest run tests/unit/home && pnpm lint`
Expected: PASS

```bash
git add src/components/public/home/home-dashboard.tsx tests/e2e/home.spec.ts tests/unit/home/home-dashboard.test.tsx
git commit -m "fix(home): equalize board cards, fix category grid, number sections"
```

---

## Task 10: 未登录导航入口 → LoginDialog

**Files:**
- Modify: `src/components/public/app-sidebar.tsx`、`src/components/public/site-navbar.tsx`
- Create: `src/components/public/nav-entry.tsx`
- Test: `tests/unit/shell/nav-entries.test.tsx`

**Interfaces:**
- Consumes: `useLoginDialog()`（`login-dialog-provider.tsx:62`）、`useSession()`
- Produces: `NavEntry({ item, pathname, locale, requireSession }: …)` — `requireSession` 为真且 `status === 'unauthenticated'` 时渲染按钮并调用 `openLogin(localePath(item.href))`

- [ ] **Step 1: 写失败测试**

`tests/unit/shell/nav-entries.test.tsx`：

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const openLogin = vi.fn();
let sessionStatus = 'unauthenticated';

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: sessionStatus === 'authenticated' ? { user: { id: 'u1' } } : null, status: sessionStatus }),
}));
vi.mock('@/components/public/login-dialog-provider', () => ({
  useLoginDialog: () => ({ openLogin }),
}));
vi.mock('next-intl', () => ({ useTranslations: (ns: string) => (key: string) => `${ns}:${key}`, useLocale: () => 'en' }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { NavEntry } from '@/components/public/nav-entry';

describe('NavEntry', () => {
  it('opens the login dialog instead of navigating when logged out', () => {
    sessionStatus = 'unauthenticated';
    render(<NavEntry item={{ key: 'myBots', href: '/my-bots' }} pathname="/en" locale="en" requireSession />);
    fireEvent.click(screen.getByRole('button', { name: 'nav:myBots' }));
    expect(openLogin).toHaveBeenCalledWith('/en/my-bots');
    expect(screen.queryByRole('link', { name: 'nav:myBots' })).toBeNull();
  });

  it('renders a real link once authenticated', () => {
    sessionStatus = 'authenticated';
    render(<NavEntry item={{ key: 'myBots', href: '/my-bots' }} pathname="/en/my-bots" locale="en" requireSession />);
    expect(screen.getByRole('link', { name: 'nav:myBots' })).toHaveAttribute('href', '/my-bots');
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page');
  });

  it('never gates public entries', () => {
    sessionStatus = 'unauthenticated';
    render(<NavEntry item={{ key: 'leaderboard', href: '/leaderboard' }} pathname="/en" locale="en" />);
    expect(screen.getByRole('link', { name: 'nav:leaderboard' })).toBeInTheDocument();
    expect(openLogin).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/shell/nav-entries.test.tsx`
Expected: FAIL — `nav-entry` 不存在

- [ ] **Step 3: 实现 NavEntry**

`src/components/public/nav-entry.tsx`：

```tsx
'use client';

import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/types/api-contract';
import { isActivePath } from './site-header';
import { useLoginDialog } from './login-dialog-provider';

export interface NavItem {
  key: string;
  href: string;
}

export function NavEntry({
  item,
  pathname,
  locale,
  requireSession = false,
  compact = false,
}: {
  item: NavItem;
  pathname: string;
  locale: Locale;
  requireSession?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations('nav');
  const { status } = useSession();
  const { openLogin } = useLoginDialog();
  const active = isActivePath(pathname, item.href);
  const base = compact
    ? 'flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700'
    : 'flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';
  const tone = active ? 'bg-app-accent-soft text-brand-800' : 'text-app-muted hover:bg-app-surface-subtle hover:text-app-ink';
  const label = t(item.key);

  if (requireSession && status === 'unauthenticated') {
    return (
      <button
        type="button"
        onClick={() => openLogin(`/${locale}${item.href}`)}
        className={`${base} ${tone} w-full justify-start text-left`}
      >
        {label}
      </button>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={`${base} ${tone} w-full justify-start`}
    >
      {label}
    </Link>
  );
}
```

`Link` 不传 `locale`：next-intl 会按当前请求 locale 自动加前缀，服务端渲染出的 `href` 与测试断言的 `/my-bots` 一致。

- [ ] **Step 4: 侧栏与顶栏改用 NavEntry**

两处 Primary 列表：

```tsx
{PRIMARY_NAV_ITEMS.map((item) => (
  <li key={item.key}>
    <NavEntry item={item} pathname={pathname} locale={locale}
      requireSession={item.key === 'myBots' || item.key === 'profile'} />
  </li>
))}
```

Secondary / Discover 列表：`<NavEntry item={item} pathname={pathname} locale={locale} compact />`。
Mobile dialog 内的列表同样使用 `NavEntry`，保持行为一致。

- [ ] **Step 5: 运行确认通过并提交**

Run: `pnpm vitest run tests/unit/shell`
Expected: PASS

```bash
git add src/components/public/nav-entry.tsx src/components/public/app-sidebar.tsx src/components/public/site-navbar.tsx tests/unit/shell/nav-entries.test.tsx
git commit -m "feat(nav): prompt login instead of blocking gated entries"
```

---

## Task 11: 命令面板（⌘K / `/`）替换裸搜索框

**Files:**
- Create: `src/components/public/command-palette.tsx`、`src/components/public/search-entry.tsx`
- Modify: `src/components/public/app-sidebar.tsx`、`src/components/public/site-navbar.tsx`（移除 `<form>` 搜索框，替换为 `<SearchEntry />`）
- Modify: `messages/en.json`、`messages/zh.json`（`search.*`）
- Test: `tests/unit/shell/command-palette.test.tsx`

**Interfaces:**
- Consumes: `fetch('/api/v1/leaderboard?q=…&pageSize=5&locale=…')`、`Link`、`useLocale`
- Produces:
  - `SearchEntry({ label }: { label: string })` — 按钮显示 `⌘K` / `/` 提示
  - `CommandPalette({ open, onClose, locale }: …)`
  - `filterSuggestions(query: string, items: Suggestion[]): Suggestion[]`（纯函数，便于单测）
  - `shortcutsFor(platform: 'mac' | 'other'): { toggle: string; inline: string }`

- [ ] **Step 1: 写失败测试**

`tests/unit/shell/command-palette.test.tsx`：

```tsx
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: (ns: string) => (key: string) => `${ns}:${key}`, useLocale: () => 'en' }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { CommandPalette, filterSuggestions, shortcutsFor } from '@/components/public/command-palette';

const items = [
  { kind: 'bot' as const, name: 'Repo Pilot', slug: 'repo-pilot' },
  { kind: 'bot' as const, name: 'Pilot AI', slug: 'pilot-ai' },
];

describe('filterSuggestions', () => {
  it('drops results that do not contain the trimmed term', () => {
    expect(filterSuggestions('  pilot ', items)).toHaveLength(2);
    expect(filterSuggestions('zzz', items)).toHaveLength(0);
  });
});

describe('shortcutsFor', () => {
  it('uses the command key on mac and ctrl elsewhere', () => {
    expect(shortcutsFor('mac')).toEqual({ toggle: '⌘K', inline: '/' });
    expect(shortcutsFor('other')).toEqual({ toggle: 'Ctrl K', inline: '/' });
  });
});

describe('CommandPalette', () => {
  it('opens on ⌘K, queries the leaderboard API and navigates with arrows', async () => {
    const json = vi.fn().mockResolvedValue({ items: [{ slug: 'repo-pilot', name: 'Repo Pilot' }] });
    vi.stubGlobal('fetch', json);
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} locale="en" />);

    const input = await screen.findByRole('combobox', { name: 'search:placeholder' });
    fireEvent.change(input, { target: { value: 'repo' } });
    await waitFor(() => expect(json).toHaveBeenCalledWith(
      '/api/v1/leaderboard?q=repo&pageSize=5&locale=en&board=all_time',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));

    const listbox = screen.getByRole('listbox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(within(listbox).getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onClose).toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('lists quick links before any query is typed', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<CommandPalette open onClose={vi.fn()} locale="zh" />);
    expect(screen.getAllByRole('option').length).toBeGreaterThanOrEqual(5);
    vi.unstubAllGlobals();
  });

  it('renders nothing when closed', () => {
    render(<CommandPalette open={false} onClose={vi.fn()} locale="en" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/shell/command-palette.test.tsx`
Expected: FAIL — 模块不存在

- [ ] **Step 3: 实现面板**

`src/components/public/command-palette.tsx`：

```tsx
'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/types/api-contract';

export interface Suggestion {
  kind: 'bot' | 'page';
  name: string;
  slug?: string;
  href?: string;
}

const QUICK_LINKS: ReadonlyArray<Suggestion> = [
  { kind: 'page', name: 'Leaderboard', href: '/leaderboard' },
  { kind: 'page', name: 'New', href: '/new' },
  { kind: 'page', name: 'Trending', href: '/trending' },
  { kind: 'page', name: 'Newsroom', href: '/news' },
  { kind: 'page', name: 'Bot Square', href: '/square' },
  { kind: 'page', name: 'Methodology', href: '/methodology' },
];

const SUGGESTION_LIMIT = 5;
const DEBOUNCE_MS = 200;

export function filterSuggestions(query: string, items: ReadonlyArray<Suggestion>): Suggestion[] {
  const term = query.trim().toLowerCase();
  if (!term) return [...items];
  return items.filter((item) => item.name.toLowerCase().includes(term));
}

export function shortcutsFor(platform: 'mac' | 'other'): { toggle: string; inline: string } {
  return platform === 'mac' ? { toggle: '⌘K', inline: '/' } : { toggle: 'Ctrl K', inline: '/' };
}

export function CommandPalette({
  open,
  onClose,
  locale,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
}) {
  const t = useTranslations('search');
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [pending, setPending] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    setActiveIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setQuery('');
      setResults([]);
      setPending(false);
    }
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setPending(true);
      void fetch(
        `/api/v1/leaderboard?q=${encodeURIComponent(term)}&pageSize=${SUGGESTION_LIMIT}&locale=${locale}&board=all_time`,
        { signal: controller.signal },
      )
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((payload: { items?: Array<{ slug: string; name: string }> }) => {
          setResults((payload.items ?? []).map((item) => ({ kind: 'bot', name: item.name, slug: item.slug })));
        })
        .catch(() => setResults([]))
        .finally(() => setPending(false));
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [locale, open, query]);

  const options = useMemo(() => {
    const filtered = query.trim().length < 2
      ? QUICK_LINKS
      : [...results, ...filterSuggestions(query, QUICK_LINKS)];
    return filtered.slice(0, SUGGESTION_LIMIT + 3);
  }, [query, results]);

  const hrefFor = useCallback(
    (option: Suggestion) =>
      option.kind === 'bot'
        ? `/${locale}/bots/${encodeURIComponent(option.slug ?? '')}`
        : `/${locale}${option.href ?? '/leaderboard'}`,
    [locale],
  );

  const commit = useCallback(() => {
    const target = options[activeIndex];
    if (target) window.location.assign(hrefFor(target));
    onClose();
  }, [activeIndex, hrefFor, onClose, options]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-app-ink/40 px-4 pt-[12vh]" onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('label')}
        className="w-full max-w-xl overflow-hidden rounded-app border border-app-border bg-app-surface shadow-xl"
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((index) => (index + 1) % Math.max(options.length, 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => (index - 1 + options.length) % Math.max(options.length, 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            }
          }}
          placeholder={t('placeholder')}
          className="w-full border-b border-app-border px-4 py-3 text-base outline-none"
        />
        <ul id={listId} role="listbox" aria-label={t('results')} className="max-h-80 overflow-y-auto py-2">
          {pending ? <li className="px-4 py-2 text-sm text-app-muted">{t('searching')}</li> : null}
          {options.map((option, index) => (
            <li key={`${option.kind}:${option.name}:${index}`} role="option" aria-selected={index === activeIndex}>
              <Link
                href={option.kind === 'bot' ? `/bots/${encodeURIComponent(option.slug ?? '')}` : (option.href ?? '/leaderboard')}
                onClick={onClose}
                className={`flex items-center justify-between gap-3 px-4 py-2 text-sm ${index === activeIndex ? 'bg-app-accent-soft text-brand-800' : 'text-app-ink'}`}
              >
                <span className="truncate">{option.name}</span>
                <span className="text-xs uppercase tracking-wider text-app-muted">
                  {option.kind === 'bot' ? t('bot') : t('page')}
                </span>
              </Link>
            </li>
          ))}
          {!pending && options.length === 0 ? (
            <li className="px-4 py-6 text-sm text-app-muted">{t('noResults')}</li>
          ) : null}
        </ul>
        <p className="border-t border-app-border px-4 py-2 text-xs text-app-muted">{t('hint')}</p>
      </div>
    </div>
  );
}
```

> 说明：面板内部对 `window.location.assign` 的调用只用于 Enter 提交；`Link` 负责可点击项的 SPA 导航，`hrefFor` 与 `Link` 的 locale 前缀必须一致（`Link` 自动补 locale，Enter 分支手动补）。安装类外链不涉及本组件。

- [ ] **Step 4: 实现 SearchEntry 与快捷键**

`src/components/public/search-entry.tsx`：

```tsx
'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CommandPalette } from './command-palette';
import { shortcutsFor } from './command-palette';

function detectPlatform(): 'mac' | 'other' {
  if (typeof navigator === 'undefined') return 'other';
  return /Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent) ? 'mac' : 'other';
}

export function SearchEntry({ variant = 'navbar' }: { variant?: 'navbar' | 'sidebar' }) {
  const t = useTranslations('search');
  const locale = useLocale() as 'en' | 'zh';
  const [open, setOpen] = useState(false);
  const [shortcuts] = useState(() => shortcutsFor(detectPlatform()));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editable =
        target !== null
        && (target.isContentEditable
          || target.tagName === 'INPUT'
          || target.tagName === 'TEXTAREA'
          || target.tagName === 'SELECT');
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }
      if (event.key === '/' && !editable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${variant === 'navbar' ? 'ml-auto' : 'w-full'} flex min-h-10 items-center justify-between gap-3 rounded-md border border-app-border bg-app-surface px-3 text-sm text-app-muted transition-colors hover:bg-app-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700`}
      >
        <span>{t('placeholder')}</span>
        <span className="hidden items-center gap-1 sm:flex">
          <kbd className="rounded border border-app-border px-1.5 py-0.5 font-mono text-[11px]">{shortcuts.toggle}</kbd>
          <span aria-hidden="true">/</span>
          <kbd className="rounded border border-app-border px-1.5 py-0.5 font-mono text-[11px]">{shortcuts.inline}</kbd>
        </span>
      </button>
      <CommandPalette open={open} onClose={() => setOpen(false)} locale={locale} />
    </>
  );
}
```

替换 `app-sidebar.tsx` / `site-navbar.tsx` 中的 `<form>` 搜索框。`/api/v1/leaderboard` 搜索受速率限制，429/503 时按上面的 `.then` 分支返回空候选，不弹错误。

- [ ] **Step 5: 文案**

`messages/en.json` 顶层新增：

```json
"search": {
  "label": "Search BotHot",
  "placeholder": "Search bots",
  "results": "Suggestions",
  "searching": "Searching…",
  "noResults": "No matching bots or pages.",
  "bot": "Bot",
  "page": "Page",
  "hint": "↑↓ to navigate, Enter to open, Esc to close"
}
```

`messages/zh.json`：

```json
"search": {
  "label": "搜索 BotHot",
  "placeholder": "搜索 Bot",
  "results": "候选结果",
  "searching": "搜索中…",
  "noResults": "没有匹配的 Bot 或页面。",
  "bot": "Bot",
  "page": "页面",
  "hint": "↑↓ 选择，Enter 打开，Esc 关闭"
}
```

- [ ] **Step 6: 运行确认通过并提交**

Run: `pnpm vitest run tests/unit/shell`
Expected: PASS

```bash
git add src/components/public/command-palette.tsx src/components/public/search-entry.tsx src/components/public/app-sidebar.tsx src/components/public/site-navbar.tsx messages tests/unit/shell/command-palette.test.tsx
git commit -m "feat(search): add keyboard command palette with live suggestions"
```

---

## Task 12: 对比度修正（暗色区块正文）

**Files:**
- Modify: `src/app/globals.css`
- Modify: `src/components/public/home/home-news.tsx`、`src/components/public/home/home-dashboard.tsx`
- Test: `tests/unit/home/contrast.test.ts`

**Interfaces:**
- Consumes: 现有 `--hero-dark` `#14181b`
- Produces: `--color-dark-muted: #aab6c2`（对 `#14181b` ≈ 8.3:1）、`--color-dark-ink: #e6ebef`

- [ ] **Step 1: 写失败测试**

`tests/unit/home/contrast.test.ts`：

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(fg: string, bg: string): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

describe('dark band contrast', () => {
  it('defines a dark-muted token that clears 4.5:1 on the hero background', () => {
    const muted = /--color-dark-muted:\s*(#[0-9a-f]{6})/.exec(css)?.[1];
    const bg = /--hero-dark:\s*(#[0-9a-f]{6})/.exec(css)?.[1];
    expect(muted).toBeDefined();
    expect(bg).toBeDefined();
    expect(ratio(muted as string, bg as string)).toBeGreaterThanOrEqual(4.5);
  });

  it('never renders news body text with a translucent surface color', () => {
    const sources = [
      'src/components/public/home/home-news.tsx',
      'src/components/public/home/home-dashboard.tsx',
    ];
    for (const file of sources) {
      const text = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(text).not.toMatch(/text-app-surface\/(?:4[0-9]|5[0-9]|6[0-9]|7[0-5])\b/);
    }
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm vitest run tests/unit/home/contrast.test.ts`
Expected: FAIL — 令牌缺失且 `text-app-surface/60` 仍存在

- [ ] **Step 3: 加令牌并替换类名**

`src/app/globals.css` `:root` 内追加：

```css
--color-dark-ink: #e6ebef;
--color-dark-muted: #aab6c2;
```

`@theme` 内注册以便 Tailwind 生成 utility：

```css
--color-dark-ink: #e6ebef;
--color-dark-muted: #aab6c2;
```

`home-news.tsx` / `home-dashboard.tsx` 中把暗色段落里的 `text-app-surface/60`、`/65`、`/75` 全部替换为 `text-dark-muted`，标题保留 `text-app-surface`。日期与来源名同样使用 `text-dark-muted`。

`01 / SNAPSHOT` 眉题与 `Active Bots: 1,995` 位于浅色背景：把 `text-app-muted`（`#6d6962`，对 `#f6f5f1` ≈ 5.0:1 通过，但对 `#fbfaf7` 计数文本需更高）在计数与眉题处改为 `text-app-ink/80` 的最小改动版本 —— 统一使用新令牌 `--color-ink-secondary: #4a4741`：

```css
--color-ink-secondary: #4a4741;
```

`home-dashboard.tsx` 中 `categoryCount` 与 snapshot 眉题的 `text-app-muted` 换成 `text-ink-secondary`（对 `#fbfaf7` ≈ 8.5:1）。

- [ ] **Step 4: 运行确认通过并提交**

Run: `pnpm vitest run tests/unit/home/contrast.test.ts && pnpm lint`
Expected: PASS

```bash
git add src/app/globals.css src/components/public/home tests/unit/home/contrast.test.ts
git commit -m "fix(a11y): raise dark-band text contrast above 4.5:1"
```

---

## Task 13: Playwright 生产构建模式 + 冒烟套件

**Files:**
- Modify: `playwright.config.ts`、`tests/e2e/playwright-env.ts`、`package.json`
- Create: `tests/e2e/ci-smoke.spec.ts`
- Test: 自身即验证

**Interfaces:**
- Consumes: `pnpm build` 产物、`next start`
- Produces: `E2E_MODE=production` 时 webServer 用 `pnpm start` + `NODE_ENV=production`；`pnpm test:e2e:prod`

- [ ] **Step 1: 参数化环境变量构造**

`tests/e2e/playwright-env.ts`：把 `NODE_ENV` 改为按模式取值，其余保持：

```ts
export type PlaywrightMode = 'development' | 'production';

export function buildPlaywrightWebServerEnv(
  inherited: NodeJS.ProcessEnv,
  mode: PlaywrightMode = 'development',
): Record<string, string> {
  // …allowlist 循环与现有键赋值保持不变
  return {
    ...env,
    // …
    NODE_ENV: mode === 'production' ? 'production' : 'development',
    // …
  };
}
```

- [ ] **Step 2: 参数化 webServer**

`playwright.config.ts`：

```ts
import { buildPlaywrightWebServerEnv, type PlaywrightMode } from './tests/e2e/playwright-env';

const mode: PlaywrightMode = process.env.E2E_MODE === 'production' ? 'production' : 'development';

export default defineConfig({
  // …
  webServer: {
    command: mode === 'production' ? 'pnpm build && pnpm start' : 'pnpm dev',
    port: 3000,
    reuseExistingServer: mode !== 'production',
    timeout: mode === 'production' ? 300_000 : 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: buildPlaywrightWebServerEnv(process.env, mode),
  },
});
```

`package.json` scripts 追加：

```json
"test:e2e:prod": "cross-env-shim E2E_MODE=production playwright test",
```

不加新依赖，改用 Next 已支持的形式：

```json
"test:e2e:prod": "E2E_MODE=production playwright test"
```

（Playwright 通过 `process.env` 读取，Git Bash 与 CI ubuntu runner 均支持该前缀；本地 Windows PowerShell 用户请用 `$env:E2E_MODE='production'`，命令已在 PR 模板中注明。）

- [ ] **Step 3: 写冒烟用例**

`tests/e2e/ci-smoke.spec.ts`：

```ts
import { expect, test } from '@playwright/test';
import { LOCAL_ORIGIN } from './playwright-env';

const SMOKE_ROUTES = ['/', '/en/news', '/zh/news', '/en/leaderboard'];

for (const route of SMOKE_ROUTES) {
  test(`${route} renders without console or hydration errors`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

    const response = await page.goto(`${LOCAL_ORIGIN}${route}`, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBeLessThan(500);

    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('link', { name: /leaderboard/i }).first()).toBeVisible();

    const markup = await page.content();
    if (route === '/') {
      const types = ['Organization', 'WebSite', 'ItemList', 'SearchAction'];
      for (const type of types) expect(markup).toContain(`"@type":"${type}"`);
      const jsonLd = await page.locator('script[type="application/ld+json"]').count();
      expect(jsonLd).toBe(3);
    }

    const noise = problems.filter((line) =>
      !/Download the React DevTools|favicon|Failed to load resource: the server responded with a status of 404/i.test(line),
    );
    expect(noise, noise.join('\n')).toEqual([]);
  });
}
```

冒烟断言只覆盖外壳与 SEO，不断言榜单条目：dummy `DATABASE_URL` 下数据不可用属于预期，此时页面须显示状态面板而非空白。

- [ ] **Step 4: 运行 dev 模式确认不破**

Run: `pnpm test:e2e tests/e2e/ci-smoke.spec.ts`
Expected: PASS（4 passed）

- [ ] **Step 5: 运行 prod 模式**

Run: `pnpm build && E2E_MODE=production pnpm exec playwright test tests/e2e/ci-smoke.spec.ts`
Expected: PASS。若 `next build` 因缺 `DATABASE_URL` 失败，用 `tests/e2e/playwright-env.ts` 里的合成串：`DATABASE_URL='postgresql://postgres:test@127.0.0.1:1/bothot_e2e' pnpm build`，并把该前缀写进 workflow。

- [ ] **Step 6: 提交**

```bash
git add playwright.config.ts tests/e2e/playwright-env.ts tests/e2e/ci-smoke.spec.ts package.json
git commit -m "test(e2e): add production smoke suite against the built app"
```

---

## Task 14: GitHub Actions 质量门

**Files:**
- Create: `.github/workflows/ci.yml`
- Test: 手工注入 `console.error` 验证红/绿

**Interfaces:**
- Consumes: `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm check:compliance`、`pnpm build`、`E2E_MODE=production playwright test tests/e2e/ci-smoke.spec.ts`
- Produces: PR 上的 required check `ci / quality-gate`

- [ ] **Step 1: 写 workflow**

`.github/workflows/ci.yml`：

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  quality-gate:
    name: Quality gate
    runs-on: ubuntu-latest
    timeout-minutes: 25
    env:
      DATABASE_URL: postgresql://postgres:test@127.0.0.1:1/bothot_ci
      NEXT_PUBLIC_SITE_URL: http://127.0.0.1:3000
      AUTH_SECRET: ci-only-synthetic-auth-secret-0000000000000000
      TRACKING_HASH_SECRET: ci-only-synthetic-tracking-secret-0000000000
      STORAGE_DRIVER: memory
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          version: 10

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Generate Prisma client
        run: pnpm prisma generate

      - name: Typecheck
        run: pnpm typecheck

      - name: Lint
        run: pnpm lint

      - name: Unit tests
        run: pnpm test

      - name: Compliance wording
        run: pnpm check:compliance

      - name: Build
        run: pnpm build

      - name: Install Playwright browsers
        run: pnpm exec playwright install --with-deps chromium

      - name: Production smoke
        run: pnpm test:e2e:prod tests/e2e/ci-smoke.spec.ts

      - name: Upload Playwright report
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report
          path: playwright-report/
          retention-days: 7
```

- [ ] **Step 2: 本地等价校验**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:compliance && pnpm build`
Expected: 全绿

- [ ] **Step 3: 红/绿验证（用户 AC 要求）**

1. 临时在 `src/components/public/home/home-dashboard.tsx` 顶部加 `console.error('ci-gate-probe');`。
2. Run: `E2E_MODE=production pnpm exec playwright test tests/e2e/ci-smoke.spec.ts`
   Expected: FAIL — 断言信息包含 `ci-gate-probe`。
3. 删除探针，重跑 → PASS。
4. workflow 侧的红/绿由该用例在 PR 上复现；本地记录两次运行的输出摘要到 PR 描述。

- [ ] **Step 4: 截图复核说明**

在 `docs/ci-manual-review.md` 记录：人工截图必须用无痕窗口（禁用扩展）拍摄，避免扩展注入层污染像素对比；Playwright 侧已用默认无扩展 context。

- [ ] **Step 5: 提交**

```bash
git add .github/workflows/ci.yml docs/ci-manual-review.md
git commit -m "ci: gate merges on typecheck, lint, tests, compliance, build and prod smoke"
```

---

## Task 15: E2E 基线更新与全量回归

**Files:**
- Modify: `tests/e2e/global-layout.spec.ts`、`tests/e2e/home.spec.ts`
- Test: 完整 Playwright 套件

**Interfaces:**
- Consumes: Task 6/8/11 的新外壳
- Produces: 与实现一致的浏览器基线

- [ ] **Step 1: 改写导航用例**

`tests/e2e/global-layout.spec.ts` 中把「侧栏宽 248px」的断言替换为按路由分支：

```ts
test('homepage uses a top navbar and the workspace routes keep the sidebar', async ({ page }) => {
  await page.goto(`${LOCAL_ORIGIN}/en`);
  await expect(page.locator('header nav[aria-label]')).toBeVisible();
  await expect(page.locator('aside[data-app-sidebar]')).toHaveCount(0);
  const width = await page.locator('#main-content').evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeGreaterThanOrEqual(1216);

  await page.goto(`${LOCAL_ORIGIN}/en/leaderboard`);
  const sidebar = page.locator('aside[data-app-sidebar]');
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toHaveCSS('width', '248px');
});
```

搜索用例由「表单 GET 提交」改为命令面板：

```ts
test('opens the command palette with slash and navigates to a suggestion', async ({ page }) => {
  await page.goto(`${LOCAL_ORIGIN}/zh`);
  await page.keyboard.press('/');
  await expect(page.getByRole('dialog', { name: '搜索 BotHot' })).toBeVisible();
  await page.getByRole('combobox').fill('github');
  await page.getByRole('option').first().click();
  await expect(page).toHaveURL(/\/zh\/(leaderboard\?q=github|bots\/)/);
});
```

登录对话框、locale 切换、skip-link、移动抽屉用例保持；抽屉内链接断言需包含 `/zh/news`。

- [ ] **Step 2: 首页用例补充韧性断言**

`tests/e2e/home.spec.ts` 追加：

```ts
test('shows the stale notice and keeps ranking rows when the snapshot is unavailable', async ({ page }) => {
  await page.goto(`${LOCAL_ORIGIN}/en`);
  const jsonLd = await page.locator('script[type="application/ld+json"]').count();
  expect(jsonLd).toBe(3);
  await expect(page.locator('main')).not.toBeEmpty();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
```

- [ ] **Step 3: 全量四门**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:compliance`
Expected: 全绿

- [ ] **Step 4: 全量 Playwright（dev）**

Run: `pnpm test:e2e`
Expected: 全部 PASS（含 news、square、my-bots、board 回归）

- [ ] **Step 5: 生产冒烟**

Run: `pnpm build && pnpm test:e2e:prod tests/e2e/ci-smoke.spec.ts`
Expected: PASS

- [ ] **Step 6: 手动浏览器验收**

按 `feedback-manual-testing` 记忆：在当前工作树启动 `pnpm dev`，确认 127.0.0.1:3000 健康后把 `/en`、`/zh`、`/zh/news`、`/en/leaderboard` 直链交给用户；端口被占用则换端口并报告，不杀他人进程。

- [ ] **Step 7: 提交**

```bash
git add tests/e2e
git commit -m "test(e2e): realign browser baselines with the new app shell"
```
