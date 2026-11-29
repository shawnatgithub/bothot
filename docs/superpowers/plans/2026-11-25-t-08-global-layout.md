# T-08 Global Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the bilingual BotHot public shell with deterministic next-intl configuration, client-side Auth.js session hydration, accessible header/footer controls, a provider-aware login dialog, and an in-app browser fallback notice.

**Architecture:** Keep `src/app/[locale]/layout.tsx` as a statically renderable Server Component: validate the locale, call `setRequestLocale`, load explicit messages, and wrap client islands without calling `auth()`. Put navigation, session, dialog, and browser-detection behavior in focused Client Components under `src/components/public/`; keep callback-path and User-Agent policy as pure functions. Exercise the shell through the real local Next.js page in Chromium while mocking Auth.js HTTP endpoints and blocking external browser requests.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3.1, TypeScript 5.9.3 strict, Tailwind CSS 4.3.5, next-intl 4.16.0, Auth.js / next-auth 5.0.0-beta.32, Vitest 5.1.1, Playwright 1.65.1 Chromium, pnpm 12.23.0, Node.js >=20.9.0.

**Spec:** `D:\Codex\BotHot\docs\superpowers\specs\2026-11-25-t-08-t-12-frontend-design.md`

## Global Constraints

- Execute in the existing shared worktree at `D:\Codex\BotHot`; do not create or switch worktrees or branches.
- Do not commit, amend, push, create a pull request, merge, deploy, or create a checkpoint commit.
- Do not modify `prisma/schema.prisma`, `src/types/api-contract.ts`, `AGENTS.md`, `ARCHITECTURE.md`, or `STATE_MACHINES.md`.
- T-08 owns only `src/app/[locale]/layout.tsx`, the minimal shell adaptation in `src/app/[locale]/page.tsx`, `src/components/public/**`, `messages/en.json`, `messages/zh.json`, `src/app/globals.css`, `tests/unit/callback-path.test.ts`, `tests/unit/in-app-browser.test.ts`, `tests/e2e/**`, `playwright.config.ts`, and the `test:e2e` script in `package.json`.
- Do not implement T-09 leaderboard behavior, T-10 detail behavior, T-11 forms/account APIs, T-12 page-specific metadata/OG/legal content, admin UI, OAuth automation, uploads, consent management, ranking, audit, or adapter changes.
- Do not add or upgrade dependencies; reuse installed `@playwright/test` and the installed Chromium binary. Do not run browser installation commands.
- Do not open, print, copy, or modify real `.env` files or credentials. E2E tests must not need OAuth secrets and must mock Auth.js HTTP endpoints.
- Do not call external services, modify Windows settings, install global software, change network configuration, expose a public listener, or start system/container services.
- The shared locale layout must not import or call `auth()`, `getServerSession()`, or any database service, and must not receive a server-fetched session.
- Public pages remain SSR/ISR-compatible; client session hydration must not force the shared layout to become dynamic.
- Use `setRequestLocale(locale)`, `getMessages({ locale })`, and explicit `locale`, `messages`, and `timeZone="UTC"` provider props.
- Use the existing `src/i18n/routing.ts` locales `['en', 'zh']`, default locale `en`, and existing `src/i18n/navigation.ts`; do not add another locale middleware or rewrite layer.
- Language switching must use next-intl `usePathname` and localized `useRouter`, preserve pathname and query parameters, and remove `callbackUrl` and `redirectTo`.
- Login return paths must start with `/${locale}/`; reject absolute URLs, protocol-relative URLs, backslashes, encoded backslashes, control characters, credentials, malformed escapes, and dot-segment traversal.
- Read actual configured login providers with Auth.js `getProviders()` and render only provider IDs `github` and `twitter`; display X for `twitter`.
- Auth.js v5 client `signIn` uses `redirectTo` in this installed version and sends it to the existing `/api/auth/signin/[provider]` handler as `callbackUrl`; do not change the auth route.
- The login dialog must support Escape, backdrop click, explicit focus restoration, visible focus, and duplicate-submit prevention.
- In-app browser detection is User-Agent-only, runs after hydration, offers current-URL copying, and never initiates an unknown URL scheme or automatic external navigation.
- Keep the existing independent disclaimer wording and its narrowly scoped negation exceptions; do not add prohibited guarantee wording elsewhere.
- Use BotHot-owned neutral branding; do not use Grok logos or official brand colors.
- Every interactive control must be keyboard operable, have an accessible name, and expose state with text rather than color alone.
- Risk badges remain icon plus text and are not recolored or reimplemented by T-08.
- Playwright listens only through the project-local dev server on `127.0.0.1`; run Chromium only, block external browser requests, and mock writes/OAuth/personal state.
- Every new pure function starts with a failing Vitest test; every user-visible shell behavior starts with a failing focused Chromium test.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/components/public/callback-path.ts` | Pure same-locale return-path normalization and rejection policy. |
| `src/components/public/browser.ts` | Pure User-Agent heuristic for embedded browsers. |
| `src/components/public/language-switch.tsx` | Locale buttons that preserve the current route/query without auth return parameters. |
| `src/components/public/site-header.tsx` | Wordmark, primary links, global search form, language switch, and session-aware account entry. |
| `src/components/public/site-footer.tsx` | Independent disclaimer and localized methodology/legal/contact links. |
| `src/components/public/login-dialog-provider.tsx` | Shared `openLogin` interface and dialog lifecycle for T-09/T-11 consumers. |
| `src/components/public/login-dialog.tsx` | Native accessible dialog, configured OAuth providers, safe return path, and pending/error states. |
| `src/components/public/in-app-browser-notice.tsx` | Hydration-safe embedded-browser banner and current-URL copy action. |
| `src/app/[locale]/layout.tsx` | Validated locale, static params, metadata/hreflang, explicit providers, and global shell composition. |
| `src/app/[locale]/page.tsx` | Existing home content adapted to the shell-owned `main` landmark; no leaderboard implementation. |
| `messages/en.json` / `messages/zh.json` | Matching shell, navigation, login, footer, and browser-notice messages. |
| `src/app/globals.css` | Focus-visible, native-dialog backdrop, and reduced-motion foundations. |
| `playwright.config.ts` | Local-only Chromium project and Playwright-managed dev server. |
| `tests/unit/callback-path.test.ts` | Return-path acceptance/rejection matrix. |
| `tests/unit/in-app-browser.test.ts` | Embedded-browser User-Agent matrix. |
| `tests/e2e/global-layout.spec.ts` | Focused real-page shell, i18n, auth-modal, notice, keyboard, and mobile checks. |
| `package.json` | Adds only the `test:e2e` script. |

### API compatibility note

The approved spec calls the server implementation `NextIntlClientProviderServer`. In the installed `next-intl@4.16.0`, the public App Router export is `NextIntlClientProvider`; its React Server Component export resolves to the server implementation declared internally as `NextIntlClientProviderServer`. This plan uses the public `NextIntlClientProvider` name and passes all three static-rendering props explicitly. It does not import a private package path or invent a named export.

---

### Task 1: Test and implement callback-path and embedded-browser policy

**Files:**
- Create: `src/components/public/callback-path.ts`
- Create: `src/components/public/browser.ts`
- Test: `tests/unit/callback-path.test.ts`
- Test: `tests/unit/in-app-browser.test.ts`

**Interfaces:**
- Consumes: an optional untrusted return-path string and the active locale string; an optional browser User-Agent string.
- Produces: `sanitizeCallbackPath(input: string | null | undefined, locale: string): string`.
- Produces: `isInAppBrowser(userAgent: string | null): boolean`.

- [ ] **Step 1: Write the failing callback-path tests**

Create `tests/unit/callback-path.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { sanitizeCallbackPath } from '../../src/components/public/callback-path';

