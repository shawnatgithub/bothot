import { expect, test } from '@playwright/test';
import { databaseSkipReason, hasE2EDatabase } from './database-availability';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';
import {
  mockInstallation,
  mockSquareSession,
  squareSession,
} from './fixtures/square';

test.beforeEach(async ({ context, page, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
  await mockSquareSession(page, null);
});

test('renders English mocked cards, categories, badges, and direct x.ai links', async ({ page, baseURL }) => {
  test.skip(!hasE2EDatabase, databaseSkipReason);
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{
        ...botItem('square-bot', 1),
        name: 'Research Helper',
        summary: 'A real public summary.',
        category: { key: 'research', name: 'Research' },
      }],
      collapsedRedItems: [{ ...botItem('square-red', null), name: 'Risky Helper' }],
    }),
  }));

  await page.goto('/en/square?q=marketplace');
  await expect(page.getByRole('heading', { level: 1, name: 'Bot Square', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const description = page.getByRole('region', { name: 'Bot Square', exact: true })
    .getByText('Discover categorized public Bots, review their audit labels, and manage your MyBots list.', { exact: true });
  await expect(description).toHaveCount(1);
  await expect(description).toBeVisible();
  await expect(page.getByRole('img', { name: 'Robotic arm assembling space telescope mirrors' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ranked Bots', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'High-risk Bots', exact: true })).toBeVisible();

  const card = page.locator('[data-bot-id="square-bot"]');
  await expect(card.getByRole('link', { name: 'Research Helper', exact: true }))
    .toHaveAttribute('href', '/en/bots/square-bot');
  await expect(card).toContainText('A real public summary.');
  await expect(card).toContainText('Research');
  await expect(card).toContainText('Gmail');
  await expect(card).toContainText('BotHot Audit · Low Risk');
  await expect(card.getByRole('link', { name: 'Install on x.ai', exact: true }))
    .toHaveAttribute('href', 'https://x.ai/bot/square-bot');

  const red = page.locator('[data-bot-id="square-red"]');
  await expect(red).toContainText('BotHot Audit · High Risk');
  await expect(red).toContainText('Not ranked');
  await expect(page.getByText('High-risk Bots are shown separately and are not ranked.')).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/square`);
  await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', `${baseURL}/zh/square`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');

  const category = page.getByRole('combobox', { name: 'Category', exact: true });
  await expect(category).toBeEnabled();
  expect(await category.locator('option').count()).toBeGreaterThan(1);
});

test('renders localized Chinese marketplace copy, cards, and machine-translation label', async ({ page, baseURL }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{
        ...botItem('zh-square-bot', 2, 'yellow'),
        name: '中文助手',
        summary: '这是机器翻译的公开摘要。',
        isSummaryMachineTranslated: true,
        category: { key: 'research', name: '研究' },
      }],
      collapsedRedItems: [],
      collapsedRedTotal: 0,
    }),
  }));

  await page.goto('/zh/square?q=中文');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(page.getByRole('heading', { level: 1, name: 'Bot 广场', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: '机械臂组装太空望远镜镜片' })).toBeVisible();
  const card = page.locator('[data-bot-id="zh-square-bot"]');
  await expect(card.getByRole('link', { name: '中文助手', exact: true }))
    .toHaveAttribute('href', '/zh/bots/zh-square-bot');
  await expect(card).toContainText('机器翻译');
  await expect(card).toContainText('研究');
  await expect(card).toContainText('BotHot 审计 · 中风险');
  await expect(card.getByRole('link', { name: '在 x.ai 安装', exact: true }))
    .toHaveAttribute('href', 'https://x.ai/bot/zh-square-bot');
  await expect(card.getByRole('button', { name: '添加到我的 Bot', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/zh/square`);
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', `${baseURL}/en/square`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
});

for (const search of ['?q=', '?q=%20', '?category=', '?safetyLevel=', '?page=1']) {
  test(`marks empty or default-valued Square query ${search} as noindex`, async ({ page, baseURL }) => {
    if (!baseURL) throw new Error('Playwright baseURL is required');
    await mockLeaderboard(page, () => ({ body: boardDto() }));

    await page.goto(`/en/square${search}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Bot Square', exact: true })).toBeVisible();
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/square`);
  });
}

test('navigates search, category, risk, and unified page with bounded requests and noindex metadata', async ({ page, baseURL }) => {
  test.skip(!hasE2EDatabase, databaseSkipReason);
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    return { body: boardDto({ total: 30, hasMore: true }) };
  });

  await page.goto('/en/square?q=initial');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  const filters = page.getByRole('region', { name: 'Square filters', exact: true });
  const search = filters.getByRole('searchbox', { name: 'Search Bots', exact: true });
  await search.fill('mail');
  await expect.poll(() => requests.at(-1)?.searchParams.get('q')).toBe('mail');
  await expect(page).toHaveURL(/q=mail/);

  await filters.getByRole('combobox', { name: 'Category', exact: true }).selectOption('office');
  await expect.poll(() => requests.at(-1)?.searchParams.get('category')).toBe('office');
  await filters.getByRole('combobox', { name: 'Risk level', exact: true }).selectOption('red');
  await expect.poll(() => requests.at(-1)?.searchParams.get('safetyLevel')).toBe('red');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('page')).toBe('2');
  const latest = requests.at(-1)!;
  expect(latest.searchParams.get('redPage')).toBe('2');
  expect(latest.searchParams.get('pageSize')).toBe('12');
  expect(latest.searchParams.get('q')).toBe('mail');
  expect(latest.searchParams.get('category')).toBe('office');
  expect(latest.searchParams.get('safetyLevel')).toBe('red');
  expect(latest.searchParams.get('userId')).toBeNull();
  expect(latest.searchParams.get('role')).toBeNull();
  expect(latest.searchParams.get('redPage')).toBe(latest.searchParams.get('page'));
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/square`);
});

test('ignores identity overrides in the visible URL and outbound leaderboard request', async ({ page }) => {
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    return { body: boardDto() };
  });

  await page.goto('/en/square?page=2&userId=private-user&role=admin&identity=other');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/square\?page=2$/);
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  for (const key of ['userId', 'role', 'identity']) {
    expect(requests.at(-1)?.searchParams.get(key)).toBeNull();
  }
  await expect(page.locator('body')).not.toContainText('private-user');
});

test('enables unified Next when only the high-risk section has another page', async ({ page }) => {
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    return {
      body: boardDto({
        items: [],
        collapsedRedItems: [botItem('red-only', null)],
        total: 0,
        hasMore: false,
        collapsedRedTotal: 13,
        collapsedRedHasMore: true,
      }),
    };
  });

  await page.goto('/en/square?q=red-only');
  await expect(page.getByText('13 public Bots', { exact: true })).toBeVisible();
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(next).toBeEnabled();
  await next.click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('page')).toBe('2');
  expect(requests.at(-1)?.searchParams.get('redPage')).toBe('2');
});

test('opens login for anonymous Add and sends no installation request', async ({ page }) => {
  const writes: unknown[] = [];
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await mockInstallation(page, (_slug, payload) => {
    writes.push(payload);
    return { body: { botId: 'bot-1', active: payload.active } };
  });

  await page.goto('/en/square?q=anonymous');
  const card = page.locator('[data-bot-id="bot-1"]');
  const add = card.getByRole('button', { name: 'Add to My Bots', exact: true });
  await expect(add).toBeEnabled();
  await add.click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  expect(writes).toHaveLength(0);
  await expect(add).toHaveAttribute('aria-pressed', 'false');
});

test('optimistically adds and removes after authenticated state hydration', async ({ page }) => {
  await mockSquareSession(page, squareSession('user-1'));
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const writes: { slug: string; payload: { active: boolean } }[] = [];
  await mockInstallation(page, async (slug, payload) => {
    writes.push({ slug, payload });
    await gate;
    return { body: { botId: 'bot-1', active: payload.active } };
  });

  await page.goto('/en/square?q=install');
  const card = page.locator('[data-bot-id="bot-1"]');
  const add = card.getByRole('button', { name: 'Add to My Bots', exact: true });
  await expect(add).toBeEnabled();
  await add.click();
  const remove = card.getByRole('button', { name: 'Remove from My Bots', exact: true });
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  await expect(remove).toHaveAttribute('aria-busy', 'true');
  await expect(remove).toBeDisabled();
  expect(writes).toEqual([{ slug: 'bot-1', payload: { active: true } }]);

  release?.();
  await expect(remove).toBeEnabled();
  await expect(remove).toHaveAttribute('aria-busy', 'false');
  await remove.click();
  await expect(add).toHaveAttribute('aria-pressed', 'false');
  expect(writes.at(-1)).toEqual({ slug: 'bot-1', payload: { active: false } });
  await expect(add).toBeEnabled();
});

test('rolls back failed installation and announces only sanitized localized copy', async ({ page }) => {
  await mockSquareSession(page, squareSession('user-1'));
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await mockInstallation(page, () => ({
    status: 500,
    body: { error: { code: 'internal_error', message: 'private database detail' } },
  }));

  await page.goto('/en/square?q=install-error');
  const card = page.locator('[data-bot-id="bot-1"]');
  await card.getByRole('button', { name: 'Add to My Bots', exact: true }).click();

  await expect(card.getByRole('alert')).toContainText('MyBots could not be updated. Please try again.');
  await expect(card.getByRole('button', { name: 'Add to My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'false');
  await expect(card).not.toContainText('private database detail');
});

test('opens login and rolls back when installation returns 401', async ({ page }) => {
  await mockSquareSession(page, squareSession('user-1'));
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await mockInstallation(page, () => ({
    status: 401,
    body: { error: { code: 'unauthenticated', message: 'expired' } },
  }));

  await page.goto('/en/square?q=install-401');
  const card = page.locator('[data-bot-id="bot-1"]');
  await card.getByRole('button', { name: 'Add to My Bots', exact: true }).click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add to My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'false');
});

test('uses direct official navigation and a nonblocking outbound beacon', async ({ page, context }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await context.route('https://x.ai/bot/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Mock official install page</title>',
  }));
  let beaconPayload: unknown;
  await page.route('**/api/v1/track/outbound', async (route) => {
    beaconPayload = route.request().postDataJSON();
    await route.fulfill({ status: 204, body: '' });
  });

  await page.goto('/en/square?q=install');
  const link = page.locator('[data-bot-id="bot-1"]').getByRole('link', { name: 'Install on x.ai', exact: true });
  await expect(link).toHaveAttribute('href', 'https://x.ai/bot/bot-1');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);

  await expect.poll(() => beaconPayload).toMatchObject({
    botId: 'bot-1',
    sourcePage: 'board',
    boardType: 'all_time',
    rankPosition: 1,
    navSource: 'search',
    locale: 'en',
  });
  expect(new URL(popup.url()).href).toBe('https://x.ai/bot/bot-1');
  await popup.close();
});

test('continues official navigation when outbound tracking fails', async ({ page, context }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await context.route('https://x.ai/bot/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Mock official install page</title>',
  }));
  await page.route('**/api/v1/track/outbound', (route) => route.abort());

  await page.goto('/en/square?q=install');
  const link = page.locator('[data-bot-id="bot-1"]').getByRole('link', { name: 'Install on x.ai', exact: true });
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);

  await expect.poll(() => popup.url()).toBe('https://x.ai/bot/bot-1');
  await popup.close();
});

for (const viewport of [
  { width: 1440, height: 900, columns: 3 },
  { width: 390, height: 844, columns: 1 },
]) {
  test(`keeps a responsive ${viewport.width}px card grid with usable controls and no page overflow`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const long = 'Long'.repeat(70);
    await mockLeaderboard(page, () => ({
      body: boardDto({
        items: Array.from({ length: 6 }, (_, index) => ({
          ...botItem(`layout-${index + 1}`, index + 1),
          name: `${long}-${index + 1}`,
          summary: long,
          authorHandle: long,
          connectors: [{ key: 'long', name: long, icon: 'gmail' }],
          subTags: [long],
        })),
        collapsedRedItems: [],
        collapsedRedTotal: 0,
        total: 6,
      }),
    }));

    await page.goto('/en/square?q=layout');
    await expect(page.locator('[data-bot-id="layout-1"]')).toBeVisible();
    await page.evaluate(async () => { await document.fonts.ready; });
    const metrics = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth,
      gridColumns: getComputedStyle(document.querySelector('[data-square-grid="ranked"]')!).gridTemplateColumns,
    }));
    expect(metrics.documentWidth).toBe(metrics.viewportWidth);
    expect(metrics.bodyWidth).toBe(metrics.viewportWidth);
    expect(metrics.gridColumns.trim().split(/\s+/)).toHaveLength(viewport.columns);

    for (const control of [
      page.getByRole('searchbox', { name: 'Search Bots', exact: true }),
      page.getByRole('combobox', { name: 'Category', exact: true }),
      page.getByRole('combobox', { name: 'Risk level', exact: true }),
      page.locator('[data-bot-id="layout-1"]').getByRole('button', { name: 'Add to My Bots', exact: true }),
      page.locator('[data-bot-id="layout-1"]').getByRole('link', { name: 'Install on x.ai', exact: true }),
    ]) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    await page.getByRole('searchbox', { name: 'Search Bots', exact: true }).focus();
    expect(await page.getByRole('searchbox', { name: 'Search Bots', exact: true }).evaluate(
      (element) => getComputedStyle(element).outlineStyle,
    )).not.toBe('none');
  });
}

test('preserves the shared shell and public Home, Leaderboard, and Profile navigation', async ({ page }) => {
  await page.goto('/en/square');

  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('independent');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Home', exact: true }).first()).toBeVisible();

  await page.getByRole('link', { name: 'Leaderboard', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/leaderboard$/);
  await expect(page.getByRole('heading', { level: 1, name: 'All Bots', exact: true })).toBeVisible();

  // 未登录时 Profile 是登录入口而非链接，路由本身仍可直达。
  await expect(
    page.getByRole('button', { name: 'Profile', exact: true }).first(),
  ).toHaveAttribute('title', 'Sign in to open this page');
  await page.goto('/en/profile');
  await expect(page).toHaveURL(/\/en\/profile$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.getByRole('link', { name: 'Home', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
