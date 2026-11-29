# T-06 出站埋点与保留期清理设计

> **状态：** 已实现并通过全量门禁与最终独立复审，代码验收关闭；真实 provider、平台 Cron 调度和前端 sendBeacon 接入仍属于后续阶段。
>
> **对应需求：** US-07（后端部分）、D15、D18、D34、D35、D36、D41。
>
> **任务边界：** 只实现服务端埋点、去重/限流、排除规则、每日汇总和清理任务；前端按钮、真实存储 provider、平台 Cron 调度和后台配置 UI 不在本阶段。

## 1. 目标

1. 提供 `POST /api/v1/track/outbound`，记录自然出站与直链出站。
2. 同一 IP + Session 对同一 Bot 在 24 小时内只计一次有效出站。
3. 排除爬虫、无头浏览器、团队角色、内部 IP 和内部标记 Cookie 流量。
4. 每日汇总与原始事件在同一事务写入，原始事件保留 6 个月后清理。
5. 按 `rawExpiresAt` 和 180 天硬上限清理私有原文，尊重进行中申诉的普通延期。
6. 所有新增核心逻辑覆盖率至少 90%，失败不泄露请求内容、IP、Session 或存储 key。

## 2. 已确认决策

- Redis 不可用时采用**保守计数**：事件仍可写入，但标记 `isExcluded = true`、`excludeReason = redis_unavailable`，不增加每日指标。
- 使用现有 Prisma 模型，不修改 `prisma/schema.prisma` 或 `src/types/api-contract.ts`。
- 事件与每日汇总同事务提交，清理任务不重新聚合，避免重试造成重复计数。
- 新增一个服务端秘密配置 `TRACKING_HASH_SECRET`，仅在 `.env.example` 写入空占位项。
- 原文清理通过 `RawObjectStorage` 接口执行；真实 R2/Supabase provider 仍是后续部署前置条件。

## 3. 现有基础

- `OutboundTrackSchema` 已定义请求字段，见 `src/types/api-contract.ts`。
- `OutboundClickEvent` 已包含入口类型、重复/排除状态、IP 哈希和 Session 字段。
- `InSiteMetricsDaily` 已包含 organic/direct 出站计数字段。
- `BotVersion` 已包含 `rawStorageKey`、`rawExpiresAt`、`rawDeletedAt`。
- `Appeal.status = open` 可识别进行中申诉。
- `getRedis()` 已提供 Upstash 客户端，未配置时返回 `null`。
- `getRawStorage()` 已提供 `put/get/delete` 抽象。
- 现有 Cron 已提供 Bearer 鉴权、`Cache-Control: no-store` 和脱敏 Sentry 模式。

## 4. 模块边界

| 文件 | 职责 |
| --- | --- |
| `src/lib/tracking/types.ts` | 入口类型、排除原因、请求上下文、处理结果和清理结果契约 |
| `src/lib/tracking/classify.ts` | 自然/直链判定、referrer 清洗、UA/内部 Cookie 判定 |
| `src/lib/tracking/privacy.ts` | IP 提取、每日 IP HMAC、Redis 去重/限流 HMAC |
| `src/lib/tracking/config.ts` | 读取并校验 `SystemConfig` 中的限流和内部 IP 配置 |
| `src/lib/tracking/redis.ts` | 原子限流、24h NX 去重、Redis 不可用判定 |
| `src/lib/tracking/outbound.ts` | 事件处理编排、排除优先级、事件与每日汇总事务 |
| `src/lib/tracking/cleanup.ts` | 原文与事件清理、advisory lock、分批和重试语义 |
| `src/app/api/v1/track/outbound/route.ts` | JSON/Origin 校验、调用服务、统一响应 |
| `src/app/api/cron/cleanup-raw/route.ts` | 原文清理 Cron 鉴权、执行和脱敏响应 |
| `src/app/api/cron/cleanup-events/route.ts` | 事件清理 Cron 鉴权、执行和脱敏响应 |

对外稳定入口由 `src/lib/tracking/index.ts` 导出。纯函数不依赖 Prisma、Next.js 或 Upstash。

## 5. 请求契约

### 5.1 端点

`POST /api/v1/track/outbound`

请求体沿用 `OutboundTrackSchema`：

- `botId`
- `sourcePage: board | detail`
- `boardType?`
- `rankPosition?`
- `navSource: board | search | filter | external`
- `locale`
- `sessionId?`
- `referrer?`
- `isWebdriver?`

