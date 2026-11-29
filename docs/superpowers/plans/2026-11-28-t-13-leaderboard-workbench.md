# T-13 榜单改版：审计工作台（B 方案骨架 + A 方案 Hero 编辑层）

> **状态：** 方向已确认（2026-11-28 会话：用户选定“以预览 B 的信息架构为骨架，吸收 A 的 Hero 编辑层”）。本文档为实施计划；**契约增量尚未批准**，见 §3，批准前不得修改 `src/types/api-contract.ts`。
>
> **预览参照：** `public/design-preview/audit.html`（融合版已实现）与 `index.html`；数据脚本 `.data/design-preview-build/build.mjs`（快照 2026-11-28 rev 0，161 条真实条目）。
>
> **对应需求：** 榜单 UX 改版（T-09 的后续迭代）；US-01~US-16 相关 AC 复核；不改排名/审计逻辑。

## 1. 目标

1. 修复 P0：榜单每一行提供详情页入口（卡片标题、名次、摘要均可点击进入 `/bots/[slug]`）。
2. 修复 P0：移动端首屏可见榜单内容（当前首张卡片在 y≈965）。
3. 首屏建立数据信任：审计快照眉题、一句话结论、真实四档占比条与图例、快照统计（B 的深色 Hero）。
4. 建立分类浏览入口：A 的面包屑 + 分类 chips 融合进深色 Hero（含计数），与现有 `category` 查询参数联动。
5. 榜单主体改为对齐表格（B）：名次 / Bot（作者、摘要、分类 chip）/ 审计结果（徽章 + 档位原因或命中规则名）/ 引用（GitHub、X 两行）/ 展示分 / 动作（直连 x.ai + 查看审计报告）。
6. 高风险区保持独立表格：名次列显示“不计名次”，审计列显示真实命中规则（数据来自现有 report ruleHits，前端只展示映射后的规则 ID + i18n 规则名，不展示检测关键词）。
7. 筛选面板收进折叠层；连接器筛选在快照内计数为 0 时置灰并说明原因，不再呈现“死筛选”。
8. Trending 关闭态、空态、错误态、旧数据提示全部保留现有语义，仅按新视觉重排。

## 2. 非目标

- 详情页改版（另行立项）。
- 排名公式、快照机制、审计规则、后台任何变更。
- OG 图、sitemap、JSON-LD 结构变化（`SoftwareApplication` 无评分等红线不变）。
- 引入组件库或新依赖；不引入深色模式切换（Hero 固定深色为版面语言）。

## 3. 契约增量（⚠️ 需用户批准后方可实施）

`src/types/api-contract.ts` 为只读共享区（AGENTS.md §4），以下增量沿 T-09 先例（当时经用户确认扩展 `redPage` 等字段）：

1. `LeaderboardItemDTO` 增加：
   - `authorHandle: string | null`（行内“作者 @handle”，来自 `bots.author_handle`）；
   - `category: { key: string; name: string } | null`（行内分类 chip，名称按请求 locale 取 `nameEn/nameZh`，中文空回退英文）。
   - 理由：行级作者/分类是预览已验证的信息密度来源；逐行调详情 API 属 N+1，不可行。
2. `LeaderboardResponseDTO` 增加：
   - `levelTotals: { green: number; yellow: number; gray: number; red: number }`（应用筛选后各档总数，含不计名次的 🔴）。
   - 理由：Hero 占比条、图例百分比、审计结果透镜计数都需档位总数；前端只能看到当前页 50 行，无法自行汇总 8168 行。
3. `PublicFiltersDTO` 的 `connectors` / `categories` 项增加 `count: number`（收录总数，含高风险）。
   - 理由：分类 chips 计数、连接器“0 结果置灰”都需要服务端计数；`getPublicFilters` 已用 `unstable_cache`，增量成本低。

**查询参数增量（可选，建议本轮一并批准）：** `LeaderboardQuerySchema` 增加 `safetyLevel: z.enum(['green','yellow','gray','red']).optional()`。理由：预览的“审计结果透镜”中，🟢 可映射现有 `onlyLowRisk`、“隐藏信息不足”可映射 `hideInsufficient`，但 🟡/⚪/🔴 单档过滤无服务端支持，客户端过滤当前页会得到错误总数。若不批准，则透镜仅提供“全部 / 仅低风险 / 隐藏信息不足”三档（复用现有参数），预览中的单档透镜降级为红组入口。

- 服务实现（`src/lib/public-api/leaderboard.ts`、`filters.ts`）：`leaderboardSelect` 增加 `bot.authorHandle` 与分类 join；`levelTotals` 用现有 where 条件做 `groupBy(safetyLevel)` 计数；filters count 用同一 `unstable_cache` 窗口。
- 先写 Vitest 失败测试：levelTotals 与筛选联动（onlyLowRisk/hideInsufficient/category/q）、filters count 边界、新 DTO 序列化；Core 服务保持 ≥90% 覆盖率。

## 4. 前端改动（Agent-FE 领地）

### 4.1 设计 tokens（`src/app/globals.css`）

- 新增：`--surface-dark`（#0b1220）、`--surface-dark-2`、`--ink-dark`（#e7eef7）、`--ink-dark-muted`（#9fb2c8）、行分隔线、表格 hover 背景。
- 风险四色沿用现有 `--color-risk-*`；徽章组件不动（红线 §2.2 已满足：图标+文字）。
- 保持 `prefers-reduced-motion` 与 focus-visible 规则不变。

