# T-05 Ranking Engine Implementation Plan｜排序引擎实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现可复现的 Phase 1 排名算法、每日快照、日内 revision 重算和每日 Cron，并满足 US-16、US-22 与 D11–D14、D25–D27、D43。

**Architecture:** 纯函数评分核心不依赖 Prisma 或 Next.js；快照服务把数据库事务限制在仓储边界；Cron 只负责鉴权、调用服务和脱敏告警。算法结果通过现有 `rankings_snapshot` 与 `snapshot_revisions` 表成为后续 API/前端的稳定契约。

**Tech Stack:** TypeScript strict、Prisma 7.10.1、PostgreSQL、Next.js 16.4.6 Route Handler、Zod 4.6.7、Vitest 5.1.1、Sentry 11.17.0。

**Spec:** `docs/superpowers/specs/2026-11-24-t-05-ranking-engine-design.md`

## Global Constraints

- 只修改 `src/lib/ranking/**`、`src/app/api/cron/daily-snapshot/**`、`tests/unit/ranking/**`、`tests/integration/cron-daily-snapshot.test.ts` 和 `vitest.config.mts`。
- 不修改 `prisma/schema.prisma`、`src/types/api-contract.ts`、`AGENTS.md`、`STATE_MACHINES.md`、`ARCHITECTURE.md`。
- 不迁移数据库、不创建 `vercel.json`、不新增后台路由、不调用外部 provider。
- 不读取真实 `.env`、PAT、OAuth secret、session token；测试只使用虚构值。
- 不安装全局软件、不启动服务、不修改 Windows/网络配置、不提交/推送/部署。
- 每个生产函数先写失败测试并观察正确失败，再写最小实现。
- Phase 1 权重：GitHub `0.45`、X `0.35`；博客/Reddit 不计分。
- 安全系数：green/yellow `1.0`、gray `0.8`；red 保留行但 `rank = null`。
- 展示分：`min(100, round(100 * score / displayDenominator))`。
- 每日 `revision = 0` 幂等；日内新 revision 为当日最大值 + 1。
- 日内重算不查询 `citation_signals`，不切换到最新参数版本。

---

## File Structure

| 文件 | 职责 |
| --- | --- |
| `src/lib/ranking/types.ts` | 纯类型契约与参数/输入/输出结构 |
| `src/lib/ranking/time.ts` | UTC 日期、窗口和衰减计算 |
| `src/lib/ranking/params.ts` | 参数校验与按生效时间加载 |
| `src/lib/ranking/score.ts` | 作者去重、P95、ColdStart、新榜、Trending、排序、名次差 |
| `src/lib/ranking/cache.ts` | 统一 `rankings` 标签与提交后重验证 |
| `src/lib/ranking/snapshot.ts` | 每日快照和日内重算的 Prisma 事务编排 |
| `src/lib/ranking/index.ts` | 对外服务接口 |
| `src/app/api/cron/daily-snapshot/route.ts` | Bearer 鉴权、调用快照服务、脱敏响应/Sentry |
| `tests/unit/ranking/time.test.ts` | UTC 边界测试 |
| `tests/unit/ranking/params.test.ts` | 参数解析/加载测试 |
| `tests/unit/ranking/score.test.ts` | 算法与排序测试 |
| `tests/unit/ranking/snapshot.test.ts` | 每日/日内事务测试 |
| `tests/unit/ranking/cache.test.ts` | 缓存标签测试 |
| `tests/integration/cron-daily-snapshot.test.ts` | Cron 鉴权、成功和失败测试 |

---

### Task 1: 建立纯类型契约与 UTC 时间工具

**Files:**
- Create: `src/lib/ranking/types.ts`
- Create: `src/lib/ranking/time.ts`
- Test: `tests/unit/ranking/time.test.ts`

**Interfaces:**
- Produces:
  - `RankingChannel = 'github' | 'x'`
  - `RankingSafetyLevel = 'green' | 'yellow' | 'gray' | 'red'`
  - `RankingBoardType = 'all_time' | 'new' | 'trending' | 'trending_simple'`
  - `RankingTriggerType = 'archived' | 'taken_down' | 'escalated'`
  - `RankingParams`、`RankingBotInput`、`RankingCitationInput`、`RankingPreviousRow`、`RankingInput`、`RankingCandidate`、`RankingResult`
  - `utcDate(value: Date): Date`
  - `addUtcDays(value: Date, days: number): Date`
  - `calendarDaysBetween(later: Date, earlier: Date): number`
  - `isWithinWindow(value: Date, start: Date, end: Date): boolean`
  - `trendingDecay(citedAt: Date, snapshotAt: Date, g: number): number`

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import {
  addUtcDays,
  calendarDaysBetween,
  isWithinWindow,
  trendingDecay,
  utcDate,
} from '../../../src/lib/ranking/time';

