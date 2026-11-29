# T-08 至 T-12 前台架构设计

> **状态：** 用户已确认推荐架构与授权边界，进入设计自审和实施计划阶段。
>
> **对应需求：** T-08、T-09、T-10、T-11、T-12；US-01~US-16；D7、D9、D11、D14、D18、D26、D32、D36、D42、D43。
>
> **实施顺序：** T-08 公共壳层 → T-09 榜单 → T-10 详情 → T-11 投稿/申诉/个人中心 → T-12 SEO/方法论/Trending。

## 1. 目标与边界

1. 完成 BotHot Phase 1 的双语前台主链，所有公开页面使用 `/{locale}` 前缀。
2. 公开页面保持 SSR/ISR 能力，登录态不得迫使共享布局动态化。
3. 榜单、详情和互动严格复用 T-07 的领域服务与 DTO，不重新实现排名或审计逻辑。
4. 严格满足 D42 安全文案整块降级、D18 官方地址直连和 `sendBeacon` 不阻塞跳转。
5. 投稿草稿跨登录保留；申诉展示作者核验、开放申诉和冷却状态；`/me` 提供完整个人入口。
6. 补齐双语 OG、方法论/法律页、sitemap、robots、JSON-LD 和 Trending 状态。
7. 不修改 Prisma schema，不引入新的全局依赖，不提交、推送、部署或修改系统/网络配置。

本阶段不实现：后台审核 UI、真实 OAuth 自动化、附件文件上传、Cookie 同意管理、Phase 2 数据源、Embedding 或排名算法变更。

## 2. 已确认架构决策

- **公共 SSR/ISR + 客户端登录水合**：共享布局不调用 `auth()`；公开服务以 `userId: null` 生成初始 DTO；客户端通过 Auth.js Session 和现有 API 补齐个人状态。
- **HTTP 边界统一**：筛选、搜索、翻页、互动和个人数据由浏览器调用 `/api/v1/**`，保留 Origin、限流、RBAC 和 `no-store`。
- **受保护契约仅增量扩展**：扩展 `src/types/api-contract.ts`，新增必要的 `src/lib/public-api/**` 服务与 `/api/v1/**` 路由。
- **账户删除采用软删除和 PII 清理**：普通用户可自助删除；员工角色禁止自助删除；不硬删用户行，保留去标识化审核引用。
- **规则文案静态国际化**：规则 ID、名称和公开描述来自 i18n；不把检测关键词、正则或私有配置放入前台。
- **SEO 与个人页分离**：公开榜单、详情、方法论和法律页可索引；搜索/筛选、投稿、申诉和 `/me` 为 `noindex`。
- **无新增 Cookie 同意弹窗**：当前不引入广告或分析 Cookie；法律页如实说明 Auth.js、语言偏好和第三方 OAuth 的行为，发布前仍由产品/法务确认。

## 3. 渲染与数据流

```text
请求 /{locale}/...
  ├─ LocaleLayout：locale、messages、UTC、Header、Footer、SessionProvider（不读 auth）
  ├─ 公开 Server Page：调用 T-07 服务，userId=null，生成初始 HTML/Metadata
  └─ Client Island：useSession + /api/v1/**
       ├─ 登录后重新读取榜单/详情，仅合并 userUpvoted/userBookmarked/appeal 状态
       ├─ 筛选/搜索/分页始终走 HTTP API
       └─ 写操作走同源 API；失败回滚乐观状态并显示可重试错误
```

- `export const revalidate = 300` 用于总榜、新榜、Trending 和详情页；服务层继续使用 `unstable_cache` 与 `rankings` 标签。
- 所有 `/api/v1/**` 响应保持 `Cache-Control: no-store`。
- 客户端水合只替换公开 DTO 中的个人字段，不修改 `rank`、`displayScore`、`safetyLevel` 或排序。
- 日期和时间统一由服务端输出 ISO/UTC 日期，客户端只做确定性的 locale 格式化，不依赖运行环境的本地时区。
- API 故障时客户端保留最后一次成功响应并显示“数据可能已过期”；首次加载失败显示错误和重试按钮，不伪造空榜。

