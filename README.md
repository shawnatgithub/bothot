# BotHot

Grok Bot 第三方排行榜 + 安全审计站（中英双语 `/en/`、`/zh/`）。

开发约束见 [Agents.md](./Agents.md)（合规红线、文件所有权、TDD 要求），架构见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)，任务看板见 [docs/TASK_BOARD.md](./docs/TASK_BOARD.md)。

## 本地开发

当前已验证的低污染方案使用现有 WSL Ubuntu PostgreSQL 16，不安装新服务、不修改 Windows 或网络配置。

```bash
pnpm install            # 项目本地依赖；postinstall 自动 prisma generate
cp .env.example .env    # 仅写入本地文件，已被 .gitignore 忽略
# 在 .env 中设置 DATABASE_URL，例如：
# postgresql://bothot:password@127.0.0.1:5432/bothot
pnpm db:deploy          # 将 prisma/migrations 中的迁移应用到本地数据库
pnpm db:seed            # 写入连接器/分类/排序参数
pnpm dev                # 仅监听 127.0.0.1:3000
```

- `NEXT_TELEMETRY_DISABLED=1` 关闭 Next.js 遥测。
- Upstash REST 凭证留空时，Redis 客户端返回 `null`，基础开发流程不依赖 Redis。
- Sentry DSN 留空时关闭错误上报；OAuth、Resend 等外部凭证也按需填写。
- 修改 Prisma schema 后使用 `pnpm db:migrate` 创建并应用新迁移。
- 生产构建验证：`pnpm build && pnpm start`，启动服务同样仅监听 `127.0.0.1:3000`。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm typecheck` | TypeScript 严格模式检查 |
| `pnpm lint` | ESLint（flat config） |
| `pnpm test` | Vitest 单元测试 |
| `pnpm test:coverage` | 覆盖率（核心模块 ≥ 90%） |
| `pnpm check:compliance` | 合规禁用词扫描（Verified/Safe/认证/安全保证） |
| `pnpm build` | 生产构建（Turbopack） |

## 技术栈

Next.js 16 (App Router) · TypeScript (strict) · Tailwind CSS 4 · next-intl 4 ·
Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) · Auth.js v5 (X + GitHub) ·
Upstash Redis · @vercel/og · Sentry · Vitest 5 · Playwright。