describe('ranking time helpers', () => {
  it('normalizes to UTC midnight', () => {
    expect(utcDate(new Date('2026-11-24T18:30:00Z')).toISOString()).toBe(
      '2026-11-24T00:00:00.000Z',
    );
  });

  it('adds calendar days across a month boundary', () => {
    expect(addUtcDays(new Date('2026-01-31T00:00:00Z'), 1).toISOString()).toBe(
      '2026-02-01T00:00:00.000Z',
    );
  });

  it('uses inclusive rolling-window boundaries', () => {
    const start = new Date('2026-11-17T00:00:00Z');
    const end = new Date('2026-11-24T00:00:00Z');
    expect(isWithinWindow(start, start, end)).toBe(true);
    expect(isWithinWindow(end, start, end)).toBe(true);
    expect(isWithinWindow(new Date('2026-11-16T23:59:59Z'), start, end)).toBe(false);
  });

  it('calculates calendar-day distance and decay', () => {
    const now = new Date('2026-11-24T00:00:00Z');
    expect(calendarDaysBetween(now, new Date('2026-11-17T00:00:00Z'))).toBe(7);
    expect(trendingDecay(now, now, 1.8)).toBe(1);
    expect(trendingDecay(new Date('2026-11-22T00:00:00Z'), now, 1.8)).toBeCloseTo(
      0.5 ** 1.8,
    );
  });
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/time.test.ts`
Expected: FAIL，提示 `time` 模块不存在。

- [x] **Step 3: 写类型契约**

```ts
export type RankingChannel = 'github' | 'x';
export type RankingSafetyLevel = 'green' | 'yellow' | 'gray' | 'red';
export type RankingBoardType = 'all_time' | 'new' | 'trending' | 'trending_simple';
export type RankingTriggerType = 'archived' | 'taken_down' | 'escalated';

export interface RankingParams {
  weights: Record<RankingChannel, number>;
  channelCap: number;
  safetyMultipliers: Record<'green' | 'yellow' | 'gray', number>;
  displayDenominator: number;
  smallSampleMinBots: number;
  newBoardWindowDays: number;
  rankDeltaDays: number;
  rankDeltaHiddenDays: number;
  trending: {
    decayG: number;
    minUniqueCiters7d: number;
    openAfterDays: number;
    openMinBots7d: number;
    simpleMinUniqueCiters: number;
  };
}

export interface RankingBotInput {
  id: string;
  collectedAt: Date;
  firstCitedAt: Date | null;
  safetyLevel: RankingSafetyLevel;
}

export interface RankingCitationInput {
  botId: string;
  sourceType: RankingChannel;
  citerHandle: string;
  citedAt: Date;
}

export interface RankingPreviousRow {
  boardType: RankingBoardType;
  botId: string;
  rank: number | null;
}

export interface RankingInput {
  snapshotAt: Date;
  bots: RankingBotInput[];
  citations: RankingCitationInput[];
  params: RankingParams;
  paramsVersion: string;
  launchDate: Date | null;
  formalTrendingEnabled: boolean;
  previousRows: RankingPreviousRow[];
}

export interface RankingCandidate {
  boardType: RankingBoardType;
  botId: string;
  score: number;
  displayScore: number;
  rank: number | null;
  safetyLevel: RankingSafetyLevel;
  rankDelta7d: number | null;
  newCitations7d: number;
}

export interface RankingResult {
  boards: Record<RankingBoardType, RankingCandidate[]>;
  firstCitedAt: Record<string, Date>;
  trendingMode: 'closed' | 'simple' | 'formal';
}
```

- [x] **Step 4: 实现时间工具**

```ts
const DAY_MS = 86_400_000;

export function utcDate(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function addUtcDays(value: Date, days: number): Date {
  return new Date(value.getTime() + days * DAY_MS);
}

export function calendarDaysBetween(later: Date, earlier: Date): number {
  return Math.round((utcDate(later).getTime() - utcDate(earlier).getTime()) / DAY_MS);
}

export function isWithinWindow(value: Date, start: Date, end: Date): boolean {
  const time = value.getTime();
  return time >= start.getTime() && time <= end.getTime();
}

export function trendingDecay(citedAt: Date, snapshotAt: Date, g: number): number {
  const ageDays = Math.max(0, (snapshotAt.getTime() - citedAt.getTime()) / DAY_MS);
  return (2 / (ageDays + 2)) ** g;
}
```

- [x] **Step 5: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/time.test.ts`
Expected: PASS。

---

### Task 2: 参数校验与版本加载

**Files:**
- Create: `src/lib/ranking/params.ts`
- Test: `tests/unit/ranking/params.test.ts`

**Interfaces:**
- Consumes: Task 1 `RankingParams`。
- Produces:
  - `parseRankingParams(value: unknown): RankingParams`
  - `loadRankingParams(client: Prisma.TransactionClient, snapshotAt: Date): Promise<{ version: string; params: RankingParams }>`

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../src/generated/prisma/client';
import { loadRankingParams, parseRankingParams } from '../../../src/lib/ranking/params';

const stored = {
  weights: { w_github: 0.45, w_x: 0.35, w_blog_reddit: 0.2 },
  channel_cap: 1,
  safety_multipliers: { green: 1, yellow: 1, gray: 0.8 },
  display_denominator_phase1: 0.8,
  small_sample_min_bots: 20,
  new_board_window_days: 30,
  rank_delta_days: 7,
  rank_delta_hidden_days: 7,
  trending: {
    decay_g: 1.8,
    min_unique_citers_7d: 3,
    open_after_days: 14,
    open_min_bots_7d: 10,
    simple_min_unique_citers: 1,
  },
  same_score_tiebreak: 'recent_citation_then_collected_at',
};

describe('ranking params', () => {
  it('maps stored snake_case values to the pure contract', () => {
    expect(parseRankingParams(stored)).toMatchObject({
      weights: { github: 0.45, x: 0.35 },
      channelCap: 1,
      safetyMultipliers: { gray: 0.8 },
      displayDenominator: 0.8,
      trending: { decayG: 1.8, openAfterDays: 14 },
    });
  });

  it('rejects missing or unsafe values', () => {
    expect(() => parseRankingParams({ ...stored, channel_cap: 0 })).toThrow();
    expect(() => parseRankingParams({ ...stored, weights: { w_github: 0.45 } })).toThrow();
  });

  it('loads the latest effective version and fails closed when absent', async () => {
    const client = {
      rankingParam: {
        findFirst: vi.fn().mockResolvedValue({ version: 'v1', params: stored }),
      },
    } as unknown as Prisma.TransactionClient;

    await expect(
      loadRankingParams(client, new Date('2026-11-24T00:00:00Z')),
    ).resolves.toMatchObject({ version: 'v1', params: { displayDenominator: 0.8 } });
    expect(client.rankingParam.findFirst).toHaveBeenCalledWith({
      where: { effectiveFrom: { lte: new Date('2026-11-24T00:00:00Z') } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
      select: { version: true, params: true },
    });

    client.rankingParam.findFirst = vi.fn().mockResolvedValue(null);
    await expect(
      loadRankingParams(client, new Date('2026-11-24T00:00:00Z')),
    ).rejects.toThrow(/ranking params/i);
  });
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/params.test.ts`
Expected: FAIL，提示 `params` 模块不存在。

- [x] **Step 3: 实现 Zod 校验和加载**

```ts
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { RankingParams } from './types';

const positive = z.number().finite().positive();
const nonNegativeInteger = z.number().int().nonnegative();

const schema = z.object({
  weights: z.object({
    w_github: positive,
    w_x: positive,
    w_blog_reddit: positive,
  }),
  channel_cap: positive,
  safety_multipliers: z.object({
    green: z.number().finite().nonnegative(),
    yellow: z.number().finite().nonnegative(),
    gray: z.number().finite().nonnegative(),
  }),
  display_denominator_phase1: positive,
  small_sample_min_bots: z.number().int().positive(),
  new_board_window_days: nonNegativeInteger,
  rank_delta_days: nonNegativeInteger,
  rank_delta_hidden_days: nonNegativeInteger,
  trending: z.object({
    decay_g: positive,
    min_unique_citers_7d: z.number().int().positive(),
    open_after_days: nonNegativeInteger,
    open_min_bots_7d: z.number().int().positive(),
    simple_min_unique_citers: z.number().int().positive(),
  }),
  same_score_tiebreak: z.literal('recent_citation_then_collected_at'),
});

export function parseRankingParams(value: unknown): RankingParams {
  const parsed = schema.parse(value);
  return {
    weights: { github: parsed.weights.w_github, x: parsed.weights.w_x },
    channelCap: parsed.channel_cap,
    safetyMultipliers: parsed.safety_multipliers,
    displayDenominator: parsed.display_denominator_phase1,
    smallSampleMinBots: parsed.small_sample_min_bots,
    newBoardWindowDays: parsed.new_board_window_days,
    rankDeltaDays: parsed.rank_delta_days,
    rankDeltaHiddenDays: parsed.rank_delta_hidden_days,
    trending: {
      decayG: parsed.trending.decay_g,
      minUniqueCiters7d: parsed.trending.min_unique_citers_7d,
      openAfterDays: parsed.trending.open_after_days,
      openMinBots7d: parsed.trending.open_min_bots_7d,
      simpleMinUniqueCiters: parsed.trending.simple_min_unique_citers,
    },
  };
}

export async function loadRankingParams(
  client: Prisma.TransactionClient,
  snapshotAt: Date,
): Promise<{ version: string; params: RankingParams }> {
  const row = await client.rankingParam.findFirst({
    where: { effectiveFrom: { lte: snapshotAt } },
    orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    select: { version: true, params: true },
  });
  if (!row) throw new Error('No effective ranking params');
  return { version: row.version, params: parseRankingParams(row.params) };
}
```

- [x] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/params.test.ts`
Expected: PASS。

---

### Task 3: ColdStart、P95、安全系数与确定性排序

**Files:**
- Create: `src/lib/ranking/score.ts`
- Test: `tests/unit/ranking/score.test.ts`

**Interfaces:**
- Consumes: Task 1 类型与时间工具。
- Produces:
  - `nearestRankP95(values: number[]): number | null`
  - `coldStartRows(input: RankingInput): RankingCandidate[]`
  - `rankRows(rows: RankingCandidate[], bots: RankingBotInput[], citations: RankingCitationInput[]): RankingCandidate[]`

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { nearestRankP95 } from '../../../src/lib/ranking/score';

describe('ColdStart scoring', () => {
  it('uses nearest-rank P95 at 20 samples', () => {
    expect(nearestRankP95(Array.from({ length: 20 }, (_, index) => index + 1))).toBe(19);
  });

});
```

同时在 Task 4 前保留以下完整算法测试，Task 3 先实现 `coldStartRows` 所需分支：

```ts
function inputWithCounts(counts: number[]) {
  const bots = counts.map((_, index) => ({
    id: `bot-${index}`,
    collectedAt: new Date('2026-01-01T00:00:00Z'),
    firstCitedAt: new Date('2026-01-01T00:00:00Z'),
    safetyLevel: 'green' as const,
  }));
  const citations = counts.flatMap((count, botIndex) =>
    Array.from({ length: count }, (_, authorIndex) => ({
      botId: `bot-${botIndex}`,
      sourceType: 'github' as const,
      citerHandle: `author-${authorIndex}`,
      citedAt: new Date('2026-11-23T00:00:00Z'),
    })),
  );
  return {
    snapshotAt: new Date('2026-11-24T00:00:00Z'),
    bots,
    citations,
    params: {
      weights: { github: 0.45, x: 0.35 },
      channelCap: 1,
      safetyMultipliers: { green: 1, yellow: 1, gray: 0.8 },
      displayDenominator: 0.8,
      smallSampleMinBots: 20,
      newBoardWindowDays: 30,
      rankDeltaDays: 7,
      rankDeltaHiddenDays: 7,
      trending: {
        decayG: 1.8,
        minUniqueCiters7d: 3,
        openAfterDays: 14,
        openMinBots7d: 10,
        simpleMinUniqueCiters: 1,
      },
    },
    paramsVersion: 'v1',
    launchDate: new Date('2026-11-24T00:00:00Z'),
    formalTrendingEnabled: false,
    previousRows: [],
  };
}

it('uses channel maximum below 20 bots and P95 at 20 bots', () => {
  const small = coldStartRows(inputWithCounts([...Array(18).fill(1), 100]));
  expect(small.find((row) => row.botId === 'bot-18')?.score).toBeCloseTo(0.45);
  expect(small.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(
    (0.45 * Math.log(2)) / Math.log(101),
  );

  const full = coldStartRows(inputWithCounts([...Array(19).fill(1), 100]));
  expect(full.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(0.45);
});

it('applies safety multipliers and leaves red unranked', () => {
  const input = inputWithCounts([3, 3, 3, 3]);
  input.bots[0].safetyLevel = 'gray';
  input.bots[1].safetyLevel = 'red';
  const rows = coldStartRows(input);
  expect(rows.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(0.36);
  expect(rows.find((row) => row.botId === 'bot-1')?.rank).toBeNull();
  expect(rows.filter((row) => row.rank !== null).map((row) => row.rank)).toEqual([1, 2, 3]);
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/score.test.ts`
Expected: FAIL，提示 `score` 模块或导出不存在。

- [x] **Step 3: 实现最小评分核心**

```ts
import type {
  RankingBotInput,
  RankingCandidate,
  RankingChannel,
  RankingCitationInput,
  RankingInput,
  RankingSafetyLevel,
} from './types';

export function nearestRankP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

function multiplier(level: RankingSafetyLevel, input: RankingInput): number {
  return level === 'red' ? 1 : input.params.safetyMultipliers[level];
}

function displayScore(score: number, input: RankingInput): number {
  return Math.min(100, Math.round((100 * score) / input.params.displayDenominator));
}

function authorSets(citations: RankingCitationInput[]) {
  const result = new Map<string, Record<RankingChannel, Set<string>>>();
  for (const citation of citations) {
    const channels = result.get(citation.botId) ?? { github: new Set<string>(), x: new Set<string>() };
    channels[citation.sourceType].add(citation.citerHandle.toLowerCase());
    result.set(citation.botId, channels);
  }
  return result;
}

export function rankRows(
  rows: RankingCandidate[],
  bots: RankingBotInput[],
  citations: RankingCitationInput[],
): RankingCandidate[] {
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const lastCited = new Map<string, number>();
  for (const citation of citations) {
    lastCited.set(citation.botId, Math.max(lastCited.get(citation.botId) ?? 0, citation.citedAt.getTime()));
  }
  const sorted = [...rows].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const aLast = lastCited.get(a.botId) ?? 0;
    const bLast = lastCited.get(b.botId) ?? 0;
    if (aLast !== bLast) return bLast - aLast;
    const aCollected = botById.get(a.botId)?.collectedAt.getTime() ?? 0;
    const bCollected = botById.get(b.botId)?.collectedAt.getTime() ?? 0;
    if (aCollected !== bCollected) return aCollected - bCollected;
    return a.botId.localeCompare(b.botId);
  });
  let rank = 0;
  return sorted.map((row) => ({
    ...row,
    rank: row.safetyLevel === 'red' ? null : ++rank,
  }));
}

export function coldStartRows(input: RankingInput): RankingCandidate[] {
  const sets = authorSets(input.citations);
  const p95 = {} as Record<RankingChannel, number | null>;
  for (const channel of ['github', 'x'] as const) {
    const values = input.bots
      .map((bot) => sets.get(bot.id)?.[channel].size ?? 0)
      .filter((count) => count > 0)
      .map((count) => Math.log(1 + count));
    p95[channel] = values.length < input.params.smallSampleMinBots
      ? (values.length ? Math.max(...values) : null)
      : nearestRankP95(values);
  }

  const rows = input.bots.map((bot) => {
    const channels = sets.get(bot.id);
    let score = 0;
    for (const channel of ['github', 'x'] as const) {
      const count = channels?.[channel].size ?? 0;
      const normalizer = p95[channel];
      if (count > 0 && normalizer && normalizer > 0) {
        score += input.params.weights[channel] *
          Math.min(input.params.channelCap, Math.log(1 + count) / normalizer);
      }
    }
    score *= multiplier(bot.safetyLevel, input);
    return {
      boardType: 'all_time' as const,
      botId: bot.id,
      score,
      displayScore: displayScore(score, input),
      rank: null,
      safetyLevel: bot.safetyLevel,
      rankDelta7d: null,
      newCitations7d: 0,
    };
  });
  return rankRows(rows, input.bots, input.citations);
}
```

- [x] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/score.test.ts`
Expected: PASS。

---

### Task 4: 新榜、Trending、名次差与统一编排

**Files:**
- Modify: `src/lib/ranking/score.ts`
- Test: `tests/unit/ranking/score.test.ts`

**Interfaces:**
- Produces:
  - `buildRankingBoards(input: RankingInput): RankingResult`
  - `applyRankDeltas(rows: RankingCandidate[], input: RankingInput): RankingCandidate[]`

- [x] **Step 1: 写失败测试**

```ts
it('builds the new board with inclusive 30-day boundaries', () => {
  const input = inputWithCounts([1, 1, 1]);
  input.bots[0].firstCitedAt = new Date('2026-10-25T00:00:00Z');
  input.bots[1].firstCitedAt = new Date('2026-10-24T23:59:59Z');
  input.bots[2].firstCitedAt = null;
  const result = buildRankingBoards(input);
  expect(result.boards.new.map((row) => row.botId)).toEqual(['bot-0', 'bot-2']);
});

it('opens formal trending on day 15 and uses simplified mode below the opening threshold', () => {
  const formalInput = inputWithCounts(Array(10).fill(3));
  formalInput.launchDate = new Date('2026-11-10T00:00:00Z');
  expect(buildRankingBoards(formalInput).boards.trending).toHaveLength(10);
  expect(buildRankingBoards(formalInput).boards.trending_simple).toHaveLength(0);

  const simpleInput = inputWithCounts(Array(3).fill(3));
  simpleInput.launchDate = new Date('2026-11-10T00:00:00Z');
  expect(buildRankingBoards(simpleInput).boards.trending).toHaveLength(0);
  expect(buildRankingBoards(simpleInput).boards.trending_simple).toHaveLength(3);

  const earlyInput = inputWithCounts(Array(10).fill(3));
  earlyInput.launchDate = new Date('2026-11-11T00:00:00Z');
  expect(buildRankingBoards(earlyInput).boards.trending).toHaveLength(0);
  expect(buildRankingBoards(earlyInput).boards.trending_simple).toHaveLength(0);
});

it('applies decay and hides rank deltas for the first seven calendar days', () => {
  const input = inputWithCounts([3]);
  input.launchDate = new Date('2026-11-17T00:00:00Z');
  input.previousRows = [{ boardType: 'all_time', botId: 'bot-0', rank: 4 }];
  expect(buildRankingBoards(input).boards.all_time[0].rankDelta7d).toBeNull();

  input.launchDate = new Date('2026-11-16T00:00:00Z');
  const row = buildRankingBoards(input).boards.all_time[0];
  expect(row.rankDelta7d).toBe(3);
  expect(row.newCitations7d).toBe(3);
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/score.test.ts`
Expected: FAIL，提示 `buildRankingBoards` 不存在。

- [x] **Step 3: 实现新榜、Trending 和名次差**

```ts
function effectiveFirstCitedAt(input: RankingInput): Record<string, Date> {
  const result: Record<string, Date> = {};
  for (const bot of input.bots) {
    let effective = bot.firstCitedAt;
    for (const citation of input.citations) {
      if (citation.botId === bot.id && (!effective || citation.citedAt < effective)) {
        effective = citation.citedAt;
      }
    }
    if (effective) result[bot.id] = effective;
  }
  return result;
}

export function applyRankDeltas(rows: RankingCandidate[], input: RankingInput): RankingCandidate[] {
  if (!input.launchDate) return rows;
  const age = calendarDaysBetween(input.snapshotAt, input.launchDate);
  if (age < input.params.rankDeltaHiddenDays) return rows;
  const previous = new Map(
    input.previousRows.map((row) => [`${row.boardType}:${row.botId}`, row.rank]),
  );
  return rows.map((row) => {
    const previousRank = previous.get(`${row.boardType}:${row.botId}`) ?? null;
    return {
      ...row,
      rankDelta7d: previousRank === null || row.rank === null ? null : previousRank - row.rank,
    };
  });
}

function trendingRows(input: RankingInput, formal: boolean): RankingCandidate[] {
  const start = addUtcDays(input.snapshotAt, -input.params.rankDeltaDays);
  const recent = input.citations.filter((citation) => isWithinWindow(citation.citedAt, start, input.snapshotAt));
  const sets = authorSets(recent);
  const counts = new Map<string, number>();
  const decaySums = new Map<string, Record<RankingChannel, number>>();
  for (const citation of recent) {
    counts.set(citation.botId, (counts.get(citation.botId) ?? 0) + 1);
    const channels = decaySums.get(citation.botId) ?? { github: 0, x: 0 };
    channels[citation.sourceType] += trendingDecay(
      citation.citedAt,
      input.snapshotAt,
      input.params.trending.decayG,
    );
    decaySums.set(citation.botId, channels);
  }

  const rows = input.bots.flatMap((bot) => {
    const channels = sets.get(bot.id);
    const unique = (channels?.github.size ?? 0) + (channels?.x.size ?? 0);
    const threshold = formal
      ? input.params.trending.minUniqueCiters7d
      : input.params.trending.simpleMinUniqueCiters;
    if (unique < threshold) return [];
    let score = 0;
    for (const channel of ['github', 'x'] as const) {
      const value = formal
        ? decaySums.get(bot.id)?.[channel] ?? 0
        : channels?.[channel].size ?? 0;
      score += input.params.weights[channel] * Math.log(1 + value);
    }
    score *= multiplier(bot.safetyLevel, input);
    return [{
      boardType: formal ? 'trending' as const : 'trending_simple' as const,
      botId: bot.id,
      score,
      displayScore: displayScore(score, input),
      rank: null,
      safetyLevel: bot.safetyLevel,
      rankDelta7d: null,
      newCitations7d: counts.get(bot.id) ?? 0,
    }];
  });
  return rankRows(rows, input.bots, recent);
}

export function buildRankingBoards(input: RankingInput): RankingResult {
  const firstCitedAt = effectiveFirstCitedAt(input);
  const allTime = coldStartRows(input);
  const newStart = addUtcDays(input.snapshotAt, -input.params.newBoardWindowDays);
  const newRows = rankRows(
    allTime.filter((row) => {
      const first = firstCitedAt[row.botId];
      return first && isWithinWindow(first, newStart, input.snapshotAt);
    }),
    input.bots,
    input.citations,
  );

  const botsWithRecent = new Set(
    input.citations
      .filter((citation) => isWithinWindow(citation.citedAt, addUtcDays(input.snapshotAt, -input.params.rankDeltaDays), input.snapshotAt))
      .map((citation) => citation.botId),
  ).size;
  const opened = Boolean(
    input.launchDate &&
    calendarDaysBetween(input.snapshotAt, input.launchDate) >= input.params.trending.openAfterDays,
  );
  const formal = opened && (input.formalTrendingEnabled || botsWithRecent >= input.params.trending.openMinBots7d);
  const trending = opened ? trendingRows(input, formal) : [];
  const trendingSimple = opened && !formal ? trendingRows(input, false) : [];

  const boards: Record<RankingBoardType, RankingCandidate[]> = {
    all_time: applyRankDeltas(allTime, input),
    new: applyRankDeltas(newRows, input),
    trending: applyRankDeltas(trending, input),
    trending_simple: applyRankDeltas(trendingSimple, input),
  };
  return { boards, firstCitedAt };
}
```

- [x] **Step 4: 补 author 去重与 tie-break 测试**

```ts
it('deduplicates authors per channel', () => {
  const input = inputWithCounts([2, 2]);
  input.citations = [
    { botId: 'bot-0', sourceType: 'github', citerHandle: 'Alice', citedAt: new Date('2026-11-23T00:00:00Z') },
    { botId: 'bot-0', sourceType: 'github', citerHandle: 'alice', citedAt: new Date('2026-11-23T00:00:00Z') },
    { botId: 'bot-0', sourceType: 'x', citerHandle: 'alice', citedAt: new Date('2026-11-23T00:00:00Z') },
    { botId: 'bot-1', sourceType: 'github', citerHandle: 'bob', citedAt: new Date('2026-11-23T00:00:00Z') },
    { botId: 'bot-1', sourceType: 'github', citerHandle: 'carol', citedAt: new Date('2026-11-23T00:00:00Z') },
  ];
  input.bots[0].collectedAt = new Date('2026-01-01T00:00:00Z');
  input.bots[1].collectedAt = new Date('2026-01-01T00:00:00Z');
  const rows = buildRankingBoards(input).boards.all_time;
  expect(rows.find((row) => row.botId === 'bot-0')?.score).toBeCloseTo(
    0.35 + (0.45 * Math.log(2)) / Math.log(3),
  );
  expect(rows.find((row) => row.botId === 'bot-1')?.score).toBeCloseTo(0.45);
});

it('uses botId as the final deterministic tie-break', () => {
  const input = inputWithCounts([2, 2]);
  input.bots[0].collectedAt = new Date('2026-01-01T00:00:00Z');
  input.bots[1].collectedAt = new Date('2026-01-01T00:00:00Z');
  expect(buildRankingBoards(input).boards.all_time.map((row) => row.botId)).toEqual([
    'bot-0',
    'bot-1',
  ]);
});
```

- [x] **Step 5: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/score.test.ts`
Expected: PASS。

---

### Task 5: 每日快照 Prisma 事务

**Files:**
- Create: `src/lib/ranking/cache.ts`
- Create: `src/lib/ranking/snapshot.ts`
- Create: `src/lib/ranking/index.ts`
- Test: `tests/unit/ranking/cache.test.ts`
- Test: `tests/unit/ranking/snapshot.test.ts`

**Interfaces:**
- Consumes: `buildRankingBoards`、`loadRankingParams`、UTC helpers。
- Produces:
  - `RANKINGS_CACHE_TAG = 'rankings'`
  - `revalidateRankings(): void`
  - `generateDailySnapshot(options?: { now?: Date }): Promise<SnapshotSummary>`
  - `SnapshotSummary = { snapshotDate: string; revision: number; boards: Record<RankingBoardType, number>; rows: number }`

- [x] **Step 1: 写缓存失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ revalidateTag: vi.fn() }));
vi.mock('next/cache', () => boundary);

import { RANKINGS_CACHE_TAG, revalidateRankings } from '../../../src/lib/ranking/cache';

describe('ranking cache', () => {
  beforeEach(() => vi.clearAllMocks());

  it('invalidates immediately with the shared tag', () => {
    revalidateRankings();
    expect(RANKINGS_CACHE_TAG).toBe('rankings');
    expect(boundary.revalidateTag).toHaveBeenCalledWith('rankings', { expire: 0 });
  });
});
```

- [x] **Step 2: 写每日快照失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ revalidateRankings: vi.fn() }));
vi.mock('@/lib/ranking/cache', () => boundary);

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  snapshotRevision: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn(), findFirst: vi.fn(), createMany: vi.fn() },
  rankingParam: { findFirst: vi.fn(), findUnique: vi.fn() },
  bot: { findMany: vi.fn(), update: vi.fn() },
  citationSignal: { findMany: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { generateDailySnapshot } from '../../../src/lib/ranking/snapshot';

const params = {
  weights: { w_github: 0.45, w_x: 0.35, w_blog_reddit: 0.2 },
  channel_cap: 1,
  safety_multipliers: { green: 1, yellow: 1, gray: 0.8 },
  display_denominator_phase1: 0.8,
  small_sample_min_bots: 20,
  new_board_window_days: 30,
  rank_delta_days: 7,
  rank_delta_hidden_days: 7,
  trending: { decay_g: 1.8, min_unique_citers_7d: 3, open_after_days: 14, open_min_bots_7d: 10, simple_min_unique_citers: 1 },
  same_score_tiebreak: 'recent_citation_then_collected_at',
};

beforeEach(() => {
  vi.resetAllMocks();
  database.$transaction.mockImplementation(async (operation) => operation(database));
  database.snapshotRevision.findUnique.mockResolvedValue(null);
  database.snapshotRevision.findFirst.mockResolvedValue(null);
  database.rankingsSnapshot.findFirst.mockResolvedValue(null);
  database.rankingParam.findFirst.mockResolvedValue({ version: 'v1', params });
  database.rankingParam.findUnique.mockResolvedValue({ params });
  database.bot.findMany.mockResolvedValue([
    { id: 'bot-a', collectedAt: new Date('2026-11-01T00:00:00Z'), firstCitedAt: null, reports: [{ safetyLevel: 'green' }] },
  ]);
  database.citationSignal.findMany.mockResolvedValue([
    { botId: 'bot-a', sourceType: 'github', citerHandle: 'alice', citedAt: new Date('2026-11-23T00:00:00Z') },
  ]);
  database.bot.update.mockResolvedValue({});
  database.snapshotRevision.create.mockResolvedValue({});
  database.rankingsSnapshot.createMany.mockResolvedValue({ count: 2 });
});

describe('generateDailySnapshot', () => {
  it('returns an existing daily revision without writing', async () => {
    database.snapshotRevision.findUnique.mockResolvedValue({ revision: 0 });
    database.rankingsSnapshot.findMany.mockResolvedValue([
      { boardType: 'all_time' },
      { boardType: 'new' },
    ]);
    await expect(generateDailySnapshot({ now: new Date('2026-11-24T00:00:00Z') })).resolves.toEqual({
      snapshotDate: '2026-11-24', revision: 0, boards: { all_time: 1, new: 1, trending: 0, trending_simple: 0 }, rows: 2,
    });
    expect(database.snapshotRevision.create).not.toHaveBeenCalled();
  });

  it('writes revision and rows in one transaction and refreshes after commit', async () => {
    const result = await generateDailySnapshot({ now: new Date('2026-11-24T00:00:00Z') });
    expect(result).toMatchObject({ snapshotDate: '2026-11-24', revision: 0, rows: 2 });
    expect(database.bot.update).toHaveBeenCalledWith({
      where: { id: 'bot-a' },
      data: { firstCitedAt: new Date('2026-11-23T00:00:00Z') },
    });
    expect(database.snapshotRevision.create).toHaveBeenCalledWith({
      data: { snapshotDate: new Date('2026-11-24T00:00:00Z'), revision: 0, triggerType: 'daily', triggerBotId: null, triggeredBy: null },
    });
    expect(database.rankingsSnapshot.createMany).toHaveBeenCalledTimes(1);
    expect(boundary.revalidateRankings).toHaveBeenCalledTimes(1);
  });

  it('fails closed when an active bot has no current published report', async () => {
    database.bot.findMany.mockResolvedValue([
      { id: 'bot-a', collectedAt: new Date('2026-11-01T00:00:00Z'), firstCitedAt: null, reports: [] },
    ]);
    await expect(generateDailySnapshot({ now: new Date('2026-11-24T00:00:00Z') })).rejects.toThrow(/current report/i);
    expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
    expect(boundary.revalidateRankings).not.toHaveBeenCalled();
  });
});
```

- [x] **Step 3: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/cache.test.ts tests/unit/ranking/snapshot.test.ts`
Expected: FAIL，提示模块不存在。

- [x] **Step 4: 实现缓存和每日事务**

```ts
// cache.ts
import { revalidateTag } from 'next/cache';
export const RANKINGS_CACHE_TAG = 'rankings';
export function revalidateRankings(): void {
  revalidateTag(RANKINGS_CACHE_TAG, { expire: 0 });
}
```

```ts
// snapshot.ts
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import { revalidateRankings } from './cache';
import { loadRankingParams, parseRankingParams } from './params';
import { buildRankingBoards } from './score';
import { addUtcDays, calendarDaysBetween, utcDate } from './time';
import type { RankingBoardType, RankingInput, RankingPreviousRow } from './types';

export interface SnapshotSummary {
  snapshotDate: string;
  revision: number;
  boards: Record<RankingBoardType, number>;
  rows: number;
}

function emptyCounts(): Record<RankingBoardType, number> {
  return { all_time: 0, new: 0, trending: 0, trending_simple: 0 };
}

async function summarize(client: Prisma.TransactionClient, date: Date, revision: number): Promise<SnapshotSummary> {
  const rows = await client.rankingsSnapshot.findMany({ where: { snapshotDate: date, revision }, select: { boardType: true } });
  const boards = emptyCounts();
  for (const row of rows) boards[row.boardType as RankingBoardType] += 1;
  return { snapshotDate: date.toISOString().slice(0, 10), revision, boards, rows: rows.length };
}

async function previousRows(client: Prisma.TransactionClient, date: Date): Promise<RankingPreviousRow[]> {
  const revision = await client.snapshotRevision.findFirst({
    where: { snapshotDate: date },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!revision) return [];
  const rows = await client.rankingsSnapshot.findMany({
    where: { snapshotDate: date, revision: revision.revision },
    select: { boardType: true, botId: true, rank: true },
  });
  return rows.map((row) => ({ boardType: row.boardType as RankingBoardType, botId: row.botId, rank: row.rank }));
}

export async function generateDailySnapshot(options: { now?: Date } = {}): Promise<SnapshotSummary> {
  const date = utcDate(options.now ?? new Date());
  const summary = await prisma.$transaction(async (client) => {
    const existing = await client.snapshotRevision.findUnique({
      where: { snapshotDate_revision: { snapshotDate: date, revision: 0 } },
      select: { revision: true },
    });
    if (existing) return summarize(client, date, 0);

    const loaded = await loadRankingParams(client, date);
    const bots = await client.bot.findMany({
      where: { status: 'active' },
      select: {
        id: true,
        collectedAt: true,
        firstCitedAt: true,
        reports: { where: { status: 'published', isCurrent: true }, select: { safetyLevel: true } },
      },
    });
    if (bots.some((bot) => bot.reports.length !== 1)) throw new Error('Active bot requires one current report');
    const citations = await client.citationSignal.findMany({
      where: {
        sourceType: { in: ['github', 'x'] },
        isSelfCitation: false,
        isTeamCitation: false,
        citedAt: { lte: date },
        bot: { status: 'active' },
      },
      select: { botId: true, sourceType: true, citerHandle: true, citedAt: true },
    });
    const launch = await client.snapshotRevision.findFirst({
      where: { triggerType: 'daily' },
      orderBy: { snapshotDate: 'asc' },
      select: { snapshotDate: true },
    });
    const formal = await client.rankingsSnapshot.findFirst({
      where: { boardType: 'trending', snapshotDate: { lt: date } },
      select: { botId: true },
    });
    const input: RankingInput = {
      snapshotAt: date,
      bots: bots.map((bot) => ({ id: bot.id, collectedAt: bot.collectedAt, firstCitedAt: bot.firstCitedAt, safetyLevel: bot.reports[0].safetyLevel })),
      citations: citations.map((row) => ({ botId: row.botId, sourceType: row.sourceType as 'github' | 'x', citerHandle: row.citerHandle, citedAt: row.citedAt })),
      params: loaded.params,
      paramsVersion: loaded.version,
      launchDate: launch?.snapshotDate ?? date,
      formalTrendingEnabled: Boolean(formal),
      previousRows: await previousRows(client, addUtcDays(date, -loaded.params.rankDeltaDays)),
    };
    const result = buildRankingBoards(input);
    for (const bot of bots) {
      const effective = result.firstCitedAt[bot.id];
      if (effective && effective.getTime() !== bot.firstCitedAt?.getTime()) {
        await client.bot.update({ where: { id: bot.id }, data: { firstCitedAt: effective } });
      }
    }
    await client.snapshotRevision.create({
      data: { snapshotDate: date, revision: 0, triggerType: 'daily', triggerBotId: null, triggeredBy: null },
    });
    const rows = Object.values(result.boards).flatMap((board) => board.map((row) => ({
      snapshotDate: date,
      revision: 0,
      boardType: row.boardType,
      categoryKey: '_all',
      botId: row.botId,
      score: row.score,
      displayScore: row.displayScore,
      rank: row.rank,
      safetyLevel: row.safetyLevel,
      rankDelta7d: row.rankDelta7d,
      newCitations7d: row.newCitations7d,
      paramsVersion: loaded.version,
    })));
    if (rows.length > 0) await client.rankingsSnapshot.createMany({ data: rows });
    return { snapshotDate: date.toISOString().slice(0, 10), revision: 0, boards: Object.fromEntries(Object.entries(result.boards).map(([key, value]) => [key, value.length])) as Record<RankingBoardType, number>, rows: rows.length };
  });
  if (summary.rows > 0) revalidateRankings();
  return summary;
}
```

- [x] **Step 5: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/cache.test.ts tests/unit/ranking/snapshot.test.ts`
Expected: PASS。

---

### Task 6: 日内 revision 重算

**Files:**
- Modify: `src/lib/ranking/snapshot.ts`
- Modify: `src/lib/ranking/index.ts`
- Test: `tests/unit/ranking/snapshot.test.ts`

**Interfaces:**
- Produces:
  - `recalculateSnapshotInTransaction(client: Prisma.TransactionClient, input: RecalculateSnapshotTransactionInput): Promise<RecalculateSnapshotResult>`
  - `recalculateSnapshotForBot(input: RecalculateSnapshotInput): Promise<RecalculateSnapshotResult>`
  - `RecalculateSnapshotInput = { botId: string; triggerType: RankingTriggerType; triggeredBy: string; now?: Date }`
  - `RecalculateSnapshotTransactionInput = { botId: string; triggerType: RankingTriggerType; triggeredBy: string; now: Date }`
  - `withRankingSnapshotLock<T>(operation: (client: Prisma.TransactionClient) => Promise<T>): Promise<T>`
  - `RecalculateSnapshotResult = { recalculated: boolean; snapshotDate: string; revision: number | null }`

- [x] **Step 1: 写失败测试**

```ts
it('does nothing before the first daily snapshot', async () => {
  database.snapshotRevision.findFirst.mockResolvedValue(null);
  await expect(recalculateSnapshotInTransaction(database, {
    botId: 'bot-a', triggerType: 'archived', triggeredBy: 'admin-1', now: new Date('2026-11-24T00:00:00Z'),
  })).resolves.toEqual({ recalculated: false, snapshotDate: '2026-11-24', revision: null });
  expect(database.rankingsSnapshot.createMany).not.toHaveBeenCalled();
});

it('removes an archived bot without querying citations', async () => {
  database.snapshotRevision.findFirst.mockResolvedValueOnce({ revision: 2 }).mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') }).mockResolvedValueOnce(null);
  database.bot.findUnique.mockResolvedValue({ status: 'archived', reports: [{ safetyLevel: 'green' }] });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { boardType: 'all_time', categoryKey: '_all', botId: 'bot-a', score: 0.45, displayScore: 56, rank: 1, safetyLevel: 'green', rankDelta7d: null, newCitations7d: 3, paramsVersion: 'v1' },
    { boardType: 'all_time', categoryKey: '_all', botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2, safetyLevel: 'green', rankDelta7d: null, newCitations7d: 2, paramsVersion: 'v1' },
  ]);
  const result = await recalculateSnapshotInTransaction(database, {
    botId: 'bot-a', triggerType: 'archived', triggeredBy: 'admin-1', now: new Date('2026-11-24T00:00:00Z'),
  });
  expect(result).toEqual({ recalculated: true, snapshotDate: '2026-11-24', revision: 3 });
  expect(database.citationSignal.findMany).not.toHaveBeenCalled();
  const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
  expect(written.map((row: { botId: string; rank: number | null }) => [row.botId, row.rank])).toEqual([['bot-b', 1]]);
});

it('keeps red score but clears rank and applies gray multiplier', async () => {
  database.snapshotRevision.findFirst.mockResolvedValueOnce({ revision: 0 }).mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') }).mockResolvedValueOnce(null);
  database.bot.findUnique.mockResolvedValue({ status: 'active', reports: [{ safetyLevel: 'red' }] });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { boardType: 'all_time', categoryKey: '_all', botId: 'bot-a', score: 0.45, displayScore: 56, rank: 1, safetyLevel: 'green', rankDelta7d: null, newCitations7d: 3, paramsVersion: 'v1' },
  ]);
  await recalculateSnapshotInTransaction(database, {
    botId: 'bot-a', triggerType: 'escalated', triggeredBy: 'reviewer-1', now: new Date('2026-11-24T00:00:00Z'),
  });
  expect(database.rankingsSnapshot.createMany.mock.calls[0][0].data[0]).toMatchObject({ score: 0.45, rank: null, safetyLevel: 'red' });
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/ranking/snapshot.test.ts`
Expected: FAIL，提示日内接口不存在。

- [x] **Step 3: 实现事务内重算与独立包装**

```ts
export interface RecalculateSnapshotInput {
  botId: string;
  triggerType: 'archived' | 'taken_down' | 'escalated';
  triggeredBy: string;
  now?: Date;
}

export interface RecalculateSnapshotTransactionInput {
  botId: string;
  triggerType: 'archived' | 'taken_down' | 'escalated';
  triggeredBy: string;
  now: Date;
}

export interface RecalculateSnapshotResult {
  recalculated: boolean;
  snapshotDate: string;
  revision: number | null;
}

function rerankBaseRows(rows: Prisma.RankingsSnapshotGetPayload<{}>[]) {
  const sorted = [...rows].sort((a, b) =>
    b.score - a.score ||
    (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) ||
    a.botId.localeCompare(b.botId),
  );
  let rank = 0;
  return sorted.map((row) => ({ ...row, rank: row.safetyLevel === 'red' ? null : ++rank }));
}

export async function recalculateSnapshotInTransaction(
  client: Prisma.TransactionClient,
  input: RecalculateSnapshotTransactionInput,
): Promise<RecalculateSnapshotResult> {
  const date = utcDate(input.now);
  const latest = await client.snapshotRevision.findFirst({
    where: { snapshotDate: date },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!latest) return { recalculated: false, snapshotDate: date.toISOString().slice(0, 10), revision: null };

  const base = await client.rankingsSnapshot.findMany({
    where: { snapshotDate: date, revision: latest.revision },
  });
  const affected = base.filter((row) => row.botId === input.botId);
  if (affected.length === 0) return { recalculated: false, snapshotDate: date.toISOString().slice(0, 10), revision: latest.revision };

  const bot = await client.bot.findUnique({
    where: { id: input.botId },
    select: { status: true, reports: { where: { status: 'published', isCurrent: true }, select: { safetyLevel: true } } },
  });
  if (!bot) throw new Error('Bot not found');
  if (input.triggerType === 'archived' && bot.status !== 'archived') throw new Error('Archived trigger requires archived bot');
  if (input.triggerType === 'taken_down' && bot.status !== 'taken_down') throw new Error('Taken down trigger requires taken down bot');
  if (input.triggerType === 'escalated') {
    const level = bot.reports[0]?.safetyLevel;
    if (level !== 'gray' && level !== 'red') throw new Error('Escalated trigger requires gray or red report');
    if (affected.every((row) => row.safetyLevel === level)) {
      return { recalculated: false, snapshotDate: date.toISOString().slice(0, 10), revision: latest.revision };
    }
  }

  const version = affected[0].paramsVersion;
  const paramsRow = await client.rankingParam.findUnique({ where: { version }, select: { params: true } });
  if (!paramsRow) throw new Error('Snapshot ranking params not found');
  const loaded = parseRankingParams(paramsRow.params);
  let rows = base.filter((row) => row.botId !== input.botId);
  if (input.triggerType === 'escalated') {
    const level = bot.reports[0].safetyLevel;
    rows = [...rows, ...affected.map((row) => {
      const score = level === 'gray' ? row.score * loaded.safetyMultipliers.gray : row.score;
      return {
        ...row,
        safetyLevel: level,
        score,
        displayScore: Math.min(100, Math.round((100 * score) / loaded.displayDenominator)),
      };
    })];
  }
  const launch = await client.snapshotRevision.findFirst({
    where: { triggerType: 'daily' },
    orderBy: { snapshotDate: 'asc' },
    select: { snapshotDate: true },
  });
  const prior = await previousRows(client, addUtcDays(date, -loaded.rankDeltaDays));
  const priorMap = new Map(prior.map((row) => [`${row.boardType}:${row.botId}`, row.rank]));
  const ranked = rerankBaseRows(rows).map((row) => {
    const previousRank = priorMap.get(`${row.boardType}:${row.botId}`) ?? null;
    const showDelta = Boolean(launch && calendarDaysBetween(date, launch.snapshotDate) >= loaded.rankDeltaHiddenDays);
    return {
      ...row,
      rankDelta7d: showDelta && previousRank !== null && row.rank !== null ? previousRank - row.rank : null,
    };
  });
  const revision = latest.revision + 1;
  await client.snapshotRevision.create({
    data: {
      snapshotDate: date,
      revision,
      triggerType: input.triggerType,
      triggerBotId: input.botId,
      triggeredBy: input.triggeredBy,
    },
  });
  if (ranked.length > 0) {
    await client.rankingsSnapshot.createMany({
      data: ranked.map((row) => ({
        snapshotDate: date,
        revision,
        boardType: row.boardType,
        categoryKey: row.categoryKey,
        botId: row.botId,
        score: row.score,
        displayScore: row.displayScore,
        rank: row.rank,
        safetyLevel: row.safetyLevel,
        rankDelta7d: row.rankDelta7d,
        newCitations7d: row.newCitations7d,
        paramsVersion: row.paramsVersion,
      })),
    });
  }
  return { recalculated: true, snapshotDate: date.toISOString().slice(0, 10), revision };
}

export async function recalculateSnapshotForBot(input: RecalculateSnapshotInput): Promise<RecalculateSnapshotResult> {
  return withRankingSnapshotLock((client) =>
    recalculateSnapshotInTransaction(client, {
      ...input,
      now: input.now ?? new Date(),
    }),
  );
}
```

- [x] **Step 4: 补灰档、同分和冲突测试**

```ts
it('uses base rank as the intraday tie-break and reads the same params version', async () => {
  database.snapshotRevision.findFirst.mockResolvedValueOnce({ revision: 0 }).mockResolvedValueOnce({ snapshotDate: new Date('2026-11-01T00:00:00Z') }).mockResolvedValueOnce(null);
  database.bot.findUnique.mockResolvedValue({ status: 'active', reports: [{ safetyLevel: 'gray' }] });
  database.rankingParam.findUnique.mockResolvedValue({ params });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { boardType: 'all_time', categoryKey: '_all', botId: 'bot-a', score: 0.5, displayScore: 63, rank: 1, safetyLevel: 'green', rankDelta7d: null, newCitations7d: 3, paramsVersion: 'v1' },
    { boardType: 'all_time', categoryKey: '_all', botId: 'bot-b', score: 0.4, displayScore: 50, rank: 2, safetyLevel: 'green', rankDelta7d: null, newCitations7d: 2, paramsVersion: 'v1' },
  ]);
  await recalculateSnapshotInTransaction(database, {
    botId: 'bot-a', triggerType: 'escalated', triggeredBy: 'reviewer-1', now: new Date('2026-11-24T00:00:00Z'),
  });
  expect(database.rankingParam.findUnique).toHaveBeenCalledWith({ where: { version: 'v1' }, select: { params: true } });
  const written = database.rankingsSnapshot.createMany.mock.calls[0][0].data;
  expect(written.find((row: { botId: string }) => row.botId === 'bot-a')).toMatchObject({ score: 0.4, displayScore: 50, rank: 2 });
  expect(written.find((row: { botId: string }) => row.botId === 'bot-b')).toMatchObject({ rank: 1 });
});
```

- [x] **Step 5: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/ranking/snapshot.test.ts`
Expected: PASS。

---

### Task 7: 每日 Cron、公开服务导出与覆盖率

**Files:**
- Create: `src/app/api/cron/daily-snapshot/route.ts`
- Modify: `src/lib/ranking/index.ts`
- Modify: `vitest.config.mts`
- Test: `tests/integration/cron-daily-snapshot.test.ts`

**Interfaces:**
- Consumes: `generateDailySnapshot`。
- Produces: `GET(request: NextRequest): Promise<NextResponse>`。

- [x] **Step 1: 写失败测试**

```ts
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ generateDailySnapshot: vi.fn(), captureException: vi.fn() }));
vi.mock('@/lib/ranking', () => ({ generateDailySnapshot: boundary.generateDailySnapshot }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { GET } from '../../src/app/api/cron/daily-snapshot/route';

function request(authorization?: string) {
  return new NextRequest('http://localhost:3000/api/cron/daily-snapshot', {
    headers: authorization ? { authorization } : undefined,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-24T00:00:00Z'));
  vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.generateDailySnapshot.mockResolvedValue({
    snapshotDate: '2026-11-24', revision: 0,
    boards: { all_time: 2, new: 1, trending: 0, trending_simple: 0 }, rows: 3,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('daily snapshot cron', () => {
  it('rejects missing or wrong authorization before running', async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request('Bearer wrong'))).status).toBe(401);
    expect(boundary.generateDailySnapshot).not.toHaveBeenCalled();
  });

  it('returns a no-store snapshot summary', async () => {
    const response = await GET(request('Bearer cron-test-secret'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      snapshotDate: '2026-11-24', revision: 0,
      boards: { all_time: 2, new: 1, trending: 0, trending_simple: 0 }, rows: 3,
    });
  });

  it('returns a sanitized 500 and never reports the raw database error', async () => {
    boundary.generateDailySnapshot.mockRejectedValue(new Error('DATABASE_URL=secret-host'));
    const response = await GET(request('Bearer cron-test-secret'));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Daily snapshot failed' });
    expect(boundary.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Daily snapshot failed' }),
      { tags: { job: 'daily-snapshot' } },
    );
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('secret-host');
  });
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/integration/cron-daily-snapshot.test.ts`
Expected: FAIL，提示路由不存在。

- [x] **Step 3: 实现 Cron 和导出**

```ts
// index.ts
export { generateDailySnapshot, recalculateSnapshotForBot, recalculateSnapshotInTransaction } from './snapshot';
export type { SnapshotSummary, RecalculateSnapshotInput, RecalculateSnapshotTransactionInput, RecalculateSnapshotResult } from './snapshot';
export { RANKINGS_CACHE_TAG } from './cache';
```

```ts
// route.ts
import { timingSafeEqual } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { generateDailySnapshot } from '@/lib/ranking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

function authorized(header: string | null, secret: string): boolean {
  if (!secret || !header?.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request.headers.get('authorization'), process.env.CRON_SECRET ?? '')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  try {
    const summary = await generateDailySnapshot({ now: new Date() });
    return NextResponse.json({ ok: true, ...summary }, { headers: NO_STORE });
  } catch {
    Sentry.captureException(new Error('Daily snapshot failed'), { tags: { job: 'daily-snapshot' } });
    return NextResponse.json({ error: 'Daily snapshot failed' }, { status: 500, headers: NO_STORE });
  }
}
```

- [x] **Step 4: 加入覆盖率配置**

在 `vitest.config.mts` 的 `coverage.include` 增加：

```ts
'src/app/api/cron/daily-snapshot/route.ts',
```

- [x] **Step 5: 运行测试确认通过**

Run: `pnpm exec vitest run tests/integration/cron-daily-snapshot.test.ts tests/unit/ranking/cache.test.ts`
Expected: PASS。

---

### Task 8: 全量门禁、覆盖率与独立复审

**Files:**
- Verify only: 所有 T-05 文件。

首轮复审后的实现约束：正式 Trending 模式使用现有 `SystemConfig` 键持久化；每日与日内事务共享 PostgreSQL advisory lock；每日仅新建快照刷新缓存；`escalated` 拒绝非活跃 Bot 和风险档位降低；排名参数强制执行渠道上限与安全系数不变量。

二轮复审后的最终约束（优先于 Task 5/6 的初始代码草案）：

- 新建快照或新 revision 时，在事务内写入 `SystemConfig['ranking.cache_invalidation_pending']` token；提交后重验证 `rankings` 并按 token 条件清除。
- 缓存刷新失败保留 token；后续幂等读取或无变化重算仍会补刷，不能因本次没有新 revision 而跳过。
- 新增 `withRankingSnapshotLock`：先在同一事务获取 advisory lock，再执行调用方状态写入；提交后统一补刷缓存。
- `triggeredBy` 必填且去首尾空白后不能为空，校验发生在任何数据库读取前。
- `RankingResult.trendingMode` 区分 closed/simple/formal，正式模式即使候选为空也能持久化。
- 日内灰档惩罚只应用一次；混合基准档位中任一档位高于新档位时拒绝重算。
- Prisma 7 JSON 条件更新使用 `{ equals: token }`，避免条件清除误删并发新 token；测试覆盖重验证期间写入新 token 的场景。
- 当日快照存在时，即使 Bot 没有快照行，也先校验 Bot 状态/当前报告；独立包装器在开启事务前校验 `triggeredBy`。
- 每日与日内最终 tie-break 共用 `compareBotIds`，按 UTF-16 code unit 排序，不依赖 locale。

- [x] **Step 1: 运行定向测试**

Run: `pnpm exec vitest run tests/unit/ranking tests/integration/cron-daily-snapshot.test.ts`
Expected: 全部 PASS。

- [x] **Step 2: 运行全量测试**

Run: `pnpm test`
Expected: 全部 PASS，无既有回归。

- [x] **Step 3: 运行类型、Lint 与合规**

Run: `pnpm typecheck && pnpm lint && pnpm check:compliance`
Expected: 全部退出码 0。

- [x] **Step 4: 运行覆盖率**

Run: `pnpm test:coverage`
Expected: statements/branches/functions/lines 均 ≥90%。

- [x] **Step 5: 运行生产构建**

Run: `NEXT_TELEMETRY_DISABLED=1 pnpm build`
Expected: 退出码 0。

- [x] **Step 6: 检查补丁格式与范围**

Run: `git diff --check && git status --short`
Expected: 无空白错误；只出现 T-05 允许范围内的文件。

- [x] **Step 7: 独立只读复审**

派发 `general-purpose` Agent，要求其只读检查：

1. D11–D14、D25–D27、D43 是否全部覆盖。
2. 纯算法是否意外依赖 Prisma/Next.js/provider。
3. 每日幂等、日内 revision、事务原子性和冲突处理是否正确。
4. 日内是否查询引用或投票。
5. 是否存在合规禁用措辞、敏感信息或公开 DTO 泄露。
6. 测试是否只验证 mock 行为而没有验证真实计算结果。

要求返回 Critical/Important/Minor 分级与文件行号；先修复 Critical/Important，再重跑门禁。

- [x] **Step 8: 记录验收结果**

在最终回复中逐条列出 D11–D14、D25–D27、D43、US-16、US-22 的通过证据，以及测试/类型/Lint/合规/覆盖率/构建结果。明确未提交、未推送、未部署、未使用真实凭据。