## 4. 路由与页面

| 路由 | 渲染 | 索引 | 数据来源 |
| --- | --- | --- | --- |
| `/`、`/en/`、`/zh/` | 根路径按 Accept-Language 跳转，爬虫回退 `/en/` | 是 | 总榜初始 DTO |
| `/{locale}` | Server Page + Client Board | 是 | `getLeaderboard({ userId: null })` |
| `/{locale}/new` | Server Page + Client Board | 是 | `board=new` |
| `/{locale}/trending` | Server Page + Client Board | 是 | `board=trending`，按 `trendingMode` 展示 |
| `/{locale}/bots/[slug]` | Server Page + Client Detail | active/archived ≤30 天是，其余 noindex | `getBotDetail({ userId: null })` |
| `/{locale}/submit` | Client Form | noindex | 投稿 API |
| `/{locale}/appeal/[slug]` | Client Form + 公开详情 | noindex | 详情 API + 申诉 API |
| `/{locale}/me` | Client Account Center | noindex | `/api/v1/me`、收藏、投稿、申诉 API |
| `/{locale}/methodology` | Server Content | 是 | i18n + PRD §5/§6 |
| `/{locale}/privacy` | Server Content | 是 | 当前真实数据处理行为 |
| `/{locale}/terms` | Server Content | 是 | 当前产品规则 |
| `/{locale}/disclaimer` | Server Content | 是 | PRD §5.1/§14.2 |
| `/{locale}/contact` | Server Content | 是 | `NEXT_PUBLIC_CONTACT_EMAIL` |

- 带 `q`、`connectors`、`category`、`onlyLowRisk`、`hideInsufficient`、`hasRoutine` 或非第一页查询参数的榜单页面设置 `robots.noindex`；canonical 始终指向对应语言的未筛选、第一页榜单。
- 详情页 archived 超过 30 个 UTC 日时设置 `robots.noindex`，页面仍可访问并隐藏安装按钮。
- 根路径继续使用现有 next-intl middleware；不新增第二套 locale 重写。

## 5. T-08 公共壳层

### 5.1 LocaleLayout

`src/app/[locale]/layout.tsx`：

- 校验 locale，调用 `setRequestLocale(locale)`。
- 使用 `getMessages({ locale })` 显式传入 `NextIntlClientProviderServer` 的 `locale`、`messages` 和 `timeZone="UTC"`。
-  `<html lang={locale}>` 和 `<body>` 保持不变。
- 在 Provider 内挂载 `SiteHeader`、`SiteFooter`、`LoginDialog`、`InAppBrowserNotice`。
- 外层使用 Auth.js `SessionProvider`；不在服务器布局读取 Session。

### 5.2 Header 与登录

- Logo、总榜/新榜/Trending、全局搜索框、EN/中文、登录/头像入口。
- 语言切换使用 next-intl 的 `usePathname` 与本地化 `useRouter`，保留当前路径和查询参数，不保留跨站 `callbackUrl`。
- 登录弹窗通过 `getProviders()` 获取实际可用 Provider，仅显示已配置的 GitHub/X。
- `callbackUrl` 只接受以 `/${locale}/` 开头的站内相对路径；拒绝协议 URL、`//` 和反斜杠路径。
- 登录弹窗关闭后恢复焦点；Escape 关闭；遮罩点击关闭；提交中禁用重复操作。
- 站内浏览器检测仅使用 User-Agent 启发式（微信、QQ、微博等）。命中时显示“请在外部浏览器打开”和复制当前 URL；不伪装成官方登录页，也不自动跳转未知 scheme。

### 5.3 Footer 与可访问性

- 每页展示独立免责声明、方法论、隐私、条款、独立声明和联系入口。
- 免责声明保留现有中英文否定表述；不使用 Grok 官方 Logo 或官方品牌配色。
- 所有交互元素支持键盘、可见焦点和可读标签；风险徽章始终包含图标与文字。
- 颜色不是唯一状态信号；加载、错误、空状态、成功和警告均有文字。