describe('sanitizeCallbackPath', () => {
  it.each([
    [undefined, 'en', '/en/'],
    [null, 'zh', '/zh/'],
    ['', 'en', '/en/'],
    ['/en/bots/example', 'en', '/en/bots/example'],
    ['/zh/me?tab=votes', 'zh', '/zh/me?tab=votes'],
    [
      '/zh/bots/%E6%B5%8B%E8%AF%95?tab=audit&tab=evidence#section',
      'zh',
      '/zh/bots/%E6%B5%8B%E8%AF%95?tab=audit&tab=evidence',
    ],
    ['/en/?q=gmail&page=2', 'en', '/en/?q=gmail&page=2'],
    ['/zh/me', 'unsupported', '/en/'],
  ] as const)('normalizes %j for locale %j', (input, locale, expected) => {
    expect(sanitizeCallbackPath(input, locale)).toBe(expected);
  });

  it.each([
    'https://example.test/en/',
    'http://example.test/en/',
    '//example.test/en/',
    '/en',
    '/zh/me',
    '/fr/me',
    '/en/../admin',
    '/en/%2e%2e/admin',
    '/en/..%2fadmin',
    '/en//example.test',
    '/en/\\example.test',
    '/en/%5cexample.test',
    '/en/%0d%0aLocation:%20https://example.test',
    '/en/%zz',
    ' /en/',
    '/en/\n',
    'https://bot@example.test/en/'
  ])('rejects unsafe or out-of-scope path %j', (input) => {
    expect(sanitizeCallbackPath(input, 'en')).toBe('/en/');
  });
});
```

- [ ] **Step 2: Write the failing embedded-browser tests**

Create `tests/unit/in-app-browser.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { isInAppBrowser } from '../../src/components/public/browser';

describe('isInAppBrowser', () => {
  it.each([
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 MicroMessenger/8.0.49',
    'Mozilla/5.0 (Linux; Android 14) QQ/9.0.25',
    'Mozilla/5.0 (iPhone) Weibo/14.0.0',
    'Mozilla/5.0 (Linux; Android 14) TwitterAndroid/10.68.0',
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Twitter for iPhone/10.68'
  ])('detects embedded browser User-Agent %j', (userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(true);
  });

  it.each([
    null,
    '',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14) MQQBrowser/14.0.0 Mobile Safari/537.36'
  ])('does not flag ordinary browser User-Agent %j', (userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(false);
  });
});
```

- [ ] **Step 3: Run both tests and verify RED**

Run:

```bash
pnpm exec vitest run tests/unit/callback-path.test.ts tests/unit/in-app-browser.test.ts
```

Expected: FAIL because `callback-path.ts` and `browser.ts` do not exist.

- [ ] **Step 4: Implement the callback-path policy**

Create `src/components/public/callback-path.ts` with:

```ts
const CALLBACK_BASE_ORIGIN = 'https://bothot.invalid';

