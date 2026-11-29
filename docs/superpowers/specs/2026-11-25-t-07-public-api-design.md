# T-07 公开业务 API 设计

> **状态：** 设计基线已获用户确认，待实现与验证。
>
> **对应需求：** US-01~US-13 的后端 API 部分、D6、D28、D32、D36、D42、D43。
>
> **任务边界：** 实现榜单查询/筛选/搜索、详情 DTO、投票、收藏、投稿、申诉及其个人列表。前端页面、后台审核/结案、真实 OAuth 流程、平台部署和 Cron 调度不在本阶段。

## 1. 目标

1. 为前台提供稳定的公开业务 API，不暴露私有配置原文或 `raw_storage_key`。
2. 榜单只读取 T-05 当天快照，不重新计算分数，不因投票改变排名。
3. 筛选保留原始名次，🔴 Bot 折叠且不占名次。
4. 详情满足 D42：安全动态文案整块降级，摘要翻译状态独立判断。
5. 投票、收藏、投稿、申诉复用现有 RBAC，并通过同源校验、限流和数据库事务控制并发。
6. 新增公共 API 核心逻辑覆盖率不低于 90%。

## 2. 已确认决策

- 将 T-07 拆为三个可独立验收的域：榜单/详情、投票/收藏、投稿/申诉。
- Route Handler 只负责 HTTP、Zod 校验、鉴权和错误映射；业务逻辑放入 `src/lib/public-api/`。
- 扩展受保护的 `src/types/api-contract.ts`，不修改 `prisma/schema.prisma`。
- 榜单缺失当天快照时返回 `503 snapshot_unavailable`，不静默返回旧快照。
- 公共读取使用 Next.js `unstable_cache` 和 `rankings` 缓存标签；用户状态在缓存之外合并。
- 所有 T-07 API 响应设置 `Cache-Control: no-store`，防止 personalized DTO 被共享缓存。
- 搜索和投票限流在 Redis 不可用时返回 `503 service_unavailable`，不静默绕过。
- 投稿每日限制使用 PostgreSQL 事务级 advisory lock；申诉并发和冷却检查同样使用事务级 advisory lock。
- 投票/收藏在同一事务中维护 `InSiteMetricsDaily`，但 Phase 1 不影响排名。
- 申诉作者通过已绑定的 X 身份核验；无法自动核验时返回人工核实指引，不创建开放申诉。
- 不提交 Git、不推送、不部署、不读取真实凭据、不修改系统或网络配置。

## 3. 现有基础

- `src/types/api-contract.ts` 已包含榜单、详情、投稿和申诉基础契约。
- `prisma/schema.prisma` 已包含快照、报告、引用、投票、收藏、投稿、申诉和每日汇总模型。
- T-05 已提供快照生成、日内重算和 `RANKINGS_CACHE_TAG`。
- T-02 已提供 Auth.js Session、`requirePermission` 和用户身份模型。
- `src/app/api/v1/track/outbound/route.ts` 已建立 JSON、Origin、`Sec-Fetch-Site`、脱敏 Sentry 和 `no-store` 模式。
- `src/lib/tracking/privacy.ts` 已提供可信代理 IP 提取和 HMAC 摘要纯函数。
- `SystemConfig` 已支持后台可调参数。

## 4. 模块边界

| 文件 | 职责 |
| --- | --- |
| `src/types/api-contract.ts` | 所有公开请求/响应 DTO、错误码和查询 schema |
| `src/lib/public-api/errors.ts` | 领域错误、HTTP 状态映射和统一错误响应 |
| `src/lib/public-api/http.ts` | JSON 读取、Origin/`Sec-Fetch-Site` 校验、IP 提取和 Sentry 脱敏 |
| `src/lib/public-api/config.ts` | 搜索/投票限流与投稿每日上限配置 |
| `src/lib/public-api/rate-limit.ts` | Redis 原子窗口限流 |
| `src/lib/public-api/locks.ts` | PostgreSQL 事务级 advisory lock |
| `src/lib/public-api/cache.ts` | `unstable_cache` 公共读取与 `rankings` 标签 |
| `src/lib/public-api/localization.ts` | 摘要选择、D42 整块降级、UTC 日期和新上榜判断 |
| `src/lib/public-api/leaderboard.ts` | 榜单快照查询、筛选、搜索、分页和公开 DTO 聚合 |
| `src/lib/public-api/detail.ts` | 详情公开聚合、引用、申诉公开历史 |
| `src/lib/public-api/personalization.ts` | 登录用户投票/收藏状态和申诉作者状态合并 |
| `src/lib/public-api/vote.ts` | 幂等投票/撤销、账号权重和每日汇总事务 |
| `src/lib/public-api/bookmark.ts` | 幂等收藏/取消、每日汇总和个人收藏列表 |
| `src/lib/public-api/submission.ts` | URL 规范化、重复检测、每日并发限制和个人投稿列表 |
| `src/lib/public-api/appeal.ts` | 作者核验、规则校验、并发/冷却和个人申诉列表 |
| `src/lib/public-api/index.ts` | 对外稳定服务入口 |
| `src/app/api/v1/**/route.ts` | 薄 HTTP 适配层 |

