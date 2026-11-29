# T-06 Outbound Tracking and Retention Cleanup Implementation Plan｜出站埋点与保留期清理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现服务端出站埋点、自然/直链分类、Redis 限流与 24 小时去重、内部流量排除、每日汇总，以及原文和原始事件的保留期清理。

**Architecture:** `classify.ts` 与 `privacy.ts` 保持纯函数边界；`redis.ts`、`config.ts`、`outbound.ts` 分别封装 Redis、配置和 Prisma 事务编排；Route Handler 只负责 HTTP 校验、鉴权和脱敏响应。清理任务通过独立 advisory lock、固定批量查询和存储删除成功后的元数据更新实现可重试语义。

**Tech Stack:** TypeScript strict、Next.js 16.4.6 Route Handler、Zod 4.6.7、Prisma 7.10.1、PostgreSQL、@upstash/redis 1.41.0、Auth.js、Sentry 11.17.0、Vitest 5.1.1。

**Spec:** `docs/superpowers/specs/2026-11-25-t-06-outbound-tracking-design.md`

## Global Constraints

- 只修改 `src/lib/tracking/**`、`src/app/api/v1/track/**`、`src/app/api/cron/cleanup-*`、`tests/unit/tracking/**`、`tests/integration/tracking-outbound.test.ts`、`tests/integration/cron-cleanup-*.test.ts`、`vitest.config.mts` 和 `.env.example`。
- 不修改 `prisma/schema.prisma`、`src/types/api-contract.ts`、`AGENTS.md`、`ARCHITECTURE.md`、`STATE_MACHINES.md`。
- 不迁移数据库、不调用真实外部 API、不读取真实 `.env` 或凭据、不安装全局软件、不修改 Windows/网络配置。
- 不提交、推送、创建 PR 或部署；计划中的 Git 步骤由“检查工作树”替代。
- 每个生产函数先写失败测试并观察正确失败，再写最小实现。
- Redis 不可用时记录 `isExcluded = true`、`excludeReason = redis_unavailable`，不增加每日汇总。
- 排除优先级固定为 `rate_limited`、`redis_unavailable`、`headless_browser`、`bot_user_agent`、`internal_cookie`、`team_user`、`internal_ip`。
- 限流默认 `30/IP/minute`，可配置范围 `1..300`；去重 TTL 为 `86400000ms`。
- 数据库只保存每日 IP HMAC；Redis key 只保存域分隔 HMAC，不保存原始 IP 或 Session。
- 原文清理必须先成功删除对象，再清空 `rawStorageKey` 并写入 `rawDeletedAt`。
- 事件清理使用 6 个 UTC 日历月，单批最多 1000 条，不重新聚合每日指标。

## 执行记录

- 2026-11-25：T-06 主体实现完成；独立复审后补充 Redis token 归属与事务失败补偿，最终接口以设计文档 §6.2 和当前源码为准。
- 最终复审修复：仅当事务回调明确失败且未完成时释放 claim；回调完成后的提交/回执异常按结果不确定处理并保留 claim，优先避免重复计数。
- 2026-11-25：全量复验通过（544/544 测试、类型、Lint、合规、覆盖率、生产构建、diff 检查）；最终独立复审无 Critical/Important/Minor，T-06 代码验收关闭。
- 下文 Task 2/3 代码块保留首轮实现示意；`claimDedup` 最终返回 `DedupResult`，并新增 `releaseDedup(botId, dedupDigest, token)`。
- 未提交、未推送、未部署；真实 Redis/PostgreSQL、存储 provider、平台 Cron 与前端 `sendBeacon` 仍为后续联调/部署项。

---

## File Structure

| 文件 | 职责 |
| --- | --- |
| `src/lib/tracking/types.ts` | 入口、排除原因、配置、请求上下文、处理结果和清理结果类型 |
| `src/lib/tracking/classify.ts` | 入口分类、referrer 清洗、Session 规范化、UA/Cookie/角色/IP 排除判定 |
| `src/lib/tracking/privacy.ts` | IP 提取与规范化、秘密校验、每日 IP HMAC、限流/去重 HMAC |
| `src/lib/tracking/config.ts` | `SystemConfig` 读取、默认值和严格解析 |
| `src/lib/tracking/redis.ts` | 原子限流、24h NX 去重和不可用判定 |
| `src/lib/tracking/outbound.ts` | Bot 校验、排除优先级、事件与每日汇总事务 |
| `src/lib/tracking/cleanup.ts` | UTC 截止时间、advisory lock、原文/事件批量清理 |
| `src/lib/tracking/index.ts` | 对外稳定导出 |
| `src/app/api/v1/track/outbound/route.ts` | JSON、Origin、Sec-Fetch-Site、IP 校验和统一响应 |
| `src/app/api/cron/cleanup-raw/route.ts` | 原文清理 Cron 鉴权、执行和脱敏告警 |
| `src/app/api/cron/cleanup-events/route.ts` | 事件清理 Cron 鉴权、执行和脱敏告警 |
| `tests/unit/tracking/classify.test.ts` | 纯分类与排除测试 |
| `tests/unit/tracking/privacy.test.ts` | IP、HMAC 和秘密校验测试 |
| `tests/unit/tracking/config.test.ts` | 配置默认值、覆盖和非法值测试 |
| `tests/unit/tracking/redis.test.ts` | Redis 原子调用、重复和故障测试 |
| `tests/unit/tracking/outbound.test.ts` | 编排、优先级和事务原子性测试 |
| `tests/unit/tracking/cleanup.test.ts` | 日期边界、锁、批量、申诉和重试测试 |
| `tests/integration/tracking-outbound.test.ts` | HTTP 状态、Origin、鉴权会话和脱敏响应测试 |
| `tests/integration/cron-cleanup-raw.test.ts` | 原文清理 Cron 测试 |
| `tests/integration/cron-cleanup-events.test.ts` | 事件清理 Cron 测试 |

---

### Task 1: 建立类型、分类和隐私纯函数

**Files:**
- Create: `src/lib/tracking/types.ts`
- Create: `src/lib/tracking/classify.ts`
- Create: `src/lib/tracking/privacy.ts`
- Test: `tests/unit/tracking/classify.test.ts`
- Test: `tests/unit/tracking/privacy.test.ts`