export function sanitizeCallbackPath(
  input: string | null | undefined,
  locale: string,
): string {
  const safeLocale = locale === 'zh' ? 'zh' : 'en';
  const fallback = `/${safeLocale}/`;

  if (
    !input ||
    !input.startsWith(`/${safeLocale}/`) ||
    /[\u0000-\u001F\u007F]/.test(input)
  ) {
    return fallback;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    return fallback;
  }

  const decodedPath = decoded.split(/[?#]/, 1)[0] ?? '';
  const hasUnsafeSeparator =
    decoded.includes('\\') ||
    decodedPath.startsWith('//') ||
    decodedPath.includes('//');
  const hasTraversalSegment = decodedPath
    .split('/')
    .some((segment) => segment === '.' || segment === '..');

  if (hasUnsafeSeparator || hasTraversalSegment) {
    return fallback;
  }

  try {
    const url = new URL(input, CALLBACK_BASE_ORIGIN);
    const isSameOrigin = url.origin === CALLBACK_BASE_ORIGIN;
    const hasNoCredentials = !url.username && !url.password;
    const hasLocalePrefix = url.pathname.startsWith(`/${safeLocale}/`);

    if (!isSameOrigin || !hasNoCredentials || !hasLocalePrefix) {
      return fallback;
    }

    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}
```

- [ ] **Step 5: Implement the User-Agent heuristic**

Create `src/components/public/browser.ts` with:

```ts
const EMBEDDED_BROWSER_PATTERN =
  /MicroMessenger|Weibo|(?:QQ|TIM)\/[\d.]+|TwitterAndroid\/[\d.]+|Twitter for (?:iPhone|iPad)\/[\d.]+/i;

export function isInAppBrowser(userAgent: string | null): boolean {
  return userAgent !== null && EMBEDDED_BROWSER_PATTERN.test(userAgent);
}
```

- [ ] **Step 6: Run both tests and verify GREEN**

Run:

```bash
pnpm exec vitest run tests/unit/callback-path.test.ts tests/unit/in-app-browser.test.ts
```

Expected: PASS for every accepted, rejected, detected, and non-detected case.

---

### Task 2: Establish the local Chromium harness and deterministic locale shell

**Files:**
- Modify: `package.json`
- Create: `playwright.config.ts`
- Create: `tests/e2e/global-layout.spec.ts`
- Modify: `messages/en.json`
- Modify: `messages/zh.json`
- Modify: `src/app/[locale]/layout.tsx`
- Modify: `src/app/[locale]/page.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: existing `routing`, `hasLocale`, `setRequestLocale`, `getMessages`, and `NextIntlClientProvider`.
- Produces: a static locale shell with `html[lang]`, homepage `en`/`zh-Hans`/`x-default` alternates, `#main-content`, explicit UTC/messages, and a local-only Playwright harness.
- Produces: all message keys consumed by Tasks 3–5.

- [ ] **Step 1: Add the E2E script without changing dependencies**

In `package.json`, replace the three test-script lines with:

```json
    "test": "vitest run",
    "test:e2e": "playwright test",
    "test:watch": "vitest",
```

- [ ] **Step 2: Create the Chromium-only Playwright configuration**

Create `playwright.config.ts` with:

```ts
import { defineConfig } from '@playwright/test';

const LOCAL_ORIGIN = 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: LOCAL_ORIGIN,
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
      },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: `${LOCAL_ORIGIN}/en/`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      NEXT_TELEMETRY_DISABLED: '1',
      SENTRY_DSN: '',
      NEXT_PUBLIC_SENTRY_DSN: '',
      SENTRY_AUTH_TOKEN: '',
    },
  },
});
```

- [ ] **Step 3: Write the initial failing shell tests and network boundary**

Create `tests/e2e/global-layout.spec.ts` with:

```ts
import { expect, test } from '@playwright/test';

const LOCAL_ORIGIN = 'http://127.0.0.1:3000';

test.beforeEach(async ({ context }) => {
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== LOCAL_ORIGIN) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });

  await context.route('**/api/auth/session', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: 'null',
    }),
  );
});

test.describe('locale shell', () => {
  test('renders English content, a skip target, and complete homepage hreflang', async ({ page }) => {
    await page.goto('/en/');

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('All Bots');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main-content',
    );
    await expect(page.locator('#main-content')).toHaveCount(1);
    await expect(
      page.locator('head link[rel="alternate"][hreflang="en"]'),
    ).toHaveAttribute('href', /\/en\/?$/);
    await expect(
      page.locator('head link[rel="alternate"][hreflang="zh-Hans"]'),
    ).toHaveAttribute('href', /\/zh\/?$/);
    await expect(
      page.locator('head link[rel="alternate"][hreflang="x-default"]'),
    ).toHaveAttribute('href', /\/en\/?$/);
  });

  test('renders Chinese content and language metadata', async ({ page }) => {
    await page.goto('/zh/');

    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('总榜');
    await expect(page).toHaveTitle('BotHot — Grok Bot 排行榜与审计站');
  });
});
```

- [ ] **Step 4: Run the shell tests and verify RED**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium
```

Expected: FAIL because the current layout has no skip link, no `#main-content`, and no alternate-language metadata. Playwright starts only `pnpm dev` on `127.0.0.1:3000`.

- [ ] **Step 5: Replace the English messages**

Replace `messages/en.json` with:

```json
{
  "meta": {
    "title": "BotHot — Grok Bot Leaderboard & Audit",
    "description": "Independent third-party leaderboard and audit station for Grok Bots. BotHot audits only review a Bot's public configuration; audit results are not a safety guarantee."
  },
  "nav": {
    "brand": "BotHot home",
    "primary": "Primary navigation",
    "allTime": "All Bots",
    "new": "New",
    "trending": "Trending",
    "searchLabel": "Search bots",
    "searchPlaceholder": "Search bots, authors, connectors",
    "searchSubmit": "Search",
    "login": "Sign in",
    "account": "Account",
    "language": "Language",
    "skipToContent": "Skip to main content"
  },
  "badges": {
    "green": "🟢 BotHot Audit · Low Risk",
    "yellow": "🟡 BotHot Audit · Medium Risk",
    "gray": "⚪ BotHot Audit · Insufficient Info",
    "red": "🔴 BotHot Audit · High Risk"
  },
  "home": {
    "title": "All Bots",
    "empty": "No bots on the board yet."
  },
  "footer": {
    "disclaimer": "BotHot is an independent third-party website and is not affiliated with, endorsed by, or authorized by SpaceXSI, xAI, or X. Grok and related names and marks belong to their respective owners. BotHot audits only review the configuration shown on a Bot's public page and cannot inspect custom code, MCP servers, or private skills. Audit results do not represent a Bot's actual runtime behavior and are not a safety guarantee. Please review the permissions on the official page before installing.",
    "independent": "Independent third-party site",
    "linksLabel": "Site links",
    "methodology": "Audit Methodology",
    "privacy": "Privacy Policy",
    "terms": "Terms of Service",
    "disclaimerPage": "Disclaimer",
    "contact": "Contact"
  },
  "login": {
    "title": "Sign in to BotHot",
    "description": "Choose a configured account provider. BotHot requests only basic read-only profile access.",
    "github": "Continue with GitHub",
    "x": "Continue with X",
    "loading": "Loading sign-in options.",
    "pending": "Opening sign-in.",
    "close": "Close",
    "unavailable": "Sign-in is not configured right now.",
    "xUnavailable": "X sign-in is unavailable. Use GitHub if it is shown.",
    "loadError": "Sign-in options could not be loaded. Close this dialog and try again.",
    "signInError": "Sign-in could not be started. Please try again."
  },
  "browserNotice": {
    "title": "Open BotHot in an external browser",
    "description": "This in-app browser may not complete sign-in. Copy this page address and open it in your usual browser.",
    "copy": "Copy current URL",
    "copied": "URL copied.",
    "copyFailed": "Could not copy. Copy the address from your browser bar."
  }
}
```

- [ ] **Step 6: Replace the Chinese messages**

Replace `messages/zh.json` with:

```json
{
  "meta": {
    "title": "BotHot — Grok Bot 排行榜与审计站",
    "description": "Grok Bot 的独立第三方排行榜与安全审计站。BotHot 只检查 Bot 公开页面展示的配置；审计结果是风险提示，不构成任何安全保证。"
  },
  "nav": {
    "brand": "BotHot 首页",
    "primary": "主导航",
    "allTime": "总榜",
    "new": "新上榜",
    "trending": "本周飙升",
    "searchLabel": "搜索 Bot",
    "searchPlaceholder": "搜索 Bot、作者或连接器",
    "searchSubmit": "搜索",
    "login": "登录",
    "account": "个人账户",
    "language": "语言",
    "skipToContent": "跳到主要内容"
  },
  "badges": {
    "green": "🟢 BotHot 审计 · 低风险",
    "yellow": "🟡 BotHot 审计 · 中风险",
    "gray": "⚪ BotHot 审计 · 信息不足",
    "red": "🔴 BotHot 审计 · 高风险"
  },
  "home": {
    "title": "总榜",
    "empty": "还没有 Bot 上榜。"
  },
  "footer": {
    "disclaimer": "BotHot 是独立的第三方网站，与 SpaceXSI、xAI 及 X 均无关联，也未获得其认可或授权。Grok 及相关名称和商标归其各自权利人所有。BotHot 审计只检查 Bot 公开页面展示的配置，无法检查自定义代码、MCP 服务和私有 skills；审计结果不代表 Bot 的实际运行行为，也不构成任何安全保证。安装前请在官方页面核对授权范围。",
    "independent": "独立第三方网站",
    "linksLabel": "网站链接",
    "methodology": "审计方法论",
    "privacy": "隐私政策",
    "terms": "用户协议",
    "disclaimerPage": "免责声明",
    "contact": "联系我们"
  },
  "login": {
    "title": "登录 BotHot",
    "description": "选择已配置的账号登录方式。BotHot 只申请基本资料的只读权限。",
    "github": "使用 GitHub 继续",
    "x": "使用 X 继续",
    "loading": "正在加载登录方式。",
    "pending": "正在打开登录页面。",
    "close": "关闭",
    "unavailable": "暂未配置登录方式。",
    "xUnavailable": "X 登录暂不可用，请使用页面显示的 GitHub 登录。",
    "loadError": "登录方式加载失败，请关闭弹窗后重试。",
    "signInError": "无法启动登录，请重试。"
  },
  "browserNotice": {
    "title": "请在外部浏览器打开 BotHot",
    "description": "当前内置浏览器可能无法完成登录。请复制本页地址，并在常用浏览器中打开。",
    "copy": "复制当前网址",
    "copied": "网址已复制。",
    "copyFailed": "复制失败，请从浏览器地址栏手动复制。"
  }
}
```

- [ ] **Step 7: Replace the locale layout with explicit static providers**

Replace `src/app/[locale]/layout.tsx` with:

```tsx
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { SessionProvider } from 'next-auth/react';
import { routing } from '@/i18n/routing';
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'meta' });

  return {
    metadataBase: new URL(
      process.env.NEXT_PUBLIC_SITE_URL || 'http://127.0.0.1:3000',
    ),
    title: t('title'),
    description: t('description'),
    alternates: {
      languages: {
        en: '/en/',
        'zh-Hans': '/zh/',
        'x-default': '/en/',
      },
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const t = await getTranslations({ locale, namespace: 'nav' });

  return (
    <html lang={locale}>
      <body className="min-h-screen bg-white text-neutral-900 antialiased">
        <SessionProvider>
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            timeZone="UTC"
          >
            <div className="flex min-h-screen flex-col">
              <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-neutral-950 focus:px-4 focus:py-2 focus:text-white"
              >
                {t('skipToContent')}
              </a>
              <main id="main-content" tabIndex={-1} className="flex-1">
                {children}
              </main>
            </div>
          </NextIntlClientProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
```

The homepage alternates establish the T-08 hreflang baseline and resolve absolutely through `metadataBase`. T-12 retains this base and adds page-specific alternates; T-08 does not invent pathname-dependent layout metadata or make the layout dynamic.

- [ ] **Step 8: Adapt the existing page to the shell-owned main landmark**

Replace `src/app/[locale]/page.tsx` with:

```tsx
import { getTranslations, setRequestLocale } from 'next-intl/server';

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'home' });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="mt-2 text-sm text-neutral-500">{t('empty')}</p>
    </div>
  );
}
```

- [ ] **Step 9: Add global focus, dialog, and reduced-motion foundations**

Replace `src/app/globals.css` with:

```css
@import 'tailwindcss';

@theme {
  --color-brand-600: #0284c7;
  --color-brand-700: #0369a1;
  --color-risk-green: #16a34a;
  --color-risk-yellow: #d97706;
  --color-risk-gray: #6b7280;
  --color-risk-red: #dc2626;
}

@layer base {
  :focus-visible {
    outline: 3px solid var(--color-brand-600);
    outline-offset: 3px;
  }

  dialog::backdrop {
    background: rgb(15 23 42 / 0.65);
  }
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
  }
}
```

- [ ] **Step 10: Run the shell tests and verify GREEN**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium
```

Expected: PASS for English/Chinese rendering, the skip target, and all three homepage hreflang entries.

---

### Task 3: Add the accessible header, footer, language switch, and global search

**Files:**
- Create: `src/components/public/language-switch.tsx`
- Create: `src/components/public/site-header.tsx`
- Create: `src/components/public/site-footer.tsx`
- Modify: `src/app/[locale]/layout.tsx`
- Test: `tests/e2e/global-layout.spec.ts`

**Interfaces:**
- Consumes: `routing`, localized `Link`/`usePathname`/`useRouter`, `useLocale`, and `useTranslations`.
- Produces: `SiteHeader`, `SiteFooter`, and `LanguageSwitch` with no props. Task 3 adds the header's primary links, search, and locale controls; Task 4 adds the session-aware account/login controls.
- Produces: header search GET parameter `q` with the existing T-07 maximum of 100 characters.

- [ ] **Step 1: Append failing header/footer/navigation tests**

Append this block after the existing `locale shell` describe in `tests/e2e/global-layout.spec.ts`:

```ts
test.describe('public navigation', () => {
  test('renders localized primary links and the independent footer', async ({ page }) => {
    await page.goto('/en/');

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('link', { name: 'BotHot home' })).toHaveAttribute(
      'href',
      /^\/en\/?$/,
    );
    await expect(page.getByRole('link', { name: 'All Bots', exact: true })).toHaveAttribute(
      'href',
      /^\/en\/?$/,
    );
    await expect(page.getByRole('link', { name: 'New', exact: true })).toHaveAttribute(
      'href',
      '/en/new',
    );
    await expect(page.getByRole('link', { name: 'Trending', exact: true })).toHaveAttribute(
      'href',
      '/en/trending',
    );

    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText('BotHot is an independent third-party website');
    await expect(footer).toContainText('not a safety guarantee');
    await expect(footer.getByRole('link', { name: 'Audit Methodology' })).toHaveAttribute(
      'href',
      '/en/methodology',
    );
    await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/en/privacy',
    );
    await expect(footer.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/en/terms',
    );
    await expect(footer.getByRole('link', { name: 'Disclaimer', exact: true })).toHaveAttribute(
      'href',
      '/en/disclaimer',
    );
    await expect(footer.getByRole('link', { name: 'Contact', exact: true })).toHaveAttribute(
      'href',
      '/en/contact',
    );
  });

  test('switches locale while preserving q and removing auth return parameters', async ({ page }) => {
    await page.goto('/en/?q=gmail&callbackUrl=https%3A%2F%2Fexample.test%2Freturn');

    await page.getByRole('button', { name: '中文', exact: true }).click();

    await expect(page).toHaveURL(/\/zh\/?\?q=gmail$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('总榜');
    expect(page.url()).not.toContain('callbackUrl');
    expect(page.url()).not.toContain('example.test');
  });

  test('submits global search to the current locale with the existing q contract', async ({ page }) => {
    await page.goto('/zh/');

    const search = page.getByRole('searchbox', { name: '搜索 Bot' });
    await expect(search).toHaveAttribute('maxlength', '100');
    await search.fill('github');
    await page.getByRole('button', { name: '搜索', exact: true }).click();

    await expect(page).toHaveURL(/\/zh\/?\?q=github$/);
  });
});
```

- [ ] **Step 2: Run the navigation tests and verify RED**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "public navigation"
```

Expected: FAIL because no banner, footer, language switch, or search form exists.

- [ ] **Step 3: Implement the language switch**

Create `src/components/public/language-switch.tsx` with:

```tsx
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

export function LanguageSwitch() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('nav');

  function switchLocale(nextLocale: (typeof routing.locales)[number]) {
    if (nextLocale === locale) return;

    const searchParams = new URLSearchParams(window.location.search);
    searchParams.delete('callbackUrl');
    searchParams.delete('redirectTo');
    const query = searchParams.toString();
    const target = query ? `${pathname}?${query}` : pathname;

    router.replace(target, { locale: nextLocale });
  }

  return (
    <div
      role="group"
      aria-label={t('language')}
      className="flex items-center gap-1 rounded-full border border-neutral-300 p-1"
    >
      <button
        type="button"
        lang="en"
        aria-pressed={locale === 'en'}
        onClick={() => switchLocale('en')}
        className="rounded-full px-2.5 py-1 text-sm font-medium text-neutral-700 hover:bg-neutral-100 aria-pressed:bg-neutral-950 aria-pressed:text-white"
      >
        EN
      </button>
      <button
        type="button"
        lang="zh"
        aria-pressed={locale === 'zh'}
        onClick={() => switchLocale('zh')}
        className="rounded-full px-2.5 py-1 text-sm font-medium text-neutral-700 hover:bg-neutral-100 aria-pressed:bg-neutral-950 aria-pressed:text-white"
      >
        中文
      </button>
    </div>
  );
}
```

- [ ] **Step 4: Implement the header**

Create `src/components/public/site-header.tsx` with:

```tsx
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LanguageSwitch } from './language-switch';

export function SiteHeader() {
  const locale = useLocale();
  const t = useTranslations('nav');

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-4">
        <Link
          href="/"
          aria-label={t('brand')}
          className="text-xl font-black tracking-tight text-neutral-950"
        >
          BotHot
        </Link>

        <nav aria-label={t('primary')} className="order-3 w-full lg:order-none lg:w-auto">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium">
            <li>
              <Link href="/" className="rounded hover:text-brand-700">
                {t('allTime')}
              </Link>
            </li>
            <li>
              <Link href="/new" className="rounded hover:text-brand-700">
                {t('new')}
              </Link>
            </li>
            <li>
              <Link href="/trending" className="rounded hover:text-brand-700">
                {t('trending')}
              </Link>
            </li>
          </ul>
        </nav>

        <form
          action={`/${locale}/`}
          method="get"
          role="search"
          className="order-4 min-w-0 flex-1 basis-full sm:order-none sm:basis-64"
        >
          <label htmlFor="global-search" className="sr-only">
            {t('searchLabel')}
          </label>
          <div className="flex rounded-lg border border-neutral-300 bg-white focus-within:border-brand-600">
            <input
              id="global-search"
              name="q"
              type="search"
              maxLength={100}
              placeholder={t('searchPlaceholder')}
              className="min-w-0 flex-1 rounded-l-lg bg-transparent px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-r-lg bg-neutral-950 px-3 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
            >
              {t('searchSubmit')}
            </button>
          </div>
        </form>

        <div className="ml-auto">
          <LanguageSwitch />
        </div>
      </div>
    </header>
  );
}
```

- [ ] **Step 5: Implement the footer**

Create `src/components/public/site-footer.tsx` with:

```tsx
'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export function SiteFooter() {
  const t = useTranslations('footer');

  return (
    <footer className="border-t border-neutral-200 bg-neutral-50">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <p className="max-w-4xl text-sm leading-6 text-neutral-600">{t('disclaimer')}</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-medium">
          <span className="text-neutral-500">{t('independent')}</span>
          <nav aria-label={t('linksLabel')}>
            <ul className="flex flex-wrap gap-x-5 gap-y-3">
              <li>
                <Link href="/methodology" className="rounded hover:text-brand-700">
                  {t('methodology')}
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="rounded hover:text-brand-700">
                  {t('privacy')}
                </Link>
              </li>
              <li>
                <Link href="/terms" className="rounded hover:text-brand-700">
                  {t('terms')}
                </Link>
              </li>
              <li>
                <Link href="/disclaimer" className="rounded hover:text-brand-700">
                  {t('disclaimerPage')}
                </Link>
              </li>
              <li>
                <Link href="/contact" className="rounded hover:text-brand-700">
                  {t('contact')}
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
```

- [ ] **Step 6: Mount the header and footer in the locale layout**

In `src/app/[locale]/layout.tsx`, add these imports after the routing import:

```tsx
import { SiteHeader } from '@/components/public/site-header';
import { SiteFooter } from '@/components/public/site-footer';
```

Replace the current provider/body section from `<SessionProvider>` through `</SessionProvider>` with:

```tsx
        <SessionProvider>
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            timeZone="UTC"
          >
            <div className="flex min-h-screen flex-col">
              <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-neutral-950 focus:px-4 focus:py-2 focus:text-white"
              >
                {t('skipToContent')}
              </a>
              <SiteHeader />
              <main id="main-content" tabIndex={-1} className="flex-1">
                {children}
              </main>
              <SiteFooter />
            </div>
          </NextIntlClientProvider>
        </SessionProvider>
```

- [ ] **Step 7: Run the navigation tests and verify GREEN**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "public navigation"
```

Expected: PASS for localized primary links/footer, query-preserving locale switching, and search submission.

---

### Task 4: Implement the provider-aware accessible login dialog

**Files:**
- Create: `src/components/public/login-dialog-provider.tsx`
- Create: `src/components/public/login-dialog.tsx`
- Modify: `src/components/public/site-header.tsx`
- Modify: `src/app/[locale]/layout.tsx`
- Test: `tests/e2e/global-layout.spec.ts`

**Interfaces:**
- Consumes: `getProviders`, `signIn`, client `useSession`, `useLocale`, `useTranslations`, and `sanitizeCallbackPath` from Task 1.
- Consumes: existing Auth.js endpoints `/api/auth/providers`, `/api/auth/csrf`, `/api/auth/session`, and `/api/auth/signin/github|twitter`.
- Produces: `LoginDialogProvider` and `useLoginDialog(): { openLogin(callbackPath?: string): void }`.
- Produces: `LoginDialog({ callbackPath, onClose })`, mounted by the provider.
- Produces: configured provider IDs `github` and `twitter`, with `twitter` displayed as X.

- [ ] **Step 1: Add the Page type and local Auth.js mock helpers**

Change the first import in `tests/e2e/global-layout.spec.ts` to:

```ts
import { expect, test, type Page } from '@playwright/test';
```

Append these helpers after the existing tests:

```ts
async function mockProviders(page: Page, ids: Array<'github' | 'twitter'>) {
  const providers = Object.fromEntries(
    ids.map((id) => [
      id,
      {
        id,
        name: id === 'github' ? 'GitHub' : 'X',
        type: 'oauth',
        signinUrl: `/api/auth/signin/${id}`,
        callbackUrl: `${LOCAL_ORIGIN}/en/`,
        redirectTo: `${LOCAL_ORIGIN}/en/`,
      },
    ]),
  );

  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: providers }));
}