纯函数不依赖 Prisma、Next.js 或 Upstash。服务层依赖 Prisma 与明确的输入/输出类型，Route Handler 不直接编写业务查询。

## 5. 端点与契约

### 5.1 端点清单

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/v1/leaderboard` | 公开 | 当天快照榜单、筛选、搜索和分页 |
| GET | `/api/v1/bots/[slug]` | 公开 | 详情 DTO；登录用户附加个人状态 |
| POST | `/api/v1/bots/[slug]/vote` | `vote` | 设置投票状态，幂等 |
| POST | `/api/v1/bots/[slug]/bookmark` | `bookmark` | 设置收藏状态，幂等 |
| GET | `/api/v1/bookmarks` | `bookmark` | 个人收藏倒序列表 |
| POST | `/api/v1/submissions` | `submission.create` | 创建投稿或返回已收录 |
| GET | `/api/v1/submissions` | `submission.create` | 个人投稿列表 |
| POST | `/api/v1/appeals` | `appeal.create` | 创建作者申诉 |
| GET | `/api/v1/appeals` | `appeal.create` | 个人申诉列表 |

### 5.2 统一错误响应

```ts
interface PublicApiErrorResponse {
  error: {
    code:
      | 'invalid_request'
      | 'unauthenticated'
      | 'forbidden'
      | 'not_found'
      | 'conflict'
      | 'not_appealable'
      | 'invalid_rule'
      | 'manual_verification_required'
      | 'rate_limited'
      | 'snapshot_unavailable'
      | 'service_unavailable'
      | 'internal_error';
    message: string;
    details?: {
      cooldownUntil?: string;
      appealId?: string;
    };
  };
}
```

| 状态码 | code | 场景 |
| --- | --- | --- |
| 400 | `invalid_request` | JSON、查询参数或请求 schema 无效 |
| 401 | `unauthenticated` | 未登录或 Session 失效 |
| 403 | `forbidden` | Origin 不允许或权限不足 |
| 404 | `not_found` | Bot 不存在或不可公开 |
| 409 | `conflict` | 已存在开放申诉或申诉冷却中 |
| 422 | `not_appealable` | 当前报告为绿色，不允许申诉 |
| 422 | `invalid_rule` | 请求规则不属于当前报告 |
| 422 | `manual_verification_required` | 作者 Handle 无法通过 X 身份自动核验 |
| 429 | `rate_limited` | 搜索/投票/投稿超限 |
| 503 | `snapshot_unavailable` | 当天快照不存在 |
| 503 | `service_unavailable` | 限流或关键配置不可用 |
| 500 | `internal_error` | 未处理异常 |

错误消息固定且不包含请求体、IP、Session、邮箱、存储 key 或数据库细节。

### 5.3 榜单查询

`LeaderboardQuerySchema` 修正：

- 布尔查询只接受 `true/false/1/0`，不再使用 `z.coerce.boolean()`。
- `connectors` 接受重复参数和逗号分隔，去空、去重，最多 20 个。
- `q` 去除首尾空白，最长 100 字符。
- `category` 最长 64 字符。
- `page >= 1`，`pageSize` 默认 50、最大 50。

响应新增：

```ts
trendingMode: 'closed' | 'simple' | 'formal';
```

`total` 表示过滤后的非 🔴 行数；`hasMore` 只表示非 🔴 行是否还有下一页。`collapsedRedItems` 单独返回最多一页 🔴 行，`onlyLowRisk=true` 时为空。

### 5.4 互动契约

```ts
const VoteRequestSchema = z.object({
  active: z.boolean(),
  navSource: z.enum(['board', 'search', 'filter', 'detail', 'external']).optional(),
});