**Interfaces:**
- Produces:
  - `EntryType = 'organic' | 'direct'`
  - `ExclusionReason = 'rate_limited' | 'redis_unavailable' | 'headless_browser' | 'bot_user_agent' | 'internal_cookie' | 'team_user' | 'internal_ip'`
  - `TrackingConfig`、`OutboundRequestContext`、`OutboundTrackingResult`、`RawCleanupSummary`、`EventCleanupSummary`
  - `classifyEntry(payload: OutboundTrackPayload): EntryType`
  - `sanitizeReferrer(value: string | null | undefined): string | null`
  - `normalizeSessionId(value: string | null | undefined): string | null`
  - `isHeadlessBrowser(isWebdriver: boolean | undefined, userAgent: string | null): boolean`
  - `isBotUserAgent(userAgent: string | null): boolean`
  - `hasInternalCookie(cookieHeader: string | null): boolean`
  - `isTeamRole(role: string | null): boolean`
  - `normalizeIp(value: string): string | null`
  - `extractClientIp(headers: Headers): string | null`
  - `requireTrackingHashSecret(secret?: string): string`
  - `hashDailyIp(ip: string, now: Date, secret: string): string`
  - `hashRateLimitIp(ip: string, secret: string): string`
  - `hashDedup(ip: string, sessionId: string | null, secret: string): string`

- [x] **Step 1: 写分类失败测试**

```ts
import { describe, expect, it } from 'vitest';
import {
  classifyEntry,
  hasInternalCookie,
  isBotUserAgent,
  isHeadlessBrowser,
  normalizeSessionId,
  sanitizeReferrer,
} from '../../../src/lib/tracking/classify';

const base = {
  botId: 'bot-1',
  sourcePage: 'detail',
  navSource: 'external',
  locale: 'en',
} as const;

describe('tracking classification', () => {
  it.each([
    ['board', 'external', 'organic'],
    ['detail', 'board', 'organic'],
    ['detail', 'search', 'organic'],
    ['detail', 'filter', 'organic'],
    ['detail', 'external', 'direct'],
  ] as const)('classifies %s/%s as %s', (sourcePage, navSource, expected) => {
    expect(classifyEntry({ ...base, sourcePage, navSource })).toBe(expected);
  });

  it('removes query, hash and userinfo from referrers', () => {
    expect(sanitizeReferrer('https://user:pass@example.com/path?q=secret#hash')).toBe(
      'https://example.com/path',
    );
    expect(sanitizeReferrer('javascript:alert(1)')).toBeNull();
    expect(sanitizeReferrer(undefined)).toBeNull();
  });

  it('normalizes sessions and detects automated or internal traffic', () => {
    expect(normalizeSessionId('  session-1  ')).toBe('session-1');
    expect(normalizeSessionId('   ')).toBeNull();
    expect(isHeadlessBrowser(true, 'Mozilla/5.0')).toBe(true);
    expect(isHeadlessBrowser(false, 'Mozilla/5.0 HeadlessChrome/120')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0')).toBe(false);
    expect(hasInternalCookie('theme=dark; bothot_internal=1; other=2')).toBe(true);
    expect(hasInternalCookie('bothot_internal=10')).toBe(false);
  });
});
```

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/classify.test.ts`
Expected: FAIL，提示 `classify` 模块不存在。

- [x] **Step 3: 写隐私失败测试**

```ts
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  extractClientIp,
  hashDailyIp,
  hashDedup,
  hashRateLimitIp,
  normalizeIp,
  requireTrackingHashSecret,
} from '../../../src/lib/tracking/privacy';

const secret = 'unit-test-secret-that-is-at-least-32-chars';