## 6. T-09 榜单

### 6.1 契约增量

`LeaderboardQuerySchema` 新增：

```ts
redPage: z.coerce.number().int().min(1).default(1),
```

`LeaderboardResponseDTO` 新增：

```ts
collapsedRedTotal: number;
collapsedRedHasMore: boolean;
collapsedRedPage: number;
```

语义：

- `total` 仍是过滤后的非 🔴 行数；`hasMore` 仍只描述非 🔴 分页。
- `collapsedRedTotal` 是应用相同搜索/筛选后、未分页的 🔴 行数。
- `collapsedRedItems` 返回 `redPage` 对应的一页；`pageSize` 同时控制两组的页大小。
- `onlyLowRisk=true` 时三个红组字段为 `0/false/redPage`，数组为空。
- 🔴 行继续 `rank=null`，不参与有名次分组。

### 6.2 服务与 Route Handler

- `src/lib/public-api/leaderboard.ts` 在现有 `readPublicLeaderboard` 中先形成 `nonRed`/`red`，分别分页。
- `src/app/api/v1/leaderboard/route.ts` 解析并传递 `redPage`；搜索限流逻辑不变。
- 高风险“再显示 N 条”请求携带当前榜单的全部筛选参数、当前非红页和递增 `redPage`，保证筛选上下文一致。
- 新增 `GET /api/v1/filters?locale=en|zh`，返回公开连接器和分类。

```ts
interface PublicFiltersDTO {
  connectors: { key: string; name: string; icon: string }[];
  categories: { key: string; name: string }[];
}
```

- `src/lib/public-api/filters.ts` 使用 `unstable_cache`，key 含 locale，`revalidate=300`，标签包含 `rankings`。
- 连接器按 key 升序；分类按 key 升序；分类名称按请求 locale 选择 `nameEn/nameZh`，中文为空时回退英文。

### 6.3 组件与交互

- `BoardView` 接收初始公开 DTO；挂载后若 Session 已登录，重新请求 API 并只合并个人字段。
- 初始无筛选页面由 Server Component 直接调用服务；一旦存在搜索/筛选/翻页参数，浏览器统一走 API，避免绕过搜索限流。
- 筛选 URL 使用稳定参数：`board`、`connectors`（重复参数）、`category`、`onlyLowRisk`、`hideInsufficient`、`hasRoutine`、`q`、`page`、`redPage`。
- 搜索输入防抖 300ms；空搜索不发送；输入期间保留上次结果；请求竞态使用递增 request id，只接受最后一次响应。
- Bot 卡片展示名次、7 日变化、NEW、名称、摘要、连接器、徽章、副标签、GitHub/X 引用、投票数和直接安装按钮。
- 摘要机翻标记独立于安全卡 D42；Bot 名称不翻译。
- 红组标题显示 `collapsedRedTotal`，默认展示第一页，展开更多逐页追加；不生成名次。
- 状态包括骨架、空结果、首次错误、可重试错误、旧数据警告、筛选无结果和 Trending 关闭。
- 投票/收藏未登录时打开登录弹窗；登录后使用目标状态 API，失败回滚。

## 7. T-10 详情决策页

### 7.1 数据与可见性

- Server Component 调用 `getBotDetail({ slug, locale, userId: null })`。
- `active` 显示安装按钮；`archived` 隐藏安装按钮并展示归档日期；超过 30 天仅影响 SEO，不影响访问。
- 客户端登录后重新读取详情，只更新 `userUpvoted/userBookmarked` 和 `appeals` 个人字段。

### 7.2 D42 与摘要

- `safetyCard.fallbackToEnglish=true` 时：
  - 中文页顶部显示“中文版校对中”；
  - 证据、权限说明等动态说明整体使用 DTO 已选择的英文；
  - 徽章、区块标题、静态字段标签仍为中文；
  - 不逐条混合中英文证据。