const BookmarkRequestSchema = z.object({
  active: z.boolean(),
});
```

POST 使用目标状态而不是 toggle，重复请求保持幂等。投票响应返回 `botId`、`active`、`rawUpvotes`；收藏响应返回 `botId`、`active`。

### 5.5 个人列表

- `GET /api/v1/bookmarks?locale=en&page=1&pageSize=50`
- `GET /api/v1/submissions?page=1&pageSize=50`
- `GET /api/v1/appeals?locale=en&page=1&pageSize=50`

个人列表只返回当前登录用户自己的记录，按创建/收藏时间倒序，统一 `items/total/hasMore` 结构。

### 5.6 投稿与申诉契约

- 投稿只接受规范化后的 HTTPS `x.ai/bot/{non-empty}` URL；`www.x.ai` 规范为 `x.ai`，拒绝用户信息、非默认端口、查询和 hash。
- 申诉 `ruleIds` 去重后最多 20 个，必须全部属于当前发布报告的命中规则。
- 申诉响应返回 `id/status/openedAt/dueAt`。

## 6. 榜单读取

### 6.1 快照选择

1. 使用服务端当前 UTC 日期。
2. 查询当天 `SnapshotRevision` 的最新 revision。
3. 当天不存在 revision 时抛出 `SnapshotUnavailableError`。
4. 只读取该 date/revision 的 `RankingsSnapshot`，不调用 T-05 重算接口。

### 6.2 Trending

- 当天 revision 存在 `trending` 行时视为 `formal`。
- 否则存在 `trending_simple` 行时视为 `simple`。
- 两者都不存在时视为 `closed`。
- 请求 `board=trending` 且模式为 `closed` 时返回空榜和 `trendingMode=closed`。
- 请求 `board=trending` 且模式为 `simple` 时读取 `trending_simple` 快照。
- `weeklyGrowthRate` 仅在 formal 模式计算：与 7 天前同 Bot 同榜分数比较，前值为 0 或缺失时返回 `null`。

### 6.3 过滤与搜索

- Bot 必须为 `active`。
- 连接器多选使用 AND。
- `onlyLowRisk` 只保留快照 `safetyLevel=green`。
- `hideInsufficient` 排除快照 `safetyLevel=gray`。
- `hasRoutine` 和 `category` 使用 Bot 当前元数据。
- 搜索使用 PostgreSQL 大小写不敏感包含匹配，字段为名称、中英文摘要、作者 Handle/GitHub、连接器 key/name。
- Phase 1 不引入 `pg_trgm` 或其他数据库扩展。

### 6.4 聚合规则

- 非 🔴 行按快照 `rank` 升序；🔴 行单独按 `displayScore` 降序。
- 引用计数只统计 `github/x`、非自引、非团队引用。
- `rawUpvotes` 统计当前有效投票，不直接信任每日汇总。
- `isNew` 使用 `firstCitedAt` 距快照日期不超过 30 个 UTC 日。
- 中文摘要存在时显示中文；为空回退英文。`summaryZhProofread=false` 时仅标记机器翻译，不改变摘要选择。

### 6.5 缓存

- `getPublicLeaderboard(query)` 使用 `unstable_cache`，key 包含全部公开查询参数。
- 标签包含 `RANKINGS_CACHE_TAG`，`revalidate=300` 秒。
- 登录用户的 `userUpvoted/userBookmarked` 在缓存外查询并合并。
- HTTP 响应统一 `no-store`。

## 7. 详情读取

### 7.1 可见范围

- 只公开 `active` 和 `archived` Bot。
- `pending/rejected/taken_down` 返回 404。
- 必须存在当前发布报告；否则返回 404，不构造虚假安全卡片。
- 详情查询不选择 `BotVersion.rawStorageKey`。

### 7.2 DTO 聚合

- 排名读取当天最新 revision；当天快照缺失时排名返回 `null`，详情仍可浏览。
- `bestHistoricalRank` 为 all-time 快照中的最小非空 rank。
- 安全卡片使用当前发布报告的 `safetyLevel/subTags/auditMode/scannedAt/ruleHits`。
- 中文且 `zhProofread=false` 时，`fallbackToEnglish=true`，所有动态证据统一使用 `evidenceEn`。
- 权限列表来自 `BotConnector.scope`，不包含配置原文。
- 引用只展示 GitHub/X，按 `citedAt` 倒序，最多 50 条。
- 公开申诉历史只包含 `upheld/revised`，按结案时间倒序；`superseded` 不公开。

### 7.3 个性化申诉状态

详情基础缓存之外追加：

```ts
authorVerification: 'verified' | 'manual_required' | 'unauthenticated' | 'not_author';
```

- 已登录且已绑定 X Handle 与 `Bot.authorHandle` 大小写不敏感相等：`verified`。
- 已登录但无匹配 X 身份：`manual_required`。
- 未登录：`unauthenticated`。
- 已绑定 X 但 Handle 不匹配：`not_author`。

`canAppeal` 仅在 `verified`、非绿色、无开放申诉且无冷却时为 `true`。`cooldownUntil` 只按当前用户、当前 Bot 版本和请求规则计算；匿名用户为 `null`。

### 7.4 缓存

- `getPublicBotDetail(slug, locale)` 使用 `unstable_cache`，标签包含 `RANKINGS_CACHE_TAG` 和 `bot:{slug}`。
- `revalidate=300` 秒。
- 用户投票/收藏状态、作者核验、个人冷却在缓存外合并。
- HTTP 响应 `no-store`。

## 8. 投票与收藏

### 8.1 投票

- Bot 必须存在且为 `active`。
- 账号权重取用户所有 `UserIdentity.accountWeight` 的最大值。
- 每个用户/Bot 唯一记录由现有 `(botId,userId)` 唯一约束保证。
- `active=true`：
  - 无记录：创建有效投票。
  - 已有效：只更新来源，不重复计数。
  - 已撤销：恢复有效、刷新权重/来源/时间并增量汇总。
- `active=false`：
  - 无记录或已撤销：幂等成功。
  - 有效：写入 `revokedAt` 并减量汇总。
- 每日汇总使用 UTC 日期；创建/恢复投票 upsert 增量，撤销使用条件 update，避免汇总行缺失时产生负数。
- 原始票数通过有效投票计数返回。
- 投票不调用快照重算，不改变排名。

### 8.2 收藏

- Bot 必须存在且为 `active`。
- 使用现有 `(userId,botId)` 主键 upsert/delete。
- 收藏和取消分别增量/减量每日 `bookmarks`；减量使用条件 update。
- 个人收藏只展示 `active/archived` Bot，按收藏时间倒序。

### 8.3 缓存失效

投票、收藏和个人申诉相关写操作成功后，在 Route Handler 调用 `revalidateRankings()`，确保公共榜单/详情的票数和申诉状态及时更新。

## 9. 投稿

### 9.1 流程

1. Route 校验 JSON 和 `CreateSubmissionSchema`。
2. 服务规范化 URL 并计算 `canonicalKey`。
3. 开启 Prisma 事务。
4. 获取用户+UTC 日 advisory lock。
5. 获取 canonicalKey advisory lock，串行化同一新链接的并发投稿。
6. 再次查询 `Bot.canonicalKey`；存在则返回 `duplicate` 和 `existingBotSlug`，不创建投稿。
7. 统计该用户当天已创建投稿；达到上限返回 429。
8. 创建 `Submission(status=pending)`，`isTeamMember` 由非普通角色推导。
9. 提交事务并返回 `accepted/submissionId`。

### 9.2 配置

- `public_api.submission_daily_limit` 默认 10，范围 1..100。
- 配置缺失使用默认值；存在但非法返回 503。

## 10. 申诉

### 10.1 流程

1. Route 校验 JSON 和 `CreateAppealSchema`。
2. 服务开启事务并获取 Bot advisory lock。
3. 查询可公开 Bot 和当前发布报告。
4. 绿色报告返回 422，不允许申诉。
5. 校验请求规则全部属于当前报告。
6. 查询用户 X 身份并与作者 Handle 比较；不匹配返回 `manual_verification_required`。
7. 查询 Bot 是否存在开放申诉；存在返回 409 和 `appealId`。
8. 查询当前用户、当前 Bot 版本、状态 `upheld` 且规则有交集的已结案申诉。
9. 若结案未满 30 天，返回 409 和 `cooldownUntil`。
10. 创建开放申诉，`openedAt=now`、`dueAt=now+7 个自然日`。
11. 提交事务，不写 `admin_audit_log`。

### 10.2 冷却语义

- 只考虑 `upheld`，即维持原判的申诉。
- `revised` 和 `superseded` 不触发冷却。
- 冷却按 Bot/version/rule 计算；配置哈希变化产生新 version 后自动恢复。
- 截止时间取相关 `resolvedAt + 30 天` 的最大值。

## 11. 安全与隐私

- 所有登录写接口要求 Origin 与允许 origin 完全一致，并拒绝 `Sec-Fetch-Site: cross-site`。
- 所有请求 JSON 和查询参数在边界使用 Zod 校验。
- 不开放 CORS。
- 不在日志、Sentry 或错误响应中记录原始请求体、IP、Session、邮箱或存储 key。
- 公开 DTO 禁止 `rawStorageKey/raw_storage_key`、提示词、`SKILL.md` 和配置原文。
- 搜索/投票 Redis key 只保存 HMAC 摘要，不保存原始 IP。
- 生产环境必须配置 canonical `NEXT_PUBLIC_SITE_URL`；请求 origin 回退仅用于本地/测试。

## 12. 限流

| 接口 | key | 默认值 | Redis 不可用 |
| --- | --- | --- | --- |
| 搜索 | `public:search:{ipDigest}` | 60/分钟 | 503 |
| 投票 | `public:vote:{userId}` | 10/分钟 | 503 |
| 投稿 | PostgreSQL 用户+UTC 日 | 10/天 | 不依赖 Redis |

- 搜索/投票配置键分别为 `public_api.search_rate_per_minute`、`public_api.vote_rate_per_minute`。
- 搜索/投票配置存在但非法时返回 503。
- Redis 窗口使用原子 `INCR` 和首次 `EXPIRE NX`。

## 13. 测试策略

### 13.1 单元测试

- 布尔查询解析、连接器去重、URL 规范化。
- 摘要回退、D42 整块降级、UTC 日期、`isNew`、Trending 模式和增长率。
- 限流配置、advisory lock key、错误映射。
- 申诉冷却、规则校验和作者 Handle 比较纯函数。

### 13.2 服务测试

- 榜单缺失当天快照、过滤保留名次、🔴 分页、搜索字段和个性化合并。
- 详情不读取/返回原始存储 key，D42 和公开申诉历史。
- 投票幂等、撤销、权重取最大值、汇总事务。
- 收藏幂等、列表排序和汇总事务。
- 投稿重复、每日上限、advisory lock 顺序。
- 申诉作者核验、开放申诉冲突、30 天冷却、版本变化恢复。

### 13.3 路由测试

- schema 错误、Origin/`Sec-Fetch-Site`、未登录、权限、限流、统一错误码。
- 所有响应 `no-store`。
- 成功写操作调用 `revalidateRankings()`。
- 序列化响应中不出现 `raw_storage_key`。

### 13.4 门禁

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm test:coverage`
- `pnpm check:compliance`
- `NEXT_TELEMETRY_DISABLED=1 pnpm build`
- `git diff --check`