### 4.2 组件（`src/components/public/leaderboard/`）

| 组件 | 改动 |
| --- | --- |
| `board-page.tsx` | 服务器端渲染 Hero 骨架（面包屑、眉题、标题、副标题、占比条、图例、统计、分类 chips），数据来自初始 DTO 的 `levelTotals` 与 filters `count`；`generateBoardMetadata` 不变 |
| 新 `board-hero.tsx` | Hero 展示组件（server-safe，无 hooks）；chips 渲染为 `Link` 到 `?category=key`（保留 noindex 语义与 canonical 规则不变） |
| `board-view.tsx` | 重组：Hero（服务器传入）→ 吸顶工具栏 → 表格主体 → 高风险区 → 快照脚注；删除原 `<h1>`/`BoardTabs` 重复标题结构；保留全部现有数据流（useBoardData、个性化、popstate、防抖、stale 提示） |
| `board-tabs.tsx` | 并入工具栏段控件（保留 `aria-current` 与路由行为） |
| 新 `board-toolbar.tsx` | 榜单段控件 + 审计结果透镜 + 分类段控件 + 计数；吸顶（top 对齐 header 高度） |
| `board-controls.tsx` | 重构为折叠筛选面板：搜索框保留在工具栏，连接器/分类/例行流程/低风险等收进面板；连接器 `count===0` 时 `disabled` + 原因文案 |
| `bot-card.tsx` → `bot-row.tsx` | 表格行渲染：名称/名次/摘要为详情链接（`next/link`），显示作者、分类 chip、NEW、机器翻译标记、徽章、引用两行、展示分、直连安装按钮（沿用 `sendOutboundBeacon`）、投票/收藏按钮保留 |
| `red-group.tsx` | 独立表格变体：名次列“不计名次”，审计列显示 `ruleHits` 映射规则名（现有 `auditRules.*` i18n） |
| `risk-badge.tsx` | 不变（四档徽章文案与图标受红线保护） |
| `board-states.tsx` | 空态/错误态按新视觉重排，语义不变 |

行内“为什么是这个档位”逻辑：`ruleHits` 非空显示规则 ID + 名称（多条并列）；为空显示该档公开定义（复用方法论页四档文案）。规则名走现有 `messages/*.json` 的 `auditRules`，不新增敏感内容。

### 4.3 文案（`messages/en.json`、`messages/zh.json`）

- 新增 `boardWorkbench` 命名空间：hero 眉题/标题模板、占比图例、透镜标签、“不计名次”、分类浏览、连接器置灰原因、查看审计报告等。
- 标题模板必须保持“陈述事实”语气（如 “8,168 个 Grok Bot，48 个被标记为高风险。”），禁止担保性措辞（`pnpm check:compliance` 把关）。
- 删除不再使用的旧 key 前先核对 E2E 与单测引用。

### 4.4 移动端

- 断点 ≤760px：Hero 统计改两列网格；表格隐藏引用/展示分列（信息保留在详情页），审计结果列保持可见；工具栏换行；chips 横向换行；吸顶仅保留头部。
- 验收：390×844 首屏内可见 ≥1 条榜单行；`document.scrollWidth === innerWidth`。

## 5. 交互与数据流（不变量）

- 搜索/筛选/翻页继续走 `/api/v1/leaderboard`，URL 协议不变（`q/connectors/category/onlyLowRisk/hideInsufficient/hasRoutine/page/redPage`）。
- 登录个性化、红组追加分页、竞态保护、失败回滚全部沿用现有实现，不重写状态机。
- 官方安装链接继续 `<a href="https://x.ai/bot/..." target="_blank" rel="noopener">` + `sendBeacon`，失败不阻塞跳转（红线 §2.4）。
- 高风险 Bot 不产生名次、默认折叠、不计入 `total`（红线 §2.6 与 D43 语义不变）。
- 搜索/筛选页 noindex 与 canonical 规则不变（T-12 规格 §4）。

## 6. 测试与验收

1. 单测（先写失败用例）：`levelTotals` 服务聚合、filters count、DTO 增量序列化、tie 标记纯函数（同分并列显示 `=`）、透镜参数映射。
2. E2E（Chromium）：双语 Hero 渲染与语言切换、chips 分类跳转、行内详情链接存在、红组规则名展示、连接器置灰、移动端宽度无横向溢出、徽章四档图标+文字、安装直连与 beacon。
3. 全量门禁：`pnpm typecheck && pnpm lint && pnpm test && pnpm check:compliance && pnpm test:e2e && pnpm build`。
4. AC 核对：US-01~US-16 中与榜单相关的逐条复核记录进 PR 描述。

## 7. 实施顺序

1. 契约增量批准 → Core 服务与测试（leaderboard/filters）。
2. tokens 与 Hero/工具栏组件。
3. 表格行与红组改造 + 文案。
4. 移动端与状态重排。
5. E2E 与门禁；清理 `public/design-preview/`（确认后删除或归档，避免原型进入生产镜像）。

## 8. 明确不修改

`prisma/schema.prisma`、`AGENTS.md`、`ARCHITECTURE.md`、`STATE_MACHINES.md`、`src/lib/ranking/**`、`src/lib/audit/**`、`src/lib/adapters/**`、后台目录、真实 `.env`。