服务端额外从请求上下文推导：

- `userId`：来自 Auth.js Session；匿名请求为 `null`。
- `ipHash`：服务端根据可信代理头和每日盐值生成。
- `entryType`：根据 `sourcePage/navSource` 生成。
- `isDuplicate/isExcluded/excludeReason`：服务端生成，不接受客户端传入。

### 5.2 入口判定

```text
sourcePage = board                         -> organic
sourcePage = detail 且 navSource ∈ {board, search, filter} -> organic
其余                                          -> direct
```

`navSource` 是客户端提供的会话来源，不是安全边界；本阶段只做基本校验、限流和机器人排除，不声称可防止主动伪造指标。

### 5.3 响应

| 情况 | 状态码 | 响应 |
| --- | --- | --- |
| 已记录有效、重复或排除事件 | `204` | 空响应 |
| JSON/schema/IP 无效 | `400` | `{ error: 'Invalid request' }` |
| Origin 不允许 | `403` | `{ error: 'Forbidden' }` |
| Bot 不存在或不是 active | `404` | `{ error: 'Not found' }` |
| 哈希秘密未配置或过短 | `503` | `{ error: 'Tracking unavailable' }` |
| 数据库或未处理异常 | `500` | `{ error: 'Internal server error' }` |

所有响应设置 `Cache-Control: no-store`。前端使用 `sendBeacon` 时不等待响应，埋点失败不阻塞跳转。

## 6. 处理流程

1. 校验 JSON 和 `OutboundTrackSchema`。
2. 校验 `Origin` 与 `NEXT_PUBLIC_SITE_URL` 的 origin 一致；未配置站点 URL 时使用请求 URL origin。缺失或跨站 Origin 返回 `403`。
3. 从 `x-real-ip` 或 `x-forwarded-for` 第一项提取 IP；不接受自定义客户端 IP 头。缺失 IP 返回 `400`。
4. 校验 `TRACKING_HASH_SECRET` 至少 32 个字符；缺失或过短返回 `503`，不记录无盐哈希。
5. 读取限流和内部 IP 配置，执行每 IP 每分钟限流。
6. 查询 Bot 和当前登录用户；Bot 不存在或不是 active 返回 `404`。
7. 按固定优先级判定排除原因。
8. 对未排除流量执行 24h NX 去重。
9. 在同一 Prisma 事务中写入事件；仅有效事件增量更新每日汇总。

### 6.1 排除优先级

1. `rate_limited`
2. `redis_unavailable`
3. `headless_browser`
4. `bot_user_agent`
5. `internal_cookie`
6. `team_user`
7. `internal_ip`

先到先返回。重复事件不是排除事件：`isDuplicate = true`、`isExcluded = false`、不增加每日汇总。

### 6.2 限流与去重

- 限流配置键：`tracking.rate_limit_per_minute`，默认 `30`，允许范围 `1..300`。
- 限流 Redis key：`tracking:rl:{ipDigest}`，TTL 60 秒；使用 Redis 事务原子执行 `INCR` 和首次 `EXPIRE`。
- 去重 Redis key：`ob:{botId}:{dedupDigest}`，TTL 24 小时；使用随机 token 作为 value，执行 `SET key {token} NX PX 86400000`。
- 只有返回 `OK` 的请求是首次有效点击，并持有该 token 的去重 claim。
- 仅当 Prisma 事务回调明确失败且未完成时，通过原子 Lua 比较并删除：仅当 key 仍等于本次 token 才释放，避免误删其他请求的 claim。
- 事务回调完成后，若提交或回执传输失败，数据库结果视为不确定；此时不释放 claim。成功提交同样不释放。
- 对结果不确定的失败保留 claim 可能使后续重试在剩余 TTL 内被判为重复，但可避免“数据库已提交、Redis claim 已释放”导致的重复计数。
- 补偿为 best-effort；Redis 客户端构造、连接或 `eval` 失败均不得覆盖原数据库错误，并接受该 claim 在剩余 TTL 内影响重试的残余风险。
- Redis 不可用时不跳过去重继续计数，而是写入 `redis_unavailable` 排除事件。

### 6.3 配置

- `tracking.internal_ips`：字符串数组，默认 `[]`，Phase 1 只做规范化后的精确匹配。
- 配置缺失时使用默认值；配置存在但格式非法时请求失败，不静默放宽限流或内部排除。
- 内部 Cookie 固定为 `bothot_internal=1`；后续后台布局负责设置，本阶段只校验。
- 团队角色为 `ops/reviewer/admin`；普通 `user` 和匿名流量不因角色排除。