## 14. 验收核对

- [x] US-01：当天快照、50 条分页、🔴 折叠、失效 Bot 排除、更新时间。
- [x] US-02：新上榜 30 天与空状态。
- [x] US-03：连接器 AND、风险/Routine/分类筛选、保留原始名次。
- [x] US-04：中英文摘要、名称模糊包含、作者和连接器搜索。
- [x] US-06：详情完整 DTO、规则证据、引用、无配置原文。
- [x] US-09：一用户一 Bot 一票、可撤销、原始票数、权重/来源记录、不影响排名。
- [x] US-10：收藏/取消、个人页倒序。
- [x] US-11：仅官方 URL、规范化查重、待审、每日 10 条。
- [x] US-13：X Handle 核验、开放申诉立即可见、双语公开结果、30 天冷却和版本恢复。
- [x] D42：安全动态文案整块降级，摘要机器翻译独立标记。
- [x] D36：搜索 60/分钟、投票 10/分钟、投稿 10/天可配置。
- [x] 所有公开 DTO 不含 `raw_storage_key` 或配置原文。
- [x] 新增核心逻辑覆盖率不低于 90%。

验证记录（2026-11-25）：T-07 定向测试 17 个文件、427 项通过；全仓测试 54 个文件、971 项通过。全局覆盖率为 97.59% statements、94.02% branches、99.72% functions、99.16% lines；`src/lib/public-api` 为 98.31% statements、93.12% branches、100% functions、100% lines。TypeScript、lint、合规检查、生产 build、空白与受保护文件检查全部通过。整体复审发现的 1 个 Important 已按 TDD 修复，三文件定向复审为 APPROVED（Critical 0 / Important 0 / Minor 0）；5 个非阻断 Minor 已记录延期。未创建提交、推送或部署。
