# T-05 Ranking Engine Design｜排序引擎设计

**日期：** 2026-11-24  
**任务：** T-05  
**对应需求：** US-16、US-22；D11–D14、D25–D27、D43  
**实现路径：** 纯函数评分核心 + Prisma 快照仓储

## 1. 目标与边界

构建可复现的 Phase 1 排序引擎，每日生成总榜、新上榜和达到开放条件后的 Trending/简化榜；支持风险升高时只重排当日快照并递增 revision。

本任务不包含：

- 公开榜单 API、首页或详情页（T-07/T-09/T-10）。
- 后台状态变更界面与状态机服务（T-13/T-14）；本任务提供可供这些服务在同一事务内调用的重算函数。
- 分类榜 `category`、Phase 2 综合分、博客/Reddit 计分。
- 数据库迁移、Prisma schema 或 `src/types/api-contract.ts` 修改。
- Vercel Cron 部署配置、真实 provider 调用、真实凭据读取。
- 1 小时防抖；该条在 PRD 中仍为【待评审】，本任务保持同步重算以满足 5 分钟要求。

## 2. 需求依据与现有能力

- PRD §6.2–§6.5：ColdStart、新上榜、名次变化、Trending 与简化榜。
- PRD §11.1.6：日内重算只使用当日快照，不重新取数。
- `prisma/schema.prisma` 已提供 `Bot`、`CitationSignal`、`VerificationReport`、`RankingsSnapshot`、`SnapshotRevision`、`RankingParam`。
- `prisma/seed.ts` 已提供不可变初始参数版本 `v1`。
- 当前仓库没有排序、快照或缓存重验证实现。

## 3. 模块结构

所有业务实现位于 `src/lib/ranking/`：

| 模块 | 职责 |
| --- | --- |
| `types.ts` | 评分输入、参数、快照候选行与结果的 TypeScript 契约 |
| `params.ts` | 校验 `RankingParam.params`，解析快照时间之前最近生效的版本 |
| `time.ts` | UTC 日期、滚动时间窗、衰减天数与日期比较 |
| `score.ts` | 无副作用的作者去重、P95、ColdStart、新榜、Trending 评分与排序 |
| `snapshot.ts` | Prisma 取数、每日快照事务、日内重算事务、revision 与 rank delta |
| `cache.ts` | 数据库提交后的 Next.js 标签重验证 |
| `index.ts` | 对外导出稳定服务接口 |

新增 `src/app/api/cron/daily-snapshot/route.ts`：

- `runtime = 'nodejs'`、`dynamic = 'force-dynamic'`。
- 使用 `Authorization: Bearer ${CRON_SECRET}` 和 `node:crypto.timingSafeEqual` 鉴权。
- 所有响应 `Cache-Control: no-store`。
- 成功返回快照日期、revision、榜单和行数，不返回数据库错误细节。
- 失败记录脱敏 Sentry 事件并返回 `500`。

## 4. 数据契约

### 4.1 参数

沿用种子版本 `v1`：

- `weights.w_github = 0.45`
- `weights.w_x = 0.35`
- `weights.w_blog_reddit = 0.20`（Phase 1 不参与计分）
- `channel_cap = 1.0`
- `safety_multipliers.green/yellow = 1.0`、`gray = 0.8`
- `display_denominator_phase1 = 0.8`
- `small_sample_min_bots = 20`
- `new_board_window_days = 30`
- `rank_delta_days = 7`、`rank_delta_hidden_days = 7`
- `trending.decay_g = 1.8`
- `trending.min_unique_citers_7d = 3`
- `trending.open_after_days = 14`
- `trending.open_min_bots_7d = 10`
- `trending.simple_min_unique_citers = 1`

解析规则：选择 `effectiveFrom <= snapshotAt` 的最新版本；同一时间按 version 降序。参数缺失或校验失败时失败关闭，不回退到代码内默认值。

### 4.2 可用 Bot 与引用