describe('tracking privacy', () => {
  it('extracts and normalizes proxy IP headers', () => {
    expect(normalizeIp(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(normalizeIp('not-an-ip')).toBeNull();
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7, 198.51.100.2' });
    expect(extractClientIp(headers)).toBe('203.0.113.7');
    expect(extractClientIp(new Headers())).toBeNull();
  });

  it('requires a sufficiently long hash secret', () => {
    expect(requireTrackingHashSecret(secret)).toBe(secret);
    expect(() => requireTrackingHashSecret('short')).toThrow('TRACKING_HASH_SECRET');
    expect(() => requireTrackingHashSecret(undefined)).toThrow('TRACKING_HASH_SECRET');
  });

  it('uses domain-separated HMAC-SHA256 values', () => {
    const now = new Date('2026-11-25T23:59:59.000Z');
    const expected = (input: string) => createHmac('sha256', secret).update(input).digest('hex');
    expect(hashDailyIp('203.0.113.7', now, secret)).toBe(
      expected(['ip', '2026-11-25', '203.0.113.7'].join('\0')),
    );
    expect(hashRateLimitIp('203.0.113.7', secret)).toBe(expected(['rate', '203.0.113.7'].join('\0')));
    expect(hashDedup('203.0.113.7', ' session-1 ', secret)).toBe(
      expected(['dedup', '203.0.113.7', 'session-1'].join('\0')),
    );
    expect(hashDedup('203.0.113.7', null, secret)).toBe(
      expected(['dedup', '203.0.113.7', ''].join('\0')),
    );
  });

  it('rotates the database IP hash at UTC midnight', () => {
    expect(hashDailyIp('203.0.113.7', new Date('2026-11-25T23:59:59Z'), secret)).not.toBe(
      hashDailyIp('203.0.113.7', new Date('2026-11-26T00:00:00Z'), secret),
    );
    expect(hashRateLimitIp('203.0.113.7', secret)).toBe(
      hashRateLimitIp('203.0.113.7', secret),
    );
  });
});
```

- [x] **Step 4: 运行隐私测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/privacy.test.ts`
Expected: FAIL，提示 `privacy` 模块不存在。

- [x] **Step 5: 写最小类型和纯函数实现**

```ts
// src/lib/tracking/types.ts
import type { UserRole } from '@/generated/prisma/enums';
import type { OutboundTrackPayload } from '@/types/api-contract';

export type EntryType = 'organic' | 'direct';
export type ExclusionReason =
  | 'rate_limited'
  | 'redis_unavailable'
  | 'headless_browser'
  | 'bot_user_agent'
  | 'internal_cookie'
  | 'team_user'
  | 'internal_ip';

export interface TrackingConfig {
  rateLimitPerMinute: number;
  internalIps: string[];
}

export interface OutboundRequestContext {
  ip: string;
  userAgent: string | null;
  cookieHeader: string | null;
  userId: string | null;
  userRole: UserRole | null;
  now?: Date;
}

export interface OutboundTrackingResult {
  recorded: boolean;
  entryType: EntryType;
  isDuplicate: boolean;
  isExcluded: boolean;
  excludeReason: ExclusionReason | null;
}

export interface RawCleanupSummary {
  scanned: number;
  deleted: number;
  skipped: number;
  failed: number;
}

export interface EventCleanupSummary {
  scanned: number;
  deleted: number;
}

export interface OutboundTrackInput {
  payload: OutboundTrackPayload;
  context: OutboundRequestContext;
}
```

```ts
// src/lib/tracking/classify.ts
import type { OutboundTrackPayload } from '@/types/api-contract';
import type { EntryType } from './types';

export function classifyEntry(payload: OutboundTrackPayload): EntryType {
  return payload.sourcePage === 'board' ||
    (payload.sourcePage === 'detail' && payload.navSource !== 'external')
    ? 'organic'
    : 'direct';
}

export function sanitizeReferrer(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export function normalizeSessionId(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

export function isHeadlessBrowser(isWebdriver: boolean | undefined, userAgent: string | null): boolean {
  return isWebdriver === true || /headlesschrome|phantomjs|selenium|puppeteer|playwright/i.test(userAgent ?? '');
}

export function isBotUserAgent(userAgent: string | null): boolean {
  return /bot|crawler|spider|slurp|bingpreview|facebookexternalhit/i.test(userAgent ?? '');
}

export function hasInternalCookie(cookieHeader: string | null): boolean {
  return (cookieHeader ?? '').split(';').some((part) => {
    const [name, value] = part.trim().split('=');
    return name === 'bothot_internal' && value === '1';
  });
}

export function isTeamRole(role: string | null): boolean {
  return role === 'ops' || role === 'reviewer' || role === 'admin';
}
```

```ts
// src/lib/tracking/privacy.ts
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export function normalizeIp(value: string): string | null {
  const ip = value.trim();
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return null;
  try {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

export function extractClientIp(headers: Headers): string | null {
  const realIp = headers.get('x-real-ip');
  if (realIp !== null) return normalizeIp(realIp);
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0];
  return forwarded ? normalizeIp(forwarded) : null;
}

export function requireTrackingHashSecret(secret = process.env.TRACKING_HASH_SECRET): string {
  if (!secret || secret.trim().length < 32) {
    throw new Error('TRACKING_HASH_SECRET must be at least 32 characters');
  }
  return secret;
}

function hmac(secret: string, input: string): string {
  return createHmac('sha256', secret).update(input).digest('hex');
}

export function hashDailyIp(ip: string, now: Date, secret: string): string {
  return hmac(secret, `ip\0${now.toISOString().slice(0, 10)}\0${ip}`);
}

export function hashRateLimitIp(ip: string, secret: string): string {
  return hmac(secret, `rate\0${ip}`);
}

export function hashDedup(ip: string, sessionId: string | null, secret: string): string {
  return hmac(secret, `dedup\0${ip}\0${sessionId ?? ''}`);
}
```

- [x] **Step 6: 运行纯函数测试确认通过**

Run: `pnpm exec vitest run tests/unit/tracking/classify.test.ts tests/unit/tracking/privacy.test.ts`
Expected: PASS。

---

### Task 2: 实现配置加载和 Redis 原子操作

**Files:**
- Create: `src/lib/tracking/config.ts`
- Create: `src/lib/tracking/redis.ts`
- Test: `tests/unit/tracking/config.test.ts`
- Test: `tests/unit/tracking/redis.test.ts`

**Interfaces:**
- Consumes: `TrackingConfig`、`normalizeIp`、`hashRateLimitIp`、`hashDedup`。
- Produces:
  - `TrackingConfigError`
  - `parseTrackingConfig(records: { key: string; value: unknown }[]): TrackingConfig`
  - `loadTrackingConfig(): Promise<TrackingConfig>`
  - `RateLimitDecision = 'allowed' | 'limited' | 'unavailable'`
  - `DedupDecision = 'claimed' | 'duplicate' | 'unavailable'`
  - `checkRateLimit(ipDigest: string, limit: number): Promise<RateLimitDecision>`
  - `claimDedup(botId: string, dedupDigest: string): Promise<DedupDecision>`

- [x] **Step 1: 写配置失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({ systemConfig: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { loadTrackingConfig, parseTrackingConfig, TrackingConfigError } from '../../../src/lib/tracking/config';

describe('tracking config', () => {
  beforeEach(() => vi.resetAllMocks());

  it('uses defaults for missing records', () => {
    expect(parseTrackingConfig([])).toEqual({ rateLimitPerMinute: 30, internalIps: [] });
  });

  it('loads overrides and normalizes internal IPs', async () => {
    database.systemConfig.findMany.mockResolvedValue([
      { key: 'tracking.rate_limit_per_minute', value: 45 },
      { key: 'tracking.internal_ips', value: ['127.0.0.1', '::1', '127.0.0.1'] },
    ]);
    await expect(loadTrackingConfig()).resolves.toEqual({
      rateLimitPerMinute: 45,
      internalIps: ['127.0.0.1', '::1'],
    });
  });

  it.each([
    { key: 'tracking.rate_limit_per_minute', value: 0 },
    { key: 'tracking.rate_limit_per_minute', value: 301 },
    { key: 'tracking.rate_limit_per_minute', value: 1.5 },
    { key: 'tracking.internal_ips', value: '127.0.0.1' },
    { key: 'tracking.internal_ips', value: ['not-an-ip'] },
  ])('rejects malformed configuration instead of widening it', (record) => {
    expect(() => parseTrackingConfig([record])).toThrow(TrackingConfigError);
  });
});
```

- [x] **Step 2: 运行配置测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/config.test.ts`
Expected: FAIL，提示 `config` 模块不存在。

- [x] **Step 3: 写 Redis 失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  getRedis: vi.fn(),
  exec: vi.fn(),
  incr: vi.fn(),
  expire: vi.fn(),
  set: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({ getRedis: boundary.getRedis }));

import { checkRateLimit, claimDedup } from '../../../src/lib/tracking/redis';

function redis() {
  const transaction = {
    incr: boundary.incr,
    expire: boundary.expire,
    exec: boundary.exec,
  };
  boundary.incr.mockReturnValue(transaction);
  boundary.expire.mockReturnValue(transaction);
  return { multi: vi.fn(() => transaction), set: boundary.set };
}

beforeEach(() => {
  vi.resetAllMocks();
  boundary.getRedis.mockReturnValue(redis());
});

describe('tracking redis', () => {
  it('increments and sets expiry atomically only on first use', async () => {
    boundary.exec.mockResolvedValue([1, 1]);
    await expect(checkRateLimit('digest', 30)).resolves.toBe('allowed');
    expect(boundary.incr).toHaveBeenCalledWith('tracking:rl:digest');
    expect(boundary.expire).toHaveBeenCalledWith('tracking:rl:digest', 60, 'NX');
    expect(boundary.exec).toHaveBeenCalledTimes(1);
  });

  it('marks the request limited above the configured threshold', async () => {
    boundary.exec.mockResolvedValue([31, 0]);
    await expect(checkRateLimit('digest', 30)).resolves.toBe('limited');
  });

  it('claims dedup keys with a 24 hour NX expiry', async () => {
    boundary.set.mockResolvedValue('OK');
    await expect(claimDedup('bot-1', 'digest')).resolves.toBe('claimed');
    expect(boundary.set).toHaveBeenCalledWith('ob:bot-1:digest', '1', { nx: true, px: 86_400_000 });
  });

  it('distinguishes duplicates from unavailable Redis', async () => {
    boundary.set.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('network'));
    await expect(claimDedup('bot-1', 'digest')).resolves.toBe('duplicate');
    await expect(claimDedup('bot-1', 'digest')).resolves.toBe('unavailable');
    boundary.getRedis.mockReturnValue(null);
    await expect(checkRateLimit('digest', 30)).resolves.toBe('unavailable');
  });
});
```

- [x] **Step 4: 运行 Redis 测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/redis.test.ts`
Expected: FAIL，提示 `redis` 模块不存在。

- [x] **Step 5: 实现配置和 Redis 边界**

```ts
// src/lib/tracking/config.ts
import { prisma } from '@/lib/db';
import { normalizeIp } from './privacy';
import type { TrackingConfig } from './types';

const RATE_KEY = 'tracking.rate_limit_per_minute';
const INTERNAL_IPS_KEY = 'tracking.internal_ips';

export class TrackingConfigError extends Error {}

export function parseTrackingConfig(records: { key: string; value: unknown }[]): TrackingConfig {
  let rateLimitPerMinute = 30;
  let internalIps: string[] = [];
  for (const record of records) {
    if (record.key === RATE_KEY) {
      if (!Number.isInteger(record.value) || (record.value as number) < 1 || (record.value as number) > 300) {
        throw new TrackingConfigError('Invalid tracking rate limit');
      }
      rateLimitPerMinute = record.value as number;
    }
    if (record.key === INTERNAL_IPS_KEY) {
      if (!Array.isArray(record.value) || record.value.some((value) => typeof value !== 'string')) {
        throw new TrackingConfigError('Invalid internal IP configuration');
      }
      const normalized = record.value.map((value) => normalizeIp(value));
      if (normalized.some((ip): ip is null => ip === null)) {
        throw new TrackingConfigError('Invalid internal IP address');
      }
      internalIps = [...new Set(normalized as string[])];
    }
  }
  return { rateLimitPerMinute, internalIps };
}

export async function loadTrackingConfig(): Promise<TrackingConfig> {
  const records = await prisma.systemConfig.findMany({
    where: { key: { in: [RATE_KEY, INTERNAL_IPS_KEY] } },
    select: { key: true, value: true },
  });
  return parseTrackingConfig(records);
}
```

```ts
// src/lib/tracking/redis.ts
import { getRedis } from '@/lib/redis';

export type RateLimitDecision = 'allowed' | 'limited' | 'unavailable';
export type DedupDecision = 'claimed' | 'duplicate' | 'unavailable';

export async function checkRateLimit(ipDigest: string, limit: number): Promise<RateLimitDecision> {
  const redis = getRedis();
  if (!redis) return 'unavailable';
  try {
    const key = `tracking:rl:${ipDigest}`;
    const [count] = (await redis.multi().incr(key).expire(key, 60, 'NX').exec()) as unknown as [number, 0 | 1];
    return count > limit ? 'limited' : 'allowed';
  } catch {
    return 'unavailable';
  }
}

export async function claimDedup(botId: string, dedupDigest: string): Promise<DedupDecision> {
  const redis = getRedis();
  if (!redis) return 'unavailable';
  try {
    const claimed = await redis.set(`ob:${botId}:${dedupDigest}`, '1', { nx: true, px: 86_400_000 });
    if (claimed === 'OK') return 'claimed';
    if (claimed === null) return 'duplicate';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}
```

- [x] **Step 6: 运行测试确认通过**

Run: `pnpm exec vitest run tests/unit/tracking/config.test.ts tests/unit/tracking/redis.test.ts`
Expected: PASS。

---

### Task 3: 实现出站服务与 Prisma 事务

**Files:**
- Create: `src/lib/tracking/outbound.ts`
- Test: `tests/unit/tracking/outbound.test.ts`

**Interfaces:**
- Consumes: Task 1 纯函数、Task 2 配置/Redis 接口。
- Produces:
  - `BotNotActiveError`
  - `trackOutbound(input: OutboundTrackInput): Promise<OutboundTrackingResult>`

- [x] **Step 1: 写服务失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  loadTrackingConfig: vi.fn(),
  checkRateLimit: vi.fn(),
  claimDedup: vi.fn(),
}));
const database = vi.hoisted(() => ({
  bot: { findUnique: vi.fn() },
  outboundClickEvent: { create: vi.fn() },
  inSiteMetricsDaily: { upsert: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('@/lib/tracking/config', () => ({ loadTrackingConfig: boundary.loadTrackingConfig }));
vi.mock('@/lib/tracking/redis', () => ({ checkRateLimit: boundary.checkRateLimit, claimDedup: boundary.claimDedup }));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { BotNotActiveError, trackOutbound } from '../../../src/lib/tracking/outbound';

const payload = {
  botId: 'bot-1', sourcePage: 'detail', navSource: 'board', locale: 'en', sessionId: ' session-1 ',
} as const;
const context = {
  ip: '203.0.113.7', userAgent: 'Mozilla/5.0', cookieHeader: null, userId: null, userRole: null,
  now: new Date('2026-11-25T12:00:00Z'),
} as const;
const secret = 'unit-test-secret-that-is-at-least-32-chars';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('TRACKING_HASH_SECRET', secret);
  boundary.loadTrackingConfig.mockResolvedValue({ rateLimitPerMinute: 30, internalIps: [] });
  boundary.checkRateLimit.mockResolvedValue('allowed');
  boundary.claimDedup.mockResolvedValue('claimed');
  database.bot.findUnique.mockResolvedValue({ id: 'bot-1', status: 'active' });
  database.outboundClickEvent.create.mockResolvedValue({ id: 'event-1' });
  database.inSiteMetricsDaily.upsert.mockResolvedValue({});
  database.$transaction.mockImplementation(async (operation) => operation(database));
});

describe('trackOutbound', () => {
  it('writes a valid organic event and daily metric in one transaction', async () => {
    await expect(trackOutbound({ payload, context })).resolves.toEqual({
      recorded: true, entryType: 'organic', isDuplicate: false, isExcluded: false, excludeReason: null,
    });
    expect(database.outboundClickEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      botId: 'bot-1', entryType: 'organic', sessionId: 'session-1', isDuplicate: false, isExcluded: false,
    }) });
    expect(database.inSiteMetricsDaily.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ organicOutboundClicks: 1, directOutboundClicks: 0 }),
      update: { organicOutboundClicks: { increment: 1 } },
    }));
  });

  it('records duplicates without incrementing metrics', async () => {
    boundary.claimDedup.mockResolvedValue('duplicate');
    const result = await trackOutbound({ payload, context });
    expect(result).toMatchObject({ isDuplicate: true, isExcluded: false });
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('records Redis outages conservatively without incrementing metrics', async () => {
    boundary.checkRateLimit.mockResolvedValue('unavailable');
    const result = await trackOutbound({ payload, context });
    expect(result).toMatchObject({ isExcluded: true, excludeReason: 'redis_unavailable' });
    expect(boundary.claimDedup).not.toHaveBeenCalled();
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });

  it('applies exclusion precedence before dedup', async () => {
    boundary.checkRateLimit.mockResolvedValue('limited');
    const result = await trackOutbound({ payload, context: { ...context, userAgent: 'Googlebot', userRole: 'admin' } });
    expect(result.excludeReason).toBe('rate_limited');
    expect(boundary.claimDedup).not.toHaveBeenCalled();
  });

  it('rejects missing or inactive bots before writing', async () => {
    database.bot.findUnique.mockResolvedValue({ id: 'bot-1', status: 'archived' });
    await expect(trackOutbound({ payload, context })).rejects.toBeInstanceOf(BotNotActiveError);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('propagates transaction failure so the route can return a sanitized 500', async () => {
    database.inSiteMetricsDaily.upsert.mockRejectedValue(new Error('private database detail'));
    await expect(trackOutbound({ payload, context })).rejects.toThrow('private database detail');
  });
});
```

- [x] **Step 2: 运行服务测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/outbound.test.ts`
Expected: FAIL，提示 `outbound` 模块不存在。

- [x] **Step 3: 实现最小服务编排**

```ts
// src/lib/tracking/outbound.ts
import { prisma } from '@/lib/db';
import {
  classifyEntry,
  hasInternalCookie,
  isBotUserAgent,
  isHeadlessBrowser,
  isTeamRole,
  normalizeSessionId,
  sanitizeReferrer,
} from './classify';
import { loadTrackingConfig } from './config';
import { hashDailyIp, hashDedup, hashRateLimitIp, requireTrackingHashSecret } from './privacy';
import { checkRateLimit, claimDedup } from './redis';
import type { ExclusionReason, OutboundTrackInput, OutboundTrackingResult } from './types';

export class BotNotActiveError extends Error {}

export async function trackOutbound(input: OutboundTrackInput): Promise<OutboundTrackingResult> {
  const { payload, context } = input;
  const now = context.now ?? new Date();
  const secret = requireTrackingHashSecret();
  const config = await loadTrackingConfig();
  const sessionId = normalizeSessionId(payload.sessionId);
  const rateDecision = await checkRateLimit(hashRateLimitIp(context.ip, secret), config.rateLimitPerMinute);
  const bot = await prisma.bot.findUnique({ where: { id: payload.botId }, select: { id: true, status: true } });
  if (!bot || bot.status !== 'active') throw new BotNotActiveError();

  let excludeReason: ExclusionReason | null = null;
  let isDuplicate = false;
  if (rateDecision === 'limited') excludeReason = 'rate_limited';
  else if (rateDecision === 'unavailable') excludeReason = 'redis_unavailable';
  else if (isHeadlessBrowser(payload.isWebdriver, context.userAgent)) excludeReason = 'headless_browser';
  else if (isBotUserAgent(context.userAgent)) excludeReason = 'bot_user_agent';
  else if (hasInternalCookie(context.cookieHeader)) excludeReason = 'internal_cookie';
  else if (isTeamRole(context.userRole)) excludeReason = 'team_user';
  else if (config.internalIps.includes(context.ip)) excludeReason = 'internal_ip';

  if (!excludeReason) {
    const dedup = await claimDedup(payload.botId, hashDedup(context.ip, sessionId, secret));
    if (dedup === 'unavailable') excludeReason = 'redis_unavailable';
    else if (dedup === 'duplicate') isDuplicate = true;
  }

  const entryType = classifyEntry(payload);
  const isExcluded = excludeReason !== null;
  await prisma.$transaction(async (client) => {
    await client.outboundClickEvent.create({
      data: {
        botId: payload.botId,
        userId: context.userId,
        sessionId,
        ipHash: hashDailyIp(context.ip, now, secret),
        entryType,
        sourcePage: payload.sourcePage,
        boardType: payload.boardType ?? null,
        rankPosition: payload.rankPosition ?? null,
        locale: payload.locale,
        referrer: sanitizeReferrer(payload.referrer),
        isDuplicate,
        isExcluded,
        excludeReason,
      },
    });
    if (isExcluded || isDuplicate) return;
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const countField = entryType === 'organic' ? 'organicOutboundClicks' : 'directOutboundClicks';
    await client.inSiteMetricsDaily.upsert({
      where: { botId_date: { botId: payload.botId, date } },
      create: {
        botId: payload.botId,
        date,
        organicOutboundClicks: entryType === 'organic' ? 1 : 0,
        directOutboundClicks: entryType === 'direct' ? 1 : 0,
      },
      update: { [countField]: { increment: 1 } },
    });
  });

  return { recorded: true, entryType, isDuplicate, isExcluded, excludeReason };
}
```

- [x] **Step 4: 运行服务测试确认通过**

Run: `pnpm exec vitest run tests/unit/tracking/outbound.test.ts`
Expected: PASS。

---

### Task 4: 实现公开埋点 Route Handler

**Files:**
- Create: `src/app/api/v1/track/outbound/route.ts`
- Modify: `.env.example`
- Test: `tests/integration/tracking-outbound.test.ts`

**Interfaces:**
- Consumes: `OutboundTrackSchema`、`trackOutbound`、`BotNotActiveError`、`extractClientIp`、`requireTrackingHashSecret`。
- Produces: `POST(request: NextRequest): Promise<NextResponse>`。

- [x] **Step 1: 写路由失败测试**

```ts
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ trackOutbound: vi.fn(), auth: vi.fn(), captureException: vi.fn() }));
vi.mock('@/lib/tracking/outbound', () => ({
  trackOutbound: boundary.trackOutbound,
  BotNotActiveError: class BotNotActiveError extends Error {},
}));
vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));

import { POST } from '../../src/app/api/v1/track/outbound/route';

const payload = { botId: 'bot-1', sourcePage: 'board', navSource: 'board', locale: 'en' };
function request(body: unknown = payload, headers: Record<string, string> = {}) {
  return new NextRequest('http://127.0.0.1:3000/api/v1/track/outbound', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:3000', 'x-real-ip': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000');
  vi.stubEnv('TRACKING_HASH_SECRET', 'unit-test-secret-that-is-at-least-32-chars');
  boundary.auth.mockResolvedValue(null);
  boundary.trackOutbound.mockResolvedValue({ recorded: true, entryType: 'organic', isDuplicate: false, isExcluded: false, excludeReason: null });
});
afterEach(() => vi.unstubAllEnvs());

describe('outbound tracking route', () => {
  it('returns no-store 204 for a valid anonymous request', async () => {
    const response = await POST(request());
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.trackOutbound).toHaveBeenCalledWith(expect.objectContaining({
      payload,
      context: expect.objectContaining({ ip: '203.0.113.7', userId: null, userRole: null }),
    }));
  });

  it.each([
    ['missing origin', request(payload, { origin: '' }), 403],
    ['cross-site fetch', request(payload, { 'sec-fetch-site': 'cross-site' }), 403],
    ['wrong origin', request(payload, { origin: 'https://evil.example' }), 403],
    ['missing IP', request(payload, { 'x-real-ip': '' }), 400],
  ])('rejects %s', async (_name, req, status) => {
    const response = await POST(req as NextRequest);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.trackOutbound).not.toHaveBeenCalled();
  });

  it('returns 400 for invalid JSON', async () => {
    const req = new NextRequest('http://127.0.0.1:3000/api/v1/track/outbound', {
      method: 'POST', headers: { origin: 'http://127.0.0.1:3000', 'x-real-ip': '203.0.113.7' }, body: '{',
    });
    expect((await POST(req)).status).toBe(400);
  });

  it('returns 503 when the hash secret is unavailable', async () => {
    vi.stubEnv('TRACKING_HASH_SECRET', 'short');
    expect((await POST(request())).status).toBe(503);
    expect(boundary.trackOutbound).not.toHaveBeenCalled();
  });

  it('never leaks private service errors', async () => {
    boundary.trackOutbound.mockRejectedValue(new Error('session=private and ip=203.0.113.7'));
    const response = await POST(request());
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Internal server error' });
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('203.0.113.7');
  });
});
```

- [x] **Step 2: 运行路由测试确认失败**

Run: `pnpm exec vitest run tests/integration/tracking-outbound.test.ts`
Expected: FAIL，提示路由不存在。

- [x] **Step 3: 实现路由和空环境占位**

```ts
// src/app/api/v1/track/outbound/route.ts
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { OutboundTrackSchema } from '@/types/api-contract';
import { BotNotActiveError, trackOutbound } from '@/lib/tracking/outbound';
import { extractClientIp, requireTrackingHashSecret } from '@/lib/tracking/privacy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers });
}

function allowedOrigin(request: NextRequest): string | null {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  const parsed = OutboundTrackSchema.safeParse(payload);
  if (!parsed.success) return json({ error: 'Invalid request' }, 400);

  const origin = allowedOrigin(request);
  if (!origin) return json({ error: 'Tracking unavailable' }, 503);
  if (request.headers.get('origin') !== origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ error: 'Forbidden' }, 403);
  }
  const ip = extractClientIp(request.headers);
  if (!ip) return json({ error: 'Invalid request' }, 400);
  try {
    requireTrackingHashSecret();
  } catch {
    return json({ error: 'Tracking unavailable' }, 503);
  }

  try {
    const session = await auth();
    await trackOutbound({
      payload: parsed.data,
      context: {
        ip,
        userAgent: request.headers.get('user-agent'),
        cookieHeader: request.headers.get('cookie'),
        userId: session?.user.id ?? null,
        userRole: session?.user.role ?? null,
        now: new Date(),
      },
    });
    return new NextResponse(null, { status: 204, headers });
  } catch (error) {
    if (error instanceof BotNotActiveError) return json({ error: 'Not found' }, 404);
    Sentry.captureException(new Error('Outbound tracking failed'), { tags: { job: 'outbound-track' } });
    return json({ error: 'Internal server error' }, 500);
  }
}
```

在 `.env.example` 的 Redis 配置后新增：

```dotenv
# Server-only HMAC secret for daily IP hashes and Redis dedup/rate-limit keys.
TRACKING_HASH_SECRET=
```

- [x] **Step 4: 运行路由测试确认通过**

Run: `pnpm exec vitest run tests/integration/tracking-outbound.test.ts`
Expected: PASS。

---

### Task 5: 实现原文与事件清理服务

**Files:**
- Create: `src/lib/tracking/cleanup.ts`
- Test: `tests/unit/tracking/cleanup.test.ts`

**Interfaces:**
- Produces:
  - `subtractUtcCalendarMonths(value: Date, months: number): Date`
  - `cleanupRawObjects(options?: { now?: Date }): Promise<RawCleanupSummary>`
  - `cleanupOutboundEvents(options?: { now?: Date }): Promise<EventCleanupSummary>`

- [x] **Step 1: 写清理失败测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ deleteObject: vi.fn() }));
vi.mock('@/lib/storage', () => ({ getRawStorage: () => ({ delete: boundary.deleteObject }) }));
const database = vi.hoisted(() => ({
  $transaction: vi.fn(), $queryRaw: vi.fn(),
  botVersion: { findMany: vi.fn(), updateMany: vi.fn() },
  outboundClickEvent: { findMany: vi.fn(), deleteMany: vi.fn() },
  inSiteMetricsDaily: { upsert: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ prisma: database }));

import { cleanupOutboundEvents, cleanupRawObjects, subtractUtcCalendarMonths } from '../../../src/lib/tracking/cleanup';

const now = new Date('2026-08-31T12:00:00Z');
beforeEach(() => {
  vi.resetAllMocks();
  database.$transaction.mockImplementation(async (operation) => operation(database));
  database.$queryRaw.mockResolvedValue([]);
  database.botVersion.findMany.mockResolvedValue([]);
  database.outboundClickEvent.findMany.mockResolvedValue([]);
  database.outboundClickEvent.deleteMany.mockResolvedValue({ count: 0 });
  boundary.deleteObject.mockResolvedValue(undefined);
});

describe('tracking cleanup', () => {
  it('subtracts UTC calendar months with end-of-month clamping', () => {
    expect(subtractUtcCalendarMonths(now, 6).toISOString()).toBe('2026-02-28T12:00:00.000Z');
    expect(subtractUtcCalendarMonths(new Date('2024-08-31T00:00:00Z'), 6).toISOString()).toBe('2024-02-29T00:00:00.000Z');
  });

  it('locks before scanning raw candidates', async () => {
    await cleanupRawObjects({ now });
    expect(database.$queryRaw.mock.calls[0][1]).toBe(0x434c4550n);
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(database.botVersion.findMany.mock.invocationCallOrder[0]);
  });

  it('skips ordinary expiry with an open appeal', async () => {
    database.botVersion.findMany.mockResolvedValue([{
      id: 'v1', rawStorageKey: 'raw/bot/v1', fetchedAt: now, appeals: [{ id: 'appeal-1' }],
    }]);
    await expect(cleanupRawObjects({ now })).resolves.toEqual({ scanned: 1, deleted: 0, skipped: 1, failed: 0 });
    expect(boundary.deleteObject).not.toHaveBeenCalled();
  });

  it('deletes storage before clearing metadata and retries failures', async () => {
    database.botVersion.findMany.mockResolvedValue([{
      id: 'v1', rawStorageKey: 'raw/bot/v1', fetchedAt: now, appeals: [],
    }]);
    boundary.deleteObject.mockRejectedValueOnce(new Error('storage down')).mockResolvedValueOnce(undefined);
    database.botVersion.updateMany.mockResolvedValue({ count: 1 });
    await expect(cleanupRawObjects({ now })).resolves.toEqual({ scanned: 1, deleted: 0, skipped: 0, failed: 1 });
    expect(database.botVersion.updateMany).not.toHaveBeenCalled();
    await expect(cleanupRawObjects({ now })).resolves.toEqual({ scanned: 1, deleted: 1, skipped: 0, failed: 0 });
    expect(database.botVersion.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { rawDeletedAt: now, rawStorageKey: null },
    }));
  });

  it('deletes at most 1000 expired events without reaggregation', async () => {
    database.outboundClickEvent.findMany.mockResolvedValue([{ id: 'e1' }, { id: 'e2' }]);
    database.outboundClickEvent.deleteMany.mockResolvedValue({ count: 2 });
    await expect(cleanupOutboundEvents({ now })).resolves.toEqual({ scanned: 2, deleted: 2 });
    expect(database.outboundClickEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { createdAt: { lte: new Date('2026-02-28T12:00:00Z') } }, take: 1000,
    }));
    expect(database.inSiteMetricsDaily.upsert).not.toHaveBeenCalled();
  });
});
```

- [x] **Step 2: 运行清理测试确认失败**

Run: `pnpm exec vitest run tests/unit/tracking/cleanup.test.ts`
Expected: FAIL，提示 `cleanup` 模块不存在。

- [x] **Step 3: 实现清理服务**

```ts
// src/lib/tracking/cleanup.ts
import { prisma } from '@/lib/db';
import { getRawStorage } from '@/lib/storage';
import type { EventCleanupSummary, RawCleanupSummary } from './types';

