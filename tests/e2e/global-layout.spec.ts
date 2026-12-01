import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const LOCAL_ORIGIN = 'http://127.0.0.1:3000';

/** 会话状态决定是否渲染登录入口，需要登录态的用例显式覆盖 beforeEach 的空会话。 */
async function mockAuthenticatedSession(context: BrowserContext) {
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
}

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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Independent Grok Bot rankings and audits',
    );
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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('独立 Grok Bot 排行榜与审计');
    await expect(page).toHaveTitle(/独立 Grok Bot 排行榜与审计/);
  });
});

test.describe('public navigation', () => {
  test('renders localized primary links and the independent footer', async ({ page }) => {
    await page.goto('/en/');

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: 'BotHot home' })).toHaveAttribute(
      'href',
      /^\/en\/?$/,
    );
    const primaryNavigation = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(page.locator('[data-site-bar]')).toHaveCSS('max-width', '1280px');
    const primaryLinks = [
      ['Home', '/en'],
      ['Leaderboard', '/en/leaderboard'],
      ['Bot Square', '/en/square'],
    ] as const;
    for (const [name, href] of primaryLinks) {
      await expect(primaryNavigation.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
    }
    for (const name of ['My Bots', 'Profile']) {
      const entry = primaryNavigation.getByRole('button', { name, exact: true });
      await expect(entry).toHaveCount(1);
      await expect(entry).toHaveAttribute('title', 'Sign in to open this page');
    }
    await expect(primaryNavigation.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const discoverToggle = page.getByRole('banner').locator('summary');
    await expect(discoverToggle).toHaveText('Discover');
    await discoverToggle.click();
    const discoverNav = page.getByRole('banner').getByRole('navigation', { name: 'Discover' });
    for (const [name, href] of [
      ['New', '/en/new'],
      ['Trending', '/en/trending'],
      ['Newsroom', '/en/news'],
      ['Audit methodology', '/en/methodology'],
    ] as const) {
      await expect(discoverNav.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
    }

    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText('BotHot is an independent third-party website');
    await expect(footer).toContainText('not a safety guarantee');
    const footerDiscover = footer.getByRole('navigation', { name: 'Discover' });
    await expect(footerDiscover.getByRole('link', { name: 'Newsroom' })).toHaveAttribute('href', '/en/news');
    await expect(footer.getByRole('link', { name: 'Submit a Bot' })).toHaveAttribute('href', '/en/submit');
    await expect(footerDiscover.getByRole('link', { name: 'Audit methodology', exact: true })).toHaveAttribute(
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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('独立 Grok Bot 排行榜与审计');
    expect(page.url()).not.toContain('callbackUrl');
    expect(page.url()).not.toContain('example.test');
  });

  test('marks Profile current on the existing account route without making Home current', async ({ context, page }) => {
    await mockAuthenticatedSession(context);
    await page.goto('/en/me');

    const primaryNavigation = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(primaryNavigation.getByRole('link', { name: 'Profile', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(primaryNavigation.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('marks Profile current on the canonical account route', async ({ context, page }) => {
    await mockAuthenticatedSession(context);
    await page.goto('/en/profile');

    const primaryNavigation = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(primaryNavigation.getByRole('link', { name: 'Profile', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(primaryNavigation.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('prompts the login dialog from session-only entries without leaving the page', async ({ page }) => {
    await mockProviders(page, ['github']);
    await page.goto('/en/leaderboard');
    const originalUrl = page.url();

    const myBotsEntry = page.getByRole('button', { name: 'My Bots', exact: true }).first();
    await expect(myBotsEntry).toHaveAttribute('title', 'Sign in to open this page');
    await myBotsEntry.click();

    const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
    await expect(page).toHaveURL(originalUrl);
  });

  test('submits command palette search to the localized leaderboard with the q contract', async ({ page }) => {
    await page.route('**/api/v1/leaderboard*', (route) => route.fulfill({ json: { items: [] } }));
    await page.goto('/zh/');

    await page.getByRole('button', { name: '打开搜索' }).click();
    const search = page.getByRole('combobox', { name: '搜索 BotHot' });
    await expect(search).toHaveAttribute('maxlength', '100');
    await search.fill('github');
    await search.press('Enter');

    // 候选面板走 router.push，落地页必须是真实榜单并接住 q 参数。
    await page.waitForURL('**/zh/leaderboard?q=github');
    await expect(page.locator('#board-search')).toHaveValue('github');
  });
});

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

  await page.route(new RegExp(`/api/auth/signin/${provider}(?:\\?.*)?$`), async (route) => {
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

test.describe('login dialog', () => {
  test('opens anonymous login without navigating or writing', async ({ page }) => {
    await mockProviders(page, []);
    const writes: string[] = [];
    page.on('request', (request) => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        writes.push(`${request.method()} ${request.url()}`);
      }
    });
    await page.goto('/en/');
    const originalUrl = page.url();

    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
    await expect(page).toHaveURL(originalUrl);
    expect(writes).toEqual([]);
  });

  test('hydrates an authenticated session into an account entry', async ({ context, page }) => {
    await mockAuthenticatedSession(context);

    await page.goto('/en/');

    await expect(page.getByRole('link', { name: 'Account', exact: true })).toHaveAttribute(
      'href',
      '/en/profile',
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
    await page.route(/\/api\/auth\/signin\/github(?:\?.*)?$/, (route) => route.abort('failed'));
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

  test('opens an accessible full-screen mobile menu and keeps the shell within the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/zh/');

    const menuButton = page.getByRole('button', { name: '打开导航菜单' });
    await expect(menuButton).toHaveAttribute('aria-controls', 'mobile-navigation');
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    await menuButton.click();

    const menu = page.getByRole('dialog', { name: '导航菜单' });
    const closeButton = menu.getByRole('button', { name: '关闭导航菜单' });
    await expect(menu).toBeVisible();
    await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    await expect(closeButton).toBeFocused();

    const primaryNavigation = menu.getByRole('navigation', { name: '主导航' });
    const primaryLinks = [
      ['首页', '/zh'],
      ['排行榜', '/zh/leaderboard'],
      ['Bot 广场', '/zh/square'],
    ] as const;
    for (const [name, href] of primaryLinks) {
      await expect(primaryNavigation.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
    }
    for (const name of ['我的 Bot', '个人资料']) {
      const entry = primaryNavigation.getByRole('button', { name, exact: true });
      await expect(entry).toHaveCount(1);
      await expect(entry).toHaveAttribute('title', '登录后可打开此页面');
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(menuButton).toBeFocused();
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(menuButton).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('keeps desktop navigation reachable in short viewports', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.goto('/en/');

    await page.getByRole('banner').locator('summary').click();
    const methodology = page
      .getByRole('banner')
      .getByRole('navigation', { name: 'Discover' })
      .getByRole('link', { name: 'Audit methodology' });
    await methodology.scrollIntoViewIfNeeded();
    await expect(methodology).toBeInViewport();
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