- 规则名称使用静态中文名称，规则后的动态证据遵循整块降级。
- `isSummaryMachineTranslated=true` 时摘要旁显示“机器翻译”；该标记与 `zhProofread` 完全独立。
- 未知 `ruleId` 显示原 ID 和“规则详情暂缺”，不推测规则含义。

### 7.3 规则元数据

`messages/en.json` 与 `messages/zh.json` 增加 `auditRules`，覆盖 PRD §5.3 的 R-01~R-05、G-01~G-04、Y-01~Y-06。每条仅包含公开 `name` 和 `description`，不包含关键词、正则、白名单或私有规则实现。

### 7.4 直接安装与埋点

`InstallLink`：

- 渲染普通 `<a href={officialUrl} target="_blank" rel="noopener">`，URL 必须直接指向 `https://x.ai/bot/...`，不使用站内中转。
- 点击时调用 `navigator.sendBeacon('/api/v1/track/outbound', Blob)`；不 `await`、不 `preventDefault`、不调用 `fetch` 阻塞跳转。
- payload 使用现有 `OutboundTrackPayload`：`botId`、`sourcePage`、`boardType`、`rankPosition`、`navSource`、`locale`，可选会话/来源信息。
- beacon 不可用或失败只记录客户端调试状态，不弹出阻断错误，不改变导航。
- archived Bot 不渲染安装链接。

### 7.5 详情内容

- 标题、作者、分类、各榜名次、最佳历史名次、摘要和引用统计。
- 安装、投票、收藏、分享；分享使用 Web Share API，不支持时复制当前 URL。
- 安全卡、证据、权限、审计方式、扫描时间、方法论入口、范围声明和申诉入口。
- 高风险 Bot 默认显示醒目警告，证据区默认展开；其他档位可折叠。
- 引用列表展示来源、作者、日期和“人工收录”标签，外部链接使用 `noopener`。
- 申诉状态覆盖 `unauthenticated`、`not_author`、`manual_required`、`verified`、开放申诉和冷却截止日期。

## 8. T-11 投稿、申诉与个人中心

### 8.1 投稿草稿

- `SubmissionForm` 字段：官方 URL、可选理由（≤200）、最多 5 个引用 URL。
- 草稿 key 固定为 `bothot:submission-draft:v1`，使用 `sessionStorage`，仅当前标签页可见。
- 输入变化即保存；页面挂载时恢复；成功提交后删除；用户主动清空时删除。
- 草稿不保存 Session、令牌、邮箱或任何认证信息。
- 未登录点击提交时先打开登录弹窗，`callbackUrl` 指向同语言 `/submit`；登录返回后继续恢复草稿。
- 客户端校验与服务端 `CreateSubmissionSchema` 一致；服务端仍是最终权威。

### 8.2 申诉

- 路由使用 Bot slug；先读取公开详情，再根据 `safetyCard.ruleHits` 提供可选规则。
- 未登录打开登录弹窗并返回当前申诉页；非作者/需人工核验时展示对应说明，不伪造可提交状态。
- 字段复用 `CreateAppealSchema`：`botId`、`ruleIds`、`reason`（10~2000）、可选邮箱、最多 5 个附件 URL。
- 开放申诉展示 ID、 openedAt 和 dueAt；冷却展示 `cooldownUntil`；提交成功后展示申诉 ID 和 7 日处理期限。
- 已登录用户身份变化时，在新身份渲染提交前清空规则选择、理由、联系邮箱、附件 URL 与全部校验状态；过期详情/提交响应不得覆盖当前身份的状态。同一账号的普通失败仍保留输入。
- 不实现文件上传，不把附件 URL 写入公开 DTO 或日志。

### 8.3 `/me` 契约

```ts
const MeQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

interface MeDTO {
  user: { id: string; role: 'user' | 'ops' | 'reviewer' | 'admin'; locale: string; createdAt: string };
  identities: { provider: 'x' | 'github'; handle: string; linkedAt: string }[];
  upvotes: {
    items: {
      botId: string;
      slug: string;
      name: string;
      summary: string;
      isSummaryMachineTranslated: boolean;
      safetyLevel: SafetyLevel;
      rank: number | null;
      votedAt: string;
    }[];
    total: number;
    hasMore: boolean;
  };
}
```