- Bot 必须 `status = active`，且存在 `status = published`、`isCurrent = true` 的当前报告。
- 活跃 Bot 缺少当前报告属于数据不变量错误，整次快照失败，不静默漏排。
- 引用只使用 `sourceType ∈ {github, x}`、`isSelfCitation = false`、`isTeamCitation = false`、`citedAt <= snapshotAt`。
- 作者 Handle 统一转小写；同一渠道内同一作者只计一次。
- 自引判断沿用入库时写入的标记；排序层不重新读取作者元数据。
- `rawMeta`、配置原文和 `raw_storage_key` 不进入排序取数或快照。

### 4.3 输出行

每个榜单候选行包含：

- `snapshotDate`、`revision`、`boardType`、`categoryKey = '_all'`、`botId`。
- `score`：用于排序的安全系数调整后的热度分。
- `displayScore`：`min(100, round(100 * score / 0.8))`；仅用于展示，不影响排序。
- `rank`：非 🔴 行从 1 连续编号；🔴 为 `null`。
- `safetyLevel`：快照生成时的档位。
- `rankDelta7d`：`previousRank - currentRank`；缺失基准或当前为 🔴 时为 `null`。
- `newCitations7d`：当前 7 天窗口内合格引用记录数，不是去重作者数。
- `paramsVersion`。

🔴 行保留其热度分供折叠分组排序，但不参与名次，也不获得安全加分。⚪ 只在计算 `score` 时乘 0.8。

## 5. 评分算法

### 5.1 ColdStart 与总榜

对每个渠道 `s`：

1. 统计 Bot 的合格去重作者数 `N_s`。
2. 在所有 `N_s > 0` 的活跃 Bot 中计算 `ln(1 + N_s)` 的 P95。
3. 样本 Bot 数少于 20 时，用该渠道最大值代替 P95；达到 20 后使用 nearest-rank P95：排序后索引 `ceil(0.95 * n) - 1`。
4. `Ĉ_s = min(1, ln(1 + N_s) / P95_s)`；没有样本或 `N_s = 0` 时贡献为 0。
5. `rawScore = w_github * Ĉ_github + w_x * Ĉ_x`。
6. `score = rawScore * safetyMultiplier`。

总榜包含全部合格活跃 Bot，包括零引用 Bot。排序：

1. `score` 降序；
2. 最近一次合格引用时间降序；
3. `collectedAt` 升序；
4. `botId` 按 UTF-16 code unit 升序，不依赖运行环境 locale，保证完全确定性。

🔴 不参与连续名次；其余行依次编号。

### 5.2 新上榜

- 每日事务将 Bot 的 `firstCitedAt` 校准为现有值与所有合格引用最早时间的较小值；仅每日快照执行，日内重算不读引用。
- 入选窗口：`firstCitedAt ∈ [snapshotAt - 30 days, snapshotAt]`。
- 使用与总榜相同的 ColdStart 分、安全系数、排序和 🔴 规则。
- 一个 Bot 可同时进入总榜和新上榜。

### 5.3 名次变化

- 比较目标是 7 个 UTC 日历日前、该日最大 revision 的同一榜单。
- `rankDelta7d = previousRank - currentRank`，正数表示上升。
- 首个每日快照日计为第 1 天；第 1–7 天不写名次差，即 `launchDate + 7 days`（第 8 天）起计算。
- 7 天前不在榜、无快照或任一侧为 🔴 时写 `null`。
- `isNew` 与 `weeklyGrowthRate` 由 T-07 根据快照和业务日期计算，本任务不修改 API 契约。

### 5.4 Trending 与简化榜

时间窗口：

- 当前 7 天：`[snapshotAt - 7 days, snapshotAt]`。
- 前 7 天：`[snapshotAt - 14 days, snapshotAt - 7 days)`，避免边界重复。

每条合格引用：

- `ageDays = max(0, (snapshotAt - citedAt) / 86_400_000)`。
- `decay = (2 / (ageDays + 2)) ^ G`。

渠道分：

- 正式：`w_s * ln(1 + Σ decay)`。
- 简化：`w_s * ln(1 + n_s)`，`n_s` 为当前窗口去重作者数，不做衰减。
- 总分乘安全系数；入榜阈值按“渠道 + 作者”去重对总数判断，避免跨平台同名合并。

开放与切换：