### 6.4 每日汇总

- 日期使用服务端当前 UTC 日期。
- 有效 organic 事件增量 `organicOutboundClicks`，有效 direct 事件增量 `directOutboundClicks`。
- 事件创建与 `InSiteMetricsDaily` upsert 在同一事务；任一失败全部回滚。
- 重复、限流、Redis 故障和其他排除事件只保留明细，不增量汇总。

## 7. 隐私与安全

### 7.1 哈希

使用 HMAC-SHA256 和 `TRACKING_HASH_SECRET`，输入使用 NUL 分隔并做域分隔：

```text
ipHash    = HMAC(secret, "ip\0{utcDate}\0{ip}")
ipDigest  = HMAC(secret, "rate\0{ip}")
dedupDigest = HMAC(secret, "dedup\0{ip}\0{sessionIdOrEmpty}")
```

- 数据库只保存 `ipHash`，每天变化。
- Redis key 只保存摘要，不保存原始 IP 或 Session。
- `sessionId` 去除首尾空白，空值按 `null` 处理；拒绝 Cookie 分析时由前端传 `null`。
- 不在日志、Sentry 标签或 API 响应中附加原始请求体、IP、Session、referrer 或存储 key。

### 7.2 referrer

- 只接受可解析的 HTTP(S) URL。
- 保存 `origin + pathname`，删除 query、hash 和用户信息。
- 无法解析时保存 `null`，不因此拒绝事件。

### 7.3 Origin 与 CSRF

- 要求 `Origin` 存在且与允许 origin 完全一致。
- 若存在 `Sec-Fetch-Site: cross-site`，直接拒绝。
- 不开放跨域 CORS，不通过 URL 参数接收 IP 或 Session。

### 7.4 部署信任边界

- 生产环境必须配置 canonical `NEXT_PUBLIC_SITE_URL`；请求 URL origin 回退仅用于未配置该变量的本地/测试场景。
- `x-real-ip` 与 `x-forwarded-for` 只可由可信平台/代理覆盖或清洗；直接暴露应用且保留客户端任意传入的这些头，会使限流、去重和内部 IP 排除可被伪造。
- 上述代理清洗与 canonical origin 属于部署前置条件，本阶段不修改平台配置，也不声称已在真实基础设施验证。

## 8. 清理任务

### 8.1 共同规则

- 两个 Cron 都使用 `runtime = nodejs`、`dynamic = force-dynamic`。
- 使用 `Authorization: Bearer ${CRON_SECRET}` 和 `timingSafeEqual` 鉴权。
- 所有响应 `Cache-Control: no-store`。
- 分别使用 PostgreSQL transaction-scoped advisory lock，避免同一任务重叠。
- 单次处理固定批量，避免长事务和无限循环；剩余记录等待下次 Cron。
- 失败返回脱敏 `500`，并发送不含 key/IP/请求内容的 Sentry 事件。

### 8.2 原文清理 `/api/cron/cleanup-raw`

候选条件：

```text
rawStorageKey != null
rawDeletedAt == null
且满足：
  rawExpiresAt <= now
  或 fetchedAt <= now - 180 个 UTC 日
```

处理顺序：

1. 若命中 180 天硬上限，直接进入删除。
2. 否则若存在 `status = open` 的申诉，跳过本次普通到期删除。
3. 调用 `RawObjectStorage.delete(rawStorageKey)`。
4. 仅在删除成功后更新 `rawDeletedAt = now`、`rawStorageKey = null`。
5. 删除失败保留原字段，下一轮重试；存储删除需保持幂等语义。

普通 `rawExpiresAt` 由后续审核/申诉流程负责设置：报告发布后 30 天、拒绝后 7 天、申诉结案时更新。本阶段不推导这些时间，避免与状态机职责重复。

真实 R2/Supabase provider 未接入前，清理逻辑只能针对当前存储抽象验证，不能据此宣称生产对象已删除。

### 8.3 事件清理 `/api/cron/cleanup-events`

- 截止时间：`now` 往前推 6 个 UTC 日历月，不使用固定 180 天。
- 删除 `createdAt <= cutoff` 的 `OutboundClickEvent`。
- 按主键分批查询和删除，单批最多 1000 条。
- 每日汇总已在事件写入时生成，清理不再聚合。
- 返回扫描/删除数量，不返回任何事件字段。