- `GET /api/v1/me` 使用当前 Session 和 `requirePermission('vote')`，只返回本人数据。
- 收藏、投稿、个人申诉分别复用现有 GET API，不在 `/me` 响应中重复返回。
- `src/lib/public-api/account.ts` 提供 `getMe({ userId, query })`。
- `/me` 展示头像/角色、已关联 X/GitHub、投票、收藏、投稿和申诉页签；身份绑定复用现有 `/api/auth/link/[provider]`。
- 员工角色可以看到同一页面，但账户删除区显示“请联系管理员处理”。

### 8.4 账户删除契约与语义

```ts
const DeleteAccountSchema = z.object({
  confirmation: z.literal('DELETE'),
  sessionId: z.string().uuid(),
});
interface DeleteAccountResponseDTO { deletedAt: string; signedOut: true }
```

- `DELETE /api/v1/me/account` 要求精确同源、有效 Session、`requirePermission('account.delete')` 和请求体 `confirmation="DELETE"` 加当前 `sessionId`。权限检查后再次读取 Session；请求中的 `sessionId` 必须与当前 Session 完全一致，否则返回 `409 conflict`，不删除账号、不清 Cookie。
- `src/lib/rbac.ts` 将 `account.delete` 加入普通用户权限；服务层仍强制 `role === 'user'`，员工角色返回 403。
- 删除在一个数据库事务内完成：
  1. `SELECT id FROM users WHERE id = ... FOR UPDATE`；
  2. 拒绝不存在、已删除或非普通用户；
  3. 删除 `UserIdentity`、`InSiteVote`、`Bookmark`；
  4. 将该用户的 `OutboundClickEvent.userId` 置空，并清理其 `ipHash/sessionId/referrer`；
  5. 将该用户的 `CitationSignal.collectedById` 置空；
  6. 清理投稿的 `submittedUrl/canonicalKey/reason/citationUrls`，保留状态、时间和去标识化提交人引用；
  7. 清理申诉的 `xHandle/contactEmail/reason/attachments`，保留规则 ID、状态、时间和公开处理结果；
  8. 设置 `deletedAt`，保留用户行、角色和创建时间以维持外键与员工审计完整性；
  9. 写入 `admin_audit_log`，action 为 `account.delete`，只记录用户 ID、角色和删除时间，不记录被清理的 PII。
- 成功响应 `no-store`，并在同一响应清除开发/生产两种 Auth.js Session Cookie；客户端不再单独调用 Auth.js `signOut`，避免 CSRF 等待期间切换账号后误退出新账号。
- `/api/auth/session` 不再调用会重签 JWT 的 `handlers.GET`：它通过 `auth()` 读取 Session 并检查 `users.deletedAt`。有效 Session 直接返回 JSON 且不发 `Set-Cookie`；已删除/不存在的用户返回 `null` 并清 Cookie。该端点因此不进行滚动续期，JWT 按配置的 7 天固定期限过期。
- DELETE 成功后，客户端以 5 秒超时直接探测 `/api/auth/session`。仅当响应为 JSON `null` 或仍属于原 `userId` 时清除投稿草稿；非 2xx、请求/JSON 失败、其他账号或超时均保留草稿。所有成功 DELETE 分支最终只硬导航一次回当前语言首页，以丢弃旧客户端 Session 快照。
- 不声称物理删除所有 pseudonymous 数据；隐私页明确保留去标识化审核/统计记录。

## 9. T-12 SEO、方法论与 Trending

### 9.1 Metadata

- `metadataBase` 来自 `NEXT_PUBLIC_SITE_URL`；开发回退 `http://127.0.0.1:3000`，生产必须配置为 HTTPS 正式域名。
- 每个公开详情提供 canonical 和 `alternates.languages`：`en`、`zh-Hans`、`x-default -> /en/`。
- 首页、方法论和法律页同样提供双语 alternate。
- 榜单筛选/搜索页 canonical 指向未筛选页，并设置 `robots.noindex`。
- 不使用 `AggregateRating`、`Review`、星级或“认证/安全保证”等违规表述。