async function mockSignIn(
  page: Page,
  provider: 'github' | 'twitter',
  beforeRespond?: () => Promise<void>,
) {
  let callbackUrl: string | null = null;
  let requestCount = 0;

  await page.route('**/api/auth/csrf', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ csrfToken: 'e2e-csrf-token' }),
    }),
  );

  await page.route(`**/api/auth/signin/${provider}`, async (route) => {
    requestCount += 1;
    callbackUrl = new URLSearchParams(route.request().postData() ?? '').get('callbackUrl');
    if (beforeRespond) await beforeRespond();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: callbackUrl ?? '/en/' }),
    });
  });

  return {
    callbackUrl: () => callbackUrl,
    requestCount: () => requestCount,
  };
}
```

- [ ] **Step 2: Append failing login-dialog tests**

Append this block to `tests/e2e/global-layout.spec.ts`:

```ts
test.describe('login dialog', () => {
  test('hydrates an authenticated session into an account entry', async ({ context, page }) => {
    await context.route('**/api/auth/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          expires: '2099-01-01T00:00:00.000Z',
          user: {
            id: '123e4567-e89b-42d3-a456-426614174000',
            sessionId: '123e4567-e89b-42d3-a456-426614174001',
            role: 'user',
            authProvider: 'github',
            github2fa: false,
            github2faCheckedAt: null,
            name: 'E2E User',
            image: null,
          },
        }),
      }),
    );

    await page.goto('/en/');

    await expect(page.getByRole('link', { name: 'Account', exact: true })).toHaveAttribute(
      'href',
      '/en/me',
    );
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
  });

  test('shows only configured providers and supports Escape, focus return, and backdrop close', async ({ page }) => {
    await mockProviders(page, ['github']);
    await page.goto('/en/');

    const trigger = page.getByRole('button', { name: 'Sign in', exact: true });
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue with X' })).toHaveCount(0);
    await expect(dialog).toContainText('X sign-in is unavailable. Use GitHub if it is shown.');
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
    await page.mouse.click(1, 1);
    await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('maps the twitter provider ID to X and does not invent GitHub', async ({ page }) => {
    await mockProviders(page, ['twitter']);
    await page.goto('/en/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    await expect(dialog.getByRole('button', { name: 'Continue with X' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toHaveCount(0);
  });

  test('shows a configured-provider empty state instead of a raw auth error', async ({ page }) => {
    await mockProviders(page, []);
    await page.goto('/en/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    await expect(dialog).toContainText('Sign-in is not configured right now.');
    await expect(dialog.getByRole('button', { name: /Continue with/ })).toHaveCount(0);
  });

  test('starts GitHub sign-in with a same-locale current-page return path', async ({ page }) => {
    await mockProviders(page, ['github', 'twitter']);
    const authRequest = await mockSignIn(page, 'github');
    await page.goto('/zh/?q=gmail');
    await page.getByRole('button', { name: '登录', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: '登录 BotHot' });
    await dialog.getByRole('button', { name: '使用 GitHub 继续' }).click();

    await expect.poll(() => authRequest.requestCount()).toBe(1);
    await expect(page).toHaveURL(/\/zh\/?\?q=gmail$/);
    expect(authRequest.callbackUrl()).toBe('/zh/?q=gmail');
  });

  test('disables repeated submissions while OAuth initiation is pending', async ({ page }) => {
    await mockProviders(page, ['github']);
    let releaseSignIn: () => void = () => undefined;
    const signInGate = new Promise<void>((resolve) => {
      releaseSignIn = resolve;
    });
    const authRequest = await mockSignIn(page, 'github', () => signInGate);

    await page.goto('/en/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    const providerButton = dialog.getByRole('button', { name: 'Continue with GitHub' });

    try {
      await providerButton.click();
      await expect(providerButton).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
      await providerButton.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    } finally {
      releaseSignIn();
    }

    await expect.poll(() => authRequest.requestCount()).toBe(1);
    await expect(page).toHaveURL(/\/en\/?$/);
  });

  test('renders a localized retry state when sign-in initiation fails', async ({ page }) => {
    await mockProviders(page, ['github']);
    await mockSignIn(page, 'github');
    await page.route('**/api/auth/signin/github', (route) => route.abort('failed'));
    await page.goto('/en/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Sign in to BotHot' })
      .getByRole('button', { name: 'Continue with GitHub' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    await expect(dialog.getByRole('alert')).toHaveText(
      'Sign-in could not be started. Please try again.',
    );
    await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled();
    await expect(dialog).not.toContainText('internal failure detail');
  });
});
```

- [ ] **Step 3: Run the login tests and verify RED**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "login dialog"
```

Expected: FAIL because the header has no account/login controls and no login dialog is mounted.

- [ ] **Step 4: Create the provider with the complete dialog lifecycle**

Create `src/components/public/login-dialog-provider.tsx` with:

```tsx
'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { LoginDialog } from './login-dialog';

interface LoginDialogContextValue {
  openLogin: (callbackPath?: string) => void;
}

interface OpenDialogState {
  requestId: number;
  callbackPath: string;
}

const LoginDialogContext = createContext<LoginDialogContextValue | null>(null);

export function LoginDialogProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const [dialog, setDialog] = useState<OpenDialogState | null>(null);
  const nextRequestId = useRef(0);

  const openLogin = useCallback((callbackPath?: string) => {
    const pathname =
      window.location.pathname === `/${locale}`
        ? `/${locale}/`
        : window.location.pathname;

    nextRequestId.current += 1;
    setDialog({
      requestId: nextRequestId.current,
      callbackPath:
        callbackPath ?? `${pathname}${window.location.search}${window.location.hash}`,
    });
  }, [locale]);

  const closeLogin = useCallback(() => setDialog(null), []);
  const value = useMemo(() => ({ openLogin }), [openLogin]);

  return (
    <LoginDialogContext.Provider value={value}>
      {children}
      {dialog ? (
        <LoginDialog
          key={dialog.requestId}
          callbackPath={dialog.callbackPath}
          onClose={closeLogin}
        />
      ) : null}
    </LoginDialogContext.Provider>
  );
}

export function useLoginDialog(): LoginDialogContextValue {
  const context = useContext(LoginDialogContext);
  if (!context) {
    throw new Error('useLoginDialog must be used within LoginDialogProvider');
  }
  return context;
}
```

- [ ] **Step 5: Implement the native accessible login dialog**

Create `src/components/public/login-dialog.tsx` with:

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { getProviders, signIn } from 'next-auth/react';
import { sanitizeCallbackPath } from './callback-path';

type ProviderDirectory = NonNullable<Awaited<ReturnType<typeof getProviders>>>;
type SignInProvider = 'github' | 'twitter';

interface LoginDialogProps {
  callbackPath: string;
  onClose: () => void;
}

export function LoginDialog({ callbackPath, onClose }: LoginDialogProps) {
  const locale = useLocale();
  const t = useTranslations('login');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [providers, setProviders] = useState<ProviderDirectory | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<SignInProvider | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    dialog?.showModal();
    dialog?.querySelector<HTMLButtonElement>('[data-dialog-close]')?.focus();

    return () => {
      dialog?.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    let active = true;

    void getProviders()
      .then((result) => {
        if (active) setProviders(result ?? {});
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const providerOptions = [
    { id: 'github' as const, label: t('github') },
    { id: 'twitter' as const, label: t('x') },
  ].filter((option) => providers?.[option.id] !== undefined);

  const isLoading = providers === null && !loadFailed;
  const hasNoProviders = providers !== null && providerOptions.length === 0;
  const showXFallback = Boolean(providers?.github && !providers.twitter);

  async function startSignIn(provider: SignInProvider) {
    if (pendingProvider) return;

    setPendingProvider(provider);
    setSignInFailed(false);
    try {
      await signIn(provider, {
        redirectTo: sanitizeCallbackPath(callbackPath, locale),
      });
    } catch {
      setPendingProvider(null);
      setSignInFailed(true);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="login-dialog-title"
      aria-describedby="login-dialog-description"
      aria-busy={isLoading || pendingProvider !== null}
      onCancel={(event) => {
        event.preventDefault();
        if (pendingProvider === null) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pendingProvider === null) onClose();
      }}
      onClose={onClose}
      className="w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-neutral-200 bg-white p-0 text-neutral-950 shadow-2xl"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="login-dialog-title" className="text-xl font-bold">
            {t('title')}
          </h2>
          <button
            type="button"
            data-dialog-close
            disabled={pendingProvider !== null}
            onClick={onClose}
            className="rounded-full border border-neutral-300 px-3 py-1 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
          >
            {t('close')}
          </button>
        </div>
        <p id="login-dialog-description" className="mt-2 text-sm leading-6 text-neutral-600">
          {t('description')}
        </p>

        <div className="mt-6 space-y-3" aria-live="polite">
          {isLoading ? <p className="text-sm text-neutral-600">{t('loading')}</p> : null}
          {loadFailed ? (
            <p role="alert" className="text-sm text-red-700">
              {t('loadError')}
            </p>
          ) : null}
          {hasNoProviders ? (
            <p className="text-sm text-neutral-600">{t('unavailable')}</p>
          ) : null}
          {showXFallback ? (
            <p className="text-sm text-neutral-600">{t('xUnavailable')}</p>
          ) : null}
          {signInFailed ? (
            <p role="alert" className="text-sm text-red-700">
              {t('signInError')}
            </p>
          ) : null}
          {pendingProvider ? (
            <p className="text-sm text-neutral-600">{t('pending')}</p>
          ) : null}

          {providerOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={pendingProvider !== null}
              onClick={() => void startSignIn(option.id)}
              className="flex w-full items-center justify-center rounded-lg border border-neutral-300 px-4 py-3 text-sm font-semibold hover:bg-neutral-100 disabled:cursor-wait disabled:opacity-60"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
```

- [ ] **Step 6: Add session-aware header controls and mount the provider**

In `src/components/public/site-header.tsx`, add these imports:

```tsx
import { useSession } from 'next-auth/react';
import { useLoginDialog } from './login-dialog-provider';
```

After `const t = useTranslations('nav');`, add:

```tsx
  const { data: session, status } = useSession();
  const { openLogin } = useLoginDialog();

  function requestLogin() {
    openLogin();
  }
```

Replace the header's current language-switch wrapper with:

```tsx
        <div className="ml-auto flex items-center gap-3">
          <LanguageSwitch />
          {status === 'authenticated' && session?.user ? (
            <Link
              href="/me"
              className="flex items-center gap-2 rounded-full border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
                className="size-5 fill-none stroke-current"
              >
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5.5 20c.7-4 3-6 6.5-6s5.8 2 6.5 6" />
              </svg>
              {t('account')}
            </Link>
          ) : (
            <button
              type="button"
              onClick={requestLogin}
              disabled={status === 'loading'}
              aria-busy={status === 'loading'}
              className="rounded-full bg-neutral-950 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800 disabled:cursor-wait disabled:opacity-60"
            >
              {t('login')}
            </button>
          )}
        </div>
```

In `src/app/[locale]/layout.tsx`, add:

```tsx
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
```

Wrap the shell `div` with `LoginDialogProvider`:

```tsx
            <LoginDialogProvider>
              <div className="flex min-h-screen flex-col">
                <a
                  href="#main-content"
                  className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-neutral-950 focus:px-4 focus:py-2 focus:text-white"
                >
                  {t('skipToContent')}
                </a>
                <SiteHeader />
                <main id="main-content" tabIndex={-1} className="flex-1">
                  {children}
                </main>
                <SiteFooter />
              </div>
            </LoginDialogProvider>
```

The provider owns the single mounted `LoginDialog` instance; the layout does not import or render `LoginDialog` directly.

- [ ] **Step 7: Run the login tests and verify GREEN**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "login dialog"
```

Expected: PASS for provider filtering, X fallback copy, keyboard/backdrop closing, focus return, safe callback submission, pending-state duplicate prevention, and sanitized retry errors.

---

### Task 5: Add the in-app browser notice and complete accessibility checks

**Files:**
- Create: `src/components/public/in-app-browser-notice.tsx`
- Modify: `src/app/[locale]/layout.tsx`
- Test: `tests/e2e/global-layout.spec.ts`

**Interfaces:**
- Consumes: `isInAppBrowser` from Task 1 and `navigator.clipboard.writeText`.
- Produces: `InAppBrowserNotice` with no props.
- Produces: visible copy success/failure text and no automatic scheme navigation.

- [ ] **Step 1: Append failing notice and accessibility tests**

Append this block to `tests/e2e/global-layout.spec.ts`:

```ts
test.describe('in-app browser notice', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 MicroMessenger/8.0.49 Mobile/15E148',
  });

  test('explains external-browser sign-in and copies the exact current URL', async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: LOCAL_ORIGIN,
    });
    await page.goto('/zh/?q=gmail');

    const notice = page.getByRole('complementary', {
      name: '请在外部浏览器打开 BotHot',
    });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('当前内置浏览器可能无法完成登录');
    await notice.getByRole('button', { name: '复制当前网址' }).click();

    await expect(notice.getByRole('status')).toHaveText('网址已复制。');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
    expect(page.url()).toMatch(/\/zh\/?\?q=gmail$/);
  });

  test('announces clipboard failure without navigating to an unknown scheme', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('clipboard denied')),
        },
      });
    });
    await page.goto('/zh/');
    const originalUrl = page.url();

    const notice = page.getByRole('complementary', {
      name: '请在外部浏览器打开 BotHot',
    });
    await notice.getByRole('button', { name: '复制当前网址' }).click();

    await expect(notice.getByRole('alert')).toHaveText(
      '复制失败，请从浏览器地址栏手动复制。',
    );
    await expect(page).toHaveURL(originalUrl);
  });
});

test.describe('keyboard and mobile shell', () => {
  test('does not show the embedded-browser notice in desktop Chromium', async ({ page }) => {
    await page.goto('/en/');
    await expect(
      page.getByRole('complementary', { name: 'Open BotHot in an external browser' }),
    ).toHaveCount(0);
  });

  test('exposes the skip link first and moves focus to main content', async ({ page }) => {
    await page.goto('/en/');
    await page.keyboard.press('Tab');

    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();
    await expect(skipLink).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/en\/?#main-content$/);
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('keeps the Chinese shell within a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/zh/');

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});
```

- [ ] **Step 2: Run the notice/accessibility tests and verify RED**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "in-app browser notice|keyboard and mobile shell"
```

Expected: FAIL for both embedded-browser notice tests because the banner does not exist; existing skip-link/mobile assertions remain the regression baseline.

- [ ] **Step 3: Implement the hydration-safe notice**

Create `src/components/public/in-app-browser-notice.tsx` with:

```tsx
'use client';

import { useSyncExternalStore, useState } from 'react';
import { useTranslations } from 'next-intl';
import { isInAppBrowser } from './browser';

type CopyState = 'idle' | 'copied' | 'failed';

function subscribe() {
  return () => undefined;
}

function getClientSnapshot() {
  return isInAppBrowser(navigator.userAgent);
}

function getServerSnapshot() {
  return false;
}

export function InAppBrowserNotice() {
  const visible = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
  const t = useTranslations('browserNotice');
  const [copyState, setCopyState] = useState<CopyState>('idle');

  if (!visible) return null;

  async function copyCurrentUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <aside
      aria-labelledby="in-app-browser-title"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-950"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="in-app-browser-title" className="text-sm font-bold">
            {t('title')}
          </h2>
          <p className="mt-1 text-sm leading-5">{t('description')}</p>
          {copyState === 'copied' ? (
            <p role="status" className="mt-1 text-sm font-medium">
              {t('copied')}
            </p>
          ) : null}
          {copyState === 'failed' ? (
            <p role="alert" className="mt-1 text-sm font-medium">
              {t('copyFailed')}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void copyCurrentUrl()}
          className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-amber-100"
        >
          {t('copy')}
        </button>
      </div>
    </aside>
  );
}
```

- [ ] **Step 4: Mount the notice before the header**

In `src/app/[locale]/layout.tsx`, add:

```tsx
import { InAppBrowserNotice } from '@/components/public/in-app-browser-notice';
```

Inside the shell `div`, place the notice between the skip link and header:

```tsx
                <a
                  href="#main-content"
                  className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-neutral-950 focus:px-4 focus:py-2 focus:text-white"
                >
                  {t('skipToContent')}
                </a>
                <InAppBrowserNotice />
                <SiteHeader />
```

- [ ] **Step 5: Run the notice/accessibility tests and verify GREEN**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium --grep "in-app browser notice|keyboard and mobile shell"
```

Expected: PASS for exact URL copying, clipboard failure text, desktop non-detection, skip-link focus transfer, visible focus, and mobile overflow.

- [ ] **Step 6: Run the complete focused T-08 Chromium suite**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium
```

Expected: PASS for every T-08 shell test with no external browser request escaping the route boundary.

---

## Plan Self-Review

- **Spec coverage:** §1 and §10 boundaries map to Tasks 1–5; §3 static rendering maps to Task 2; §5.1 maps to Task 2; §5.2 maps to Tasks 3–5; §5.3 maps to Tasks 2, 3, and 5; §11 maps to callback sanitization, provider filtering, sanitized errors, and local-only E2E; §12 and §13 map to Task 6.
- **User-story coverage:** US-05 AC1/AC2 are covered by locale switching and existing middleware behavior; US-08 AC1/AC2 reuse the unchanged configured Auth.js providers and minimum scopes; US-08 AC3/AC4 are covered by the X fallback and embedded-browser notice. US-05 D42 content AC3/AC4 remain T-10 work and are not implemented here.
- **Hreflang scope:** T-08 emits complete homepage `en`, `zh-Hans`, and `x-default` alternates with an absolute `metadataBase`; T-12 adds route-specific detail/methodology/legal alternates without replacing the global base.
- **Provider compatibility:** the plan uses the public next-intl provider export, the installed Auth.js `redirectTo` option, and the existing provider ID `twitter` for X. It does not modify auth routes or assume OAuth credentials are present.
- **Type consistency:** `sanitizeCallbackPath`, `isInAppBrowser`, `openLogin`, `LoginDialog`, `SiteHeader`, `SiteFooter`, `LanguageSwitch`, and `InAppBrowserNotice` use the same signatures in implementation, interfaces, and tests.
- **Accessibility coverage:** native dialog semantics, initial/restored focus, Escape/backdrop close, disabled pending actions, skip navigation, visible focus, accessible names, live status/error text, and mobile overflow all have focused Chromium assertions.
- **Data/security boundary:** no server session is read in the layout, no token/session/email is put in a URL or storage, no raw auth error is rendered, and no schema, API contract, database, ranking, audit, or adapter file is changed.
- **Execution boundary:** there are no dependency-install, worktree, commit, push, deployment, system-setting, or real-credential steps.
- **Concreteness check:** every implementation step contains exact file content or an exact replacement, every new pure function has executable tests, and every command has an expected result.

---

### Task 6: Verify T-08 and review the final file boundary

**Files:**
- Verify only: all files listed in the File Structure.
- Do not modify the approved spec, protected shared files, auth implementation, or unrelated work.

**Interfaces:**
- Consumes: completed Tasks 1–5.
- Produces: a fully verified T-08 implementation with recorded command results and no commit.

- [ ] **Step 1: Run focused pure-function tests**

Run:

```bash
pnpm exec vitest run tests/unit/callback-path.test.ts tests/unit/in-app-browser.test.ts
```

Expected: PASS with zero failures.

- [ ] **Step 2: Run type checking**

Run:

```bash
pnpm typecheck
```

Expected: exit 0 with no TypeScript errors, including the Playwright config/spec and all client component props.

- [ ] **Step 3: Run lint**

Run:

```bash
pnpm lint
```

Expected: exit 0 with no errors or warnings from the new components, tests, or configuration.

- [ ] **Step 4: Run the full Vitest suite**

Run:

```bash
pnpm test
```

Expected: exit 0; all existing and new unit/integration tests pass.

- [ ] **Step 5: Run coverage**

Run:

```bash
pnpm test:coverage
```

Expected: exit 0; all configured 90% lines/functions/statements/branches thresholds remain satisfied.

- [ ] **Step 6: Run the compliance gate**

Run:

```bash
pnpm check:compliance
```

Expected: `Compliance check passed: no banned guarantee wording found.`

- [ ] **Step 7: Run the production build**

Run:

```bash
NEXT_TELEMETRY_DISABLED=1 SENTRY_DSN= NEXT_PUBLIC_SENTRY_DSN= SENTRY_AUTH_TOKEN= pnpm build
```

Expected: exit 0; `/en/` and `/zh/` prerender without a server session read, missing client-provider configuration, telemetry, or Sentry source-map upload.

- [ ] **Step 8: Check whitespace and protected-file boundaries**

Run:

```bash
git diff --check
git diff -- prisma/schema.prisma src/types/api-contract.ts AGENTS.md ARCHITECTURE.md STATE_MACHINES.md
git status --short
```

Expected: `git diff --check` prints nothing; the protected-file diff prints nothing; status contains only the T-08 files listed in this plan and pre-existing shared-worktree changes, with no `.env`, credential, generated-secret, or unrelated file.

- [ ] **Step 9: Review the final layout and provider wiring**

Read `src/app/[locale]/layout.tsx`, `src/components/public/login-dialog-provider.tsx`, and `src/components/public/login-dialog.tsx`. Confirm all of the following:

```text
- No auth() or getServerSession() call exists in the locale layout.
- SessionProvider wraps NextIntlClientProvider without a session prop.
- NextIntlClientProvider receives locale, messages, and timeZone="UTC".
- LoginDialogProvider owns the single mounted LoginDialog instance.
- Header login opens the provider, which captures the current same-locale path before mounting the dialog.
- signIn receives redirectTo from sanitizeCallbackPath.
- Only github and twitter provider IDs can render login buttons.
- The layout contains SiteHeader, SiteFooter, and InAppBrowserNotice exactly once.
```

Expected: every statement is true; any mismatch is fixed with a failing focused test before re-running the affected gates.

- [ ] **Step 10: Run the final focused Chromium E2E verification**

Run:

```bash
pnpm test:e2e -- tests/e2e/global-layout.spec.ts --project=chromium
```

Expected: every T-08 test passes in Chromium; Playwright starts and stops only the project-local `127.0.0.1:3000` dev server, Auth.js/OAuth traffic is mocked, external browser requests are blocked, and no Firefox/WebKit browser or new dependency is used.