## 9. 错误与可观测性

- 埋点路由对未处理异常返回通用 `500`，可发送仅含 `job = outbound-track` 的脱敏 Sentry 事件。
- 清理路由对部分失败继续处理其余候选，最终返回 `500` 和通用错误；Sentry 只记录任务名与失败数量。
- 不记录原始数据库异常消息、SQL、环境变量、请求体或存储 key。
- Redis 不可用是预期的保守降级，不发送 Sentry；数据库/存储异常才告警。

## 10. 测试策略

严格 TDD，先写失败测试再实现。

### 纯函数

- board/detail 与四种 `navSource` 的入口判定。
- referrer 去 query/hash/用户信息及非法 URL。
- 每日 IP 哈希变化、Redis 摘要跨日稳定、域分隔和秘密缺失。
- UA、webdriver、内部 Cookie、团队角色、内部 IP 排除。
- 6 个日历月截止时间与 180 天硬上限。

### 埋点服务与路由

- schema、Origin、Sec-Fetch-Site、IP、Bot 状态和秘密长度校验。
- 30/min 默认限流、配置覆盖和原子 Redis 调用参数。
- 24h NX 去重、重复事件不增量。
- Redis 不可用记录 `redis_unavailable` 且不增量。
- 排除优先级和 `excludeReason`。
- 有效事件与每日汇总同事务；任一失败回滚。
- 事务回调明确失败时按 token 补偿 claim，重试后仅计一次；回调完成后的提交/回执失败保留 claim，优先避免重复计数。
- 不同 claim 使用不同随机 token；释放旧 token 不得删除替代 claim；补偿时的 Redis 客户端或 `eval` 异常不覆盖原数据库错误。
- 不得释放重复、排除或已成功提交的 claim。
- 匿名/登录用户、Session 为空和直链事件。
- 所有响应 `no-store`，错误响应不泄露敏感内容。

### 清理

- 普通到期、open 申诉跳过、180 天硬上限。
- 存储删除失败不更新元数据，下一轮可重试。
- 存储删除成功后才清空 key。
- 事件 6 个月边界、分批删除、汇总不重复。
- advisory lock 获取顺序和部分失败结果。
- Cron 鉴权、成功、失败和脱敏 Sentry。

### 覆盖率

`vitest.config.mts` 增加新路由覆盖，`src/lib/tracking/**` 和两个清理路由的 lines/functions/statements/branches 均至少 90%。

## 11. 文件所有权与授权边界

允许修改：

- `src/lib/tracking/**`
- `src/app/api/v1/track/**`
- `src/app/api/cron/cleanup-*`
- `tests/unit/tracking/**`
- `tests/integration/tracking-outbound.test.ts`
- `tests/integration/cron-cleanup-*.test.ts`
- `vitest.config.mts`
- `.env.example`（仅新增空配置项和说明）

不修改：

- `prisma/schema.prisma`
- `src/types/api-contract.ts`
- `AGENTS.md`、`ARCHITECTURE.md`、`STATE_MACHINES.md`

不执行：

- 数据库迁移、真实外部 API、真实凭据读取、全局安装、Windows/网络配置修改、提交、推送、部署。

## 12. 验收清单

- [x] D15：自然/直链口径、24h 去重和团队/爬虫排除完成。
- [x] D18：服务端独立埋点端点完成，不引入中转跳转。
- [x] D34：原文按到期时间删除，open 申诉延期，180 天硬上限生效。
- [x] D35：原始事件保留 6 个日历月，每日汇总长期保留。
- [x] D36：每 IP 每分钟 30 次默认限流且可由 `SystemConfig` 调整。
- [x] D41：使用私有存储抽象和统一 key 清理，失败可重试；真实 provider 另行接入。
- [x] US-07 后端：事件记录完成；前端按钮与 sendBeacon 由 T-10 接入。
- [x] 新增核心逻辑覆盖率至少 90%，全量测试、类型、Lint、合规和构建通过。

验证记录（2026-11-25）：37 个测试文件、544 项测试全部通过；全量覆盖率 statements 97.09%、branches 93.85%、functions 99.6%、lines 98.78%，其中 `lib/tracking` 为 98.29% / 96.89% / 100% / 98.68%；`pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`NEXT_TELEMETRY_DISABLED=1 pnpm build`、`git diff --check` 均通过。最终独立复审无 Critical、Important 或 Minor 问题。