### 9.2 JSON-LD

- 详情仅输出 `SoftwareApplication` 和 `BreadcrumbList`。
- `SoftwareApplication` 使用 `name`、`url=officialUrl`、`description=summary`、`applicationCategory`、`operatingSystem="Web"`；不虚构价格、评分、评论或下载量。
- 归档超过 30 天的详情不输出 JSON-LD。
- 序列化使用 `JSON.stringify` 后把 `<` 转义为 `\\u003c`，避免脚本注入。

### 9.3 Sitemap 与 robots

- 新增 `src/app/sitemap.ts` 和 `src/app/robots.ts`。
- `src/lib/public-api/sitemap.ts` 提供 `getPublicSitemapSlugs({ now })`，只返回 `active` 或 archived 未超过 30 天的 Bot slug。
- sitemap 包含双语首页、`/new`、`/trending`、methodology、privacy、terms、disclaimer、contact 和每个可索引详情的双语 URL/alternate；不包含筛选查询、投稿、申诉、个人页或 API。
- robots 允许公开页面，disallow `/api/`、`/admin/`、`/{locale}/me`、`/{locale}/submit`、`/{locale}/appeal/`；指向 sitemap 的绝对 URL。

### 9.4 OG

- `src/app/[locale]/opengraph-image.tsx` 生成默认双语社交图。
- `src/app/[locale]/bots/[slug]/opengraph-image.tsx` 使用 Bot 名称、风险徽章和摘要生成 1200×630 图片。
- 使用 `ImageResponse`、系统字体和 BotHot 自有中性配色；不使用 Grok Logo 或官方配色。
- 图片边缘留白，风险档位同时使用图标和文字；动态文本长度截断，避免溢出。
- 英文页和中文页分别使用对应语言的 static labels，Bot 名称保持不变。

### 9.5 方法论与法律

- 方法论页展示：审计范围、四档定义、优先级、全部 15 条公开规则、人工复核流程、Phase 1 权重和公式、Trending 公式、申诉流程、公正性原则和变更日期。
- Phase 1 权重按当前 PRD：GitHub 0.45、X 0.35、博客/Reddit 0.20（Phase 1 无数据），展示分分母 0.80；🟢/🟡 系数 1.0，⚪ 0.8，🔴 不计名次。
- Trending 展示 `closed/simple/formal`：closed 显示上线进度说明和空状态；simple 显示简版榜单；formal 显示周增长字段。前端不自行推导开放日期。
- 隐私页说明账号身份、投票/收藏、投稿/申诉、出站埋点、Auth.js Session、语言 Cookie、第三方 OAuth、日志和账户删除；不虚构未实现的数据共享。
- 条款和独立声明强调排名可调整、审计范围有限、申诉机制和第三方关系。
- `NEXT_PUBLIC_CONTACT_EMAIL` 为空时联系页显示“发布前需配置联系邮箱”，不显示虚构地址；`.env.example` 增加空值模板。

## 10. 文件边界

### 前台所有

- `src/app/[locale]/**`
- `src/components/public/**`
- `messages/en.json`、`messages/zh.json`
- `src/app/globals.css`
- `tests/e2e/**`、`playwright.config.ts`

### 已授权 Core/API 增量

- `src/types/api-contract.ts`
- `src/lib/public-api/leaderboard.ts`
- `src/lib/public-api/filters.ts`
- `src/lib/public-api/account.ts`
- `src/lib/public-api/sitemap.ts`
- `src/lib/public-api/client.ts`
- `src/lib/rbac.ts`（仅新增 `account.delete`）
- `src/app/api/v1/filters/route.ts`
- `src/app/api/v1/me/route.ts`
- `src/app/api/v1/me/account/route.ts`
- `src/app/sitemap.ts`、`src/app/robots.ts`

### 支持配置