1. 首个每日快照日作为上线日。
2. `snapshotDate < launchDate + 14 days` 时不生成 Trending 行。
3. 第 15 个日历日起，如果当前 7 天至少 10 个 Bot 有合格新增引用，生成正式 `trending`；否则生成 `trending_simple`。
4. 正式榜入榜需至少 3 个新增去重作者；简化榜需至少 1 个。
5. 正式模式首次激活后，将 `system_configs['ranking.trending_formal_enabled']` 持久化为 `true`，后续只生成正式榜，不回退；即使激活当日无人达到入榜阈值、正式榜为空，也不丢失模式。已有历史正式 `trending` 行仍作为兼容回退依据。

周涨跌幅不在本任务写入快照，因为现有 schema 没有对应字段；T-07 可从历史快照的原始 `score` 计算。

## 6. 每日快照事务

`generateDailySnapshot({ now })`：

1. 将 `now` 规范为 UTC 日期；Cron 仅在 00:00 UTC 调用，测试可注入其他时间验证窗口。
2. 开启 Prisma 交互式事务，并在任何快照读取前获取 PostgreSQL 事务级 advisory lock（固定 key `0x424f5448`）。
3. 若当日 `revision = 0` 的修订记录已存在，返回已有快照摘要，不重复写入；仅当数据库存在待处理缓存失效标记时才补刷缓存。
4. 解析参数版本；查询活跃 Bot、当前报告和合格引用。
5. 校准 `firstCitedAt`，计算所有榜单候选行与 7 天名次差。
6. 创建 `snapshot_revisions(snapshotDate, 0, daily)`。
7. 批量创建 `rankings_snapshot`；任一失败整笔回滚。
8. 在同一事务内将 `system_configs['ranking.cache_invalidation_pending']` 写为本次新建快照的唯一 token。
9. 提交后读取待处理 token，重验证 `rankings` 标签，并仅在该 token 未被新任务替换时清除；新建空快照也必须刷新。

每日与日内事务读取快照前获取同一个 PostgreSQL 事务级 advisory lock，避免每日生成与状态变更交叉读取。缓存刷新发生提交后；若刷新失败，token 保留，后续幂等读取也会补刷。条件清除不会误删并发新任务写入的 token。现有主键继续保证 revision 冲突时失败关闭，不覆盖；Cron 重试遇到已提交的每日快照时按幂等成功处理。

## 7. 日内重算事务

提供：

- `recalculateSnapshotInTransaction(tx, input)`：在调用方已开启的事务内重算，并防御性获取共享 advisory lock。
- `withRankingSnapshotLock(operation)`：供未来状态机服务先加锁，再在同一事务内完成状态写入与重算；包装器提交后补刷待处理缓存。
- `recalculateSnapshotForBot(input)`：通过 `withRankingSnapshotLock` 执行独立事务。

输入：`botId`、`triggerType ∈ {archived, taken_down, escalated}`、非空 `triggeredBy`、`now`。`triggeredBy` 在任何数据库读取前去除首尾空白并校验，禁止缺省或空白操作者；独立包装器还在开启事务和获取 advisory lock 前校验。

规则：

1. 在同一事务内先获取与每日生成相同的 advisory lock；若当日没有每日快照，返回 `recalculated: false`，不阻塞首次快照前的状态下线操作。
2. 读取当日最大 revision 及其全部榜单行作为唯一基准；不查询 `citation_signals`，不切换到最新参数版本。需要重算展示分时，只按基准行的 `paramsVersion` 读取同一版本参数。
3. 当日快照存在时，即使 Bot 不在快照行中，也先校验 Bot 存在、状态和当前报告与触发类型一致；无效触发不得返回成功。`escalated` 仅允许活跃 Bot，且在实际受影响行上校验风险档位不降低，禁止借升级入口执行 red → gray 等风险降低。
4. `archived`/`taken_down`：从所有榜单移除该 Bot。
5. 升至 🔴：保留该 Bot 行和当前分数，`rank = null`。
6. 升至 ⚪：若基准档位尚非 gray，则 `score *= 0.8`；已经 gray 时视为无有效变化。
7. 其他 Bot 保持基准分数与档位；日内同分按基准 rank 升序、再按 botId 的 UTF-16 code unit 升序重新编号，避免重新查询引用时间或依赖 locale。
8. 重算所有受影响榜单行的 `rankDelta7d`，仍比较 7 天前最终 revision。
9. 新 revision 为当日最大 revision + 1；快照行、修订记录和待处理缓存 token 同事务写入。
10. 只有实际产生新修订才留下待处理 token；无变化重算不新增 token，但仍会补刷此前失败而遗留的 token。

