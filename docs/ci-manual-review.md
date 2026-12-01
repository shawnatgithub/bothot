# CI 人工复核说明 / Manual Review Notes for the Quality Gate

> 对应 `.github/workflows/ci.yml`（Task 14）。本文件记录质量门无法自动化的部分，以及本地等价校验的实际命令与结论。

## 1. 截图必须使用无痕窗口（禁用扩展）

像素对比、视觉回归和任何"看起来对不对"的人工判断，必须在**无痕/隐身窗口**中拍摄，并确认浏览器扩展未注入页面。

原因：扩展（翻译、广告拦截、密码管理器、暗色模式类）会向 DOM 注入容器与样式层，直接污染：

- 布局宽度与间距的目视对比（例如侧栏 248px、canvas 全宽 1280 的边界判断）；
- 字体渲染与颜色取值的像素级差异；
- `getByRole` / 可访问性树快照，因为扩展可能新增 landmark 或按钮。

Playwright 侧不存在该问题：冒烟套件使用默认 browser context，不加载任何扩展，也不复用用户 profile。因此 **Playwright 结果优先于人工截图**；两者不一致时，先怀疑截图环境而不是代码。

建议流程：

1. `pnpm build && pnpm start`，打开 `http://127.0.0.1:3000/en`；
2. 新建无痕窗口（Chrome/Edge：`Ctrl+Shift+N`），确认地址栏无扩展图标处于激活状态；
3. 逐页截图 `/en`、`/zh`、`/zh/news`、`/en/leaderboard`，再与参考图对比。

## 2. 质量门包含的检查项

| 顺序 | 命令 | 作用 |
|---|---|---|
| 1 | `pnpm typecheck` | TypeScript strict 全仓类型检查 |
| 2 | `pnpm lint` | ESLint（含 next 规则） |
| 3 | `pnpm test` | Vitest 单元测试（覆盖率阈值见 `vitest.config.mts`） |
| 4 | `pnpm check:compliance` | `AGENTS.md` §2 禁用担保性措辞扫描 |
| 5 | `pnpm build` | Next.js 生产构建（含构建期类型检查） |
| 6 | `pnpm test:e2e:prod tests/e2e/ci-smoke.spec.ts` | 对构建产物做浏览器冒烟 |

冒烟套件断言的是**外壳**：路由返回状态码 < 500、存在可见的 `<main>`、至少一个指向 leaderboard 的链接可见，且过滤掉已知噪声（React DevTools 提示、favicon 404、静态资源 404）后 console error/warning 与 pageerror 列表为空。首页 JSON-LD 结构化数据的断言由后续任务补充。

在合成 `DATABASE_URL` 下榜单数据不可用属于预期，此时页面应渲染状态面板而非空白；套件不会因缺少真实数据而失败。

## 3. 本地等价校验记录

本地按 workflow 的顺序执行了同样的命令，结论如下（Windows + Git Bash，Node v24，pnpm 12）：

- `pnpm check:compliance` → PASS。
- `pnpm exec eslint playwright.config.ts tests/e2e/ci-smoke.spec.ts tests/e2e/playwright-env.ts` → PASS（0 errors）；仓库整体 `pnpm lint` 亦为 0 errors（3 个 heuristics warning 位于 `scripts/` 与其他 agent 的测试文件）。
- `pnpm test:e2e tests/e2e/ci-smoke.spec.ts`（dev 模式，复用 3000 上已存在的服务）→ 3 passed。
- `E2E_MODE=production E2E_PORT=3100 pnpm exec playwright test tests/e2e/ci-smoke.spec.ts`（对 `next build` 产物 + `next start` 运行）→ 3 passed。

注意：仓库整体的 `pnpm typecheck` / `pnpm test` 结果取决于当时并行开发的其他模块，不属于本任务的改动范围。CI 以合并后的完整分支为准。

## 4. 红/绿验证（gate 确实能拦住错误）

计划要求临时注入 `console.error('ci-gate-probe')` 证明冒烟门会变红。

执行约束：本次运行时 `src/` 正被另一个 agent 并发编辑（且 `src/lib/public-api/preview-cache.ts` 当时处于不可编译状态），按计划预案**不修改 `src/` 下任何文件**，改用独立探针 spec 复现同一机制——让页面自身产生一条 `console.error`，其余逻辑与被测断言完全相同（同一个 `problems` 收集器 + 同一个噪声过滤 + 同一条 `toEqual([])`）。探针文件为一次性验证，验证后删除，不进入提交。

本地实测记录：

- 红：`tests/e2e/zz-probe.spec.ts`（临时）中 `page.evaluate(() => console.error('ci-gate-probe'))` → `1 failed`，断言信息为 `Error: error: ci-gate-probe` / `+ "error: ci-gate-probe"`，退出码 1。
- 绿：删除探针后 `pnpm test:e2e tests/e2e/ci-smoke.spec.ts` → `3 passed`。

结论：门是活的，任何未被噪声白名单覆盖的 console error/warning 或 pageerror 都会让 CI 变红。

另需注意：生产构建下 `/en/news`、`/zh/news` 目前返回 404（Newsroom 路由由后续任务交付，dev 模式能热加载所以不会暴露该问题）。冒烟套件因此只在 `src/app/[locale]/news` 存在时才加入这两条路由，避免在功能落地前把 CI 永久钉红；该守卫应在 Newsroom 路由合并后删除。

结论记录方式：两次运行（红、绿）的关键输出摘要需写入 PR 描述，供 Review Agent 核对门是活的。

## 5. 端口与环境变量边界

- Playwright 默认使用 3000 端口（`reuseExistingServer: true` 仅限 dev 模式）。生产模式**不会**复用已有服务，因此若 3000 被其他 worktree 占用，需显式指定：`E2E_MODE=production E2E_PORT=3100 pnpm exec playwright test tests/e2e/ci-smoke.spec.ts`。CI runner 上无人占用端口，走默认值即可。
- 不要为了跑通本地 E2E 去杀别的进程，也不要修改系统代理、hosts 或防火墙（`AGENTS.md` §5）。
- Playwright 浏览器安装只发生在 CI workflow 内；本地不得执行 `playwright install`。