const RAW_LOCK = 0x434c4550n;
const EVENT_LOCK = 0x434c4556n;
const RAW_BATCH_SIZE = 100;
const EVENT_BATCH_SIZE = 1000;
const DAY_MS = 86_400_000;

export function subtractUtcCalendarMonths(value: Date, months: number): Date {
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    year, month, Math.min(value.getUTCDate(), lastDay),
    value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds(),
  ));
}

export async function cleanupRawObjects(options: { now?: Date } = {}): Promise<RawCleanupSummary> {
  const now = options.now ?? new Date();
  const hardCutoff = new Date(now.getTime() - 180 * DAY_MS);
  const storage = getRawStorage();
  return prisma.$transaction(async (client) => {
    await client.$queryRaw`SELECT pg_advisory_xact_lock(${RAW_LOCK})`;
    const candidates = await client.botVersion.findMany({
      where: {
        rawStorageKey: { not: null }, rawDeletedAt: null,
        OR: [{ rawExpiresAt: { lte: now } }, { fetchedAt: { lte: hardCutoff } }],
      },
      orderBy: { fetchedAt: 'asc' }, take: RAW_BATCH_SIZE,
      select: {
        id: true, rawStorageKey: true, fetchedAt: true,
        appeals: { where: { status: 'open' }, select: { id: true }, take: 1 },
      },
    });
    const summary: RawCleanupSummary = { scanned: candidates.length, deleted: 0, skipped: 0, failed: 0 };
    for (const candidate of candidates) {
      if (!candidate.rawStorageKey) continue;
      const hardExpired = candidate.fetchedAt <= hardCutoff;
      if (!hardExpired && candidate.appeals.length > 0) { summary.skipped += 1; continue; }
      try {
        await storage.delete(candidate.rawStorageKey);
      } catch {
        summary.failed += 1;
        continue;
      }
      const result = await client.botVersion.updateMany({
        where: { id: candidate.id, rawStorageKey: candidate.rawStorageKey, rawDeletedAt: null },
        data: { rawDeletedAt: now, rawStorageKey: null },
      });
      if (result.count === 1) summary.deleted += 1;
    }
    return summary;
  });
}