风险降低、恢复和新上榜不调用日内重算，留待次日快照。

## 8. 缓存与告警

- 定义统一标签 `rankings`；后续榜单 API 和详情页查询必须使用该标签。
- 每日新建快照或日内实际生成新 revision 时，在数据库事务内写入 `ranking.cache_invalidation_pending` token；提交后才调用 `revalidateTag('rankings', { expire: 0 })`，不向数据库事务内传 Next.js 缓存对象。
- 刷新成功后按 token 条件清除标记；刷新失败保留标记，后续幂等读取或无变化重算仍会补刷。普通幂等读取与无变化重算在没有遗留 token 时不调用。
- Cron 鉴权失败返回 `401`；快照失败返回脱敏 `500`。
- Sentry 只接收新建的脱敏错误和 `job = daily-snapshot` 标签，不附加 SQL、参数、环境变量或原始数据库异常。

## 9. 测试策略

严格 TDD，先观察预期失败，再写最小实现。

纯函数测试：

- 作者大小写、同作者去重、自引/团队引用排除。
- P95 样本数 19/20、nearest-rank、渠道封顶、零引用。
- green/yellow/gray/red 安全系数与连续名次。
- 同分 tie-break 四项规则。
- 新榜 30 天边界与 `firstCitedAt` 校准。
- 7 天名次差、前 7 天抑制、缺失基准。
- Trending 衰减边界、当前/前窗口不重叠、正式/简化阈值。
- 第 14/15 天开放、正式榜切换后不回退。

仓储与事务测试：

- 参数版本选择与缺失失败。
- 每日幂等、修订记录与快照同事务、失败回滚、空快照缓存失效、advisory lock 调用顺序。
- 正式模式空榜持久化与后续不回退、参数安全不变量失败关闭。
- 日内不查询引用、移除/折叠/降权、重排名次、revision 冲突、共享 advisory lock、拒绝非活跃或风险降低的 `escalated`。
- 外层 lock-first 包装器保证先加锁再写状态；空白 `triggeredBy` 在任何读取前失败。
- 每日与日内提交后缓存失败均保留 token，后续幂等重试补刷并条件清除；并发新 token 不被旧刷新误删。
- 快照前状态下线返回 `recalculated: false`。

Cron 集成测试：

- 缺失/错误 secret 返回 `401`。
- 成功返回 `no-store` 和快照摘要。
- 失败返回脱敏 `500`，Sentry 不接收原始异常。
- 缓存重验证只在成功后调用。

覆盖率：`src/lib/ranking/**` 和每日 Cron 路由纳入现有 V8 覆盖率配置，四项指标均 ≥90%。

## 10. 验收清单

- [x] D11：安全只惩罚/过滤，green/yellow 不加分，red 不占名次。
- [x] D12/D13：同作者去重、对数归一化、渠道封顶。
- [x] D14：最近 30 天新上榜。
- [x] D25：少于 20 个样本用最大值，达到 20 自动切 P95。
- [x] D26：前 7 天不显示变化，之后比较 7 天前最终 revision。
- [x] D27：G=1.8、正式/简化阈值、开放条件和正式榜不回退。
- [x] D43：风险升高同步重算、只重排不取数、revision +1、写修订记录。
- [x] US-22：每日快照、参数版本、失败告警、提交后刷新缓存。
- [x] US-16：第 15 天开放、自动切换、空榜由 T-07 展示。

## 11. 环境与授权边界

实现与验证只修改项目内文件，运行本地 Vitest、TypeScript、ESLint、合规扫描和 Next.js 构建。不安装全局软件、不启动服务、不修改 Windows/网络配置、不迁移数据库、不调用外部 API、不读取真实凭据、不提交/推送/部署。