- `package.json` 增加 `test:e2e`，不新增依赖。
- `.env.example` 增加 `NEXT_PUBLIC_CONTACT_EMAIL=""`。
- `vitest.config.mts` 仅在新增 Core 服务需要覆盖率时调整 include。

### 明确不修改

- `prisma/schema.prisma`
- `AGENTS.md`、`ARCHITECTURE.md`、`STATE_MACHINES.md`
- 排名、审计、适配器、后台业务实现
- 任何真实 `.env`、凭证和系统配置

## 11. 错误、安全与性能

- 客户端集中解析 `PublicApiErrorResponse`，按 error code 映射 i18n；不直接展示服务端异常文本。
- 401 打开登录弹窗并保留安全 return path；403/404/409/422/429/503 显示对应状态；429 保留输入并允许稍后重试。
- 所有客户端请求使用同源相对 URL；不把令牌、邮箱、Session 或原始错误写入 URL、localStorage 或日志。
- 搜索请求竞态、重复提交、乐观互动回滚和旧数据保留必须可测试。
- 页面图片不使用远程任意域名；OG 由本地动态路由生成。
- 首屏不加载全部引用或全部红组；每页最多 50 条，引用列表最多 50 条。
- 风险卡和动态文本不得引入原始 `raw_storage_key`、提示词、SKILL 内容或规则检测关键词。

## 12. 测试与验收

### 12.1 单元与集成测试

- 新增 Core 服务必须先写失败测试：红组分页/总数、筛选项 locale 回退、sitemap 30 天边界、`/me` 数据隔离、账户删除事务与 PII 清理、员工删除拒绝。
- UI 纯函数测试覆盖：安全 return path、草稿序列化、URL 查询解析、JSON-LD 转义、规则 fallback、Trending 状态和 beacon payload。
- 扩展现有 Vitest，不引入 jsdom 或 React Testing Library；Core 服务继续满足 ≥90% 覆盖率。

### 12.2 Chromium E2E

- 使用现有 `@playwright/test` 和已安装 Chromium；不安装 Firefox/WebKit。
- `playwright.config.ts` 仅监听 `127.0.0.1`，启动项目本地 dev server，禁止外部网络请求。
- 使用真实本地公共页面做冒烟；写操作、OAuth 返回和个人状态通过路由 mock，避免修改真实账号或生产数据。
- 必测：
  - 双语切换、页脚免责声明、登录弹窗键盘操作；
  - 总榜/新榜/Trending、搜索筛选 noindex、红组不占名次和分页；
  - D42 整块英文与中文静态标签、摘要机器翻译独立标记；
  - 官方安装直连、beacon 发出且失败不阻塞导航；
  - 投稿草稿跨登录恢复、申诉冷却、`/me` 页签；
  - 账户删除确认和员工拒绝；
  - OG 路由、JSON-LD 无评分、sitemap/robots 边界；
  - 移动端宽度、键盘焦点、空/错/旧数据状态。

### 12.3 全量门禁

依次运行：

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:coverage
pnpm check:compliance
pnpm test:e2e
pnpm build
git diff --check
```

完成前核对受保护文件未被越权修改，并逐条记录 US-01~US-16 的 AC 结果。

## 13. 验收矩阵

| 任务 | 关键验收 |
| --- | --- |
| T-08 | 双语壳层、语言切换、独立免责声明、登录弹窗、站内浏览器提示、完整 hreflang、无违规措辞 |
| T-09 | 总榜/新榜/筛选/全局搜索、50 条分页、红组精确总数且不占名次、筛选页 noindex、旧数据保留 |
| T-10 | 详情完整信息、严格 D42、摘要 MT 独立、引用与人工标签、D18 直连 beacon、投票/收藏/申诉入口 |
| T-11 | 草稿跨登录、投稿限制、申诉冷却和 7 日期限、`/me` 各页签、普通用户软删除与 PII 清理 |
| T-12 | 双语 OG、方法论/法律页、sitemap/robots、SoftwareApplication/BreadcrumbList、Trending 三态 |