export async function cleanupOutboundEvents(options: { now?: Date } = {}): Promise<EventCleanupSummary> {
  const now = options.now ?? new Date();
  const cutoff = subtractUtcCalendarMonths(now, 6);
  return prisma.$transaction(async (client) => {
    await client.$queryRaw`SELECT pg_advisory_xact_lock(${EVENT_LOCK})`;
    const rows = await client.outboundClickEvent.findMany({
      where: { createdAt: { lte: cutoff } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: EVENT_BATCH_SIZE,
      select: { id: true },
    });
    if (rows.length === 0) return { scanned: 0, deleted: 0 };
    const result = await client.outboundClickEvent.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    return { scanned: rows.length, deleted: result.count };
  });
}
```

- [x] **Step 4: 运行清理测试确认通过**

Run: `pnpm exec vitest run tests/unit/tracking/cleanup.test.ts`
Expected: PASS。

---

### Task 6: 实现清理 Cron、稳定导出和覆盖率配置

**Files:**
- Create: `src/lib/tracking/index.ts`
- Create: `src/app/api/cron/cleanup-raw/route.ts`
- Create: `src/app/api/cron/cleanup-events/route.ts`
- Modify: `vitest.config.mts`
- Test: `tests/integration/cron-cleanup-raw.test.ts`
- Test: `tests/integration/cron-cleanup-events.test.ts`

**Interfaces:**
- Produces:
  - `trackOutbound`、`cleanupRawObjects`、`cleanupOutboundEvents` 从 `src/lib/tracking/index.ts` 导出。
  - `GET(request: NextRequest): Promise<NextResponse>` 两个清理路由。

- [x] **Step 1: 写 Cron 失败测试**

```ts
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({ cleanupRawObjects: vi.fn(), captureException: vi.fn() }));
vi.mock('@/lib/tracking', () => ({ cleanupRawObjects: boundary.cleanupRawObjects }));
vi.mock('@sentry/nextjs', () => ({ captureException: boundary.captureException }));
import { GET } from '../../src/app/api/cron/cleanup-raw/route';

const now = new Date('2026-11-25T00:00:00Z');
const req = (authorization = 'Bearer cron-test-secret') => new NextRequest(
  'http://localhost:3000/api/cron/cleanup-raw', { headers: { authorization } },
);
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now); vi.stubEnv('CRON_SECRET', 'cron-test-secret');
  boundary.cleanupRawObjects.mockResolvedValue({ scanned: 2, deleted: 1, skipped: 1, failed: 0 });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('cleanup raw cron', () => {
  it('rejects invalid authorization before cleanup', async () => {
    expect((await GET(req('Bearer wrong'))).status).toBe(401);
    expect(boundary.cleanupRawObjects).not.toHaveBeenCalled();
  });
  it('returns a no-store summary', async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ ok: true, scanned: 2, deleted: 1, skipped: 1, failed: 0 });
    expect(boundary.cleanupRawObjects).toHaveBeenCalledWith({ now });
  });
  it('returns sanitized 500 for partial storage failures', async () => {
    boundary.cleanupRawObjects.mockResolvedValue({ scanned: 2, deleted: 0, skipped: 0, failed: 2 });
    const response = await GET(req());
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Raw cleanup failed' });
    expect(JSON.stringify(boundary.captureException.mock.calls)).not.toContain('raw/');
  });
});
```

为 `cleanup-events` 建对应测试，覆盖 401、`{ ok: true, scanned: 2, deleted: 2 }`、异常 500 和 Sentry 仅含 `job = cleanup-events`。

- [x] **Step 2: 运行 Cron 测试确认失败**

Run: `pnpm exec vitest run tests/integration/cron-cleanup-raw.test.ts tests/integration/cron-cleanup-events.test.ts`
Expected: FAIL，提示两个路由不存在。

- [x] **Step 3: 实现导出和 Cron 路由**

```ts
// src/lib/tracking/index.ts
export { trackOutbound, BotNotActiveError } from './outbound';
export { cleanupRawObjects, cleanupOutboundEvents } from './cleanup';
```

两个路由均使用 `runtime = 'nodejs'`、`dynamic = 'force-dynamic'`、`Cache-Control: no-store` 和 `timingSafeEqual` Bearer 校验。`cleanup-raw` 在 `summary.failed > 0` 或服务抛错时返回 `500 { error: 'Raw cleanup failed' }`；`cleanup-events` 在服务抛错时返回 `500 { error: 'Event cleanup failed' }`。Sentry 仅发送固定错误消息、任务标签和失败数量，不发送存储 key、SQL、请求内容或环境变量。

- [x] **Step 4: 将新路由加入覆盖率**

在 `vitest.config.mts` 的 `coverage.include` 增加：

```ts
'src/app/api/v1/track/outbound/route.ts',
'src/app/api/cron/cleanup-raw/route.ts',
'src/app/api/cron/cleanup-events/route.ts',
```

- [x] **Step 5: 运行全部 T-06 定向测试**

Run: `pnpm exec vitest run tests/unit/tracking tests/integration/tracking-outbound.test.ts tests/integration/cron-cleanup-raw.test.ts tests/integration/cron-cleanup-events.test.ts`
Expected: PASS。

---

### Task 7: 全量验证、独立复审和验收闭环

**Files:**
- Modify: `docs/superpowers/specs/2026-11-25-t-06-outbound-tracking-design.md`（仅验收清单）
- Modify: `docs/superpowers/plans/2026-11-25-t-06-outbound-tracking.md`（仅步骤状态）

- [x] **Step 1: 运行类型、Lint、测试、合规和覆盖率**

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm check:compliance
pnpm test:coverage
NEXT_TELEMETRY_DISABLED=1 pnpm build
git diff --check
```

Expected: 全部退出码为 0；`src/lib/tracking/**` 和三个新路由的 lines/functions/statements/branches 均至少 90%。

- [x] **Step 2: 请求最终独立代码复审**

复审范围限定 T-06 新增文件，重点检查：Origin/IP 信任边界、排除优先级、Redis 故障保守计数、事务原子性、HMAC 域分隔、原文删除顺序、open 申诉与 180 天硬上限、6 个日历月边界、批量上限、日志/响应脱敏和受保护文件未被修改。

- [x] **Step 3: 修复最终复审 Critical/Important 问题并重新验证**

每个修复先写失败回归测试，观察正确失败后再改实现；重复运行 Step 1。

- [x] **Step 4: 更新验收清单和计划状态**

逐项核对 D15、D18、D34、D35、D36、D41、US-07 后端范围和覆盖率要求；仅在实际满足后勾选。记录真实存储 provider、平台 Cron 调度和前端 `sendBeacon` 仍属于后续阶段。

- [x] **Step 5: 检查工作树且不提交**

Run: `git status --short`
Expected: 只出现 T-06 允许范围内的改动；不创建提交、不推送、不部署。
