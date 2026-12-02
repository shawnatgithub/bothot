import { expect, test, type Page } from '@playwright/test';
import type { MyBotsResponseDTO, MyBotsView } from '@/types/api-contract';
import { databaseSkipReason, hasE2EDatabase } from './database-availability';
import { blockExternalRequests } from './fixtures/leaderboard';
import {
  mockMyBots,
  mockMyBotsSessionTransitions,
  myBotsBot,
  myBotsDeveloper,
  myBotsResponse,
  myBotsSession,
} from './fixtures/my-bots';

const MY_BOTS = /\/api\/v1\/my-bots(?:\?.*)?$/;
const INSTALLATION = /\/api\/v1\/bots\/[^/]+\/installation$/;
const BOOKMARK = /\/api\/v1\/bots\/[^/]+\/bookmark$/;
const FOLLOW = /\/api\/v1\/developer-follows$/;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

async function authenticated(page: Page) {
  await mockMyBotsSessionTransitions(page, myBotsSession());
}

async function mockProviders(page: Page) {
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: {} }));
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('EN/ZH anonymous loading sends no private request, then sign-in opens the login dialog and transitions to data', async ({ page }) => {
  const gate = deferred<void>();
  let session: ReturnType<typeof myBotsSession> | null = null;
  await page.route('**/api/auth/session', async (route) => {
    await gate.promise;
    await route.fulfill({ json: session });
  });
  await mockProviders(page);
  let privateRequests = 0;
  await page.route(MY_BOTS, (route) => {
    privateRequests += 1;
    return route.fulfill({ json: myBotsResponse('installed') });
  });

  await page.goto('/en/my-bots');
  await expect(page.getByRole('heading', { level: 1, name: 'My Bots' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Loading My Bots');
  expect(privateRequests).toBe(0);
  gate.resolve();
  await expect(page.getByRole('button', { name: 'Sign in to view My Bots' })).toBeVisible();
  expect(privateRequests).toBe(0);

  await page.getByRole('button', { name: 'Sign in to view My Bots' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  session = myBotsSession();
  await page.evaluate(() => {
    const channel = new BroadcastChannel('next-auth');
    channel.postMessage({ event: 'storage', data: { trigger: 'getSession' } });
    channel.close();
  });
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toBeVisible();
  expect(privateRequests).toBe(1);

  session = null;
  await page.goto('/zh/my-bots');
  await expect(page.getByRole('heading', { level: 1, name: '我的 Bot' })).toBeVisible();
  await expect(page.getByRole('button', { name: '登录后查看我的 Bot' })).toBeVisible();
});

test('renders all four real view models in EN/ZH and sends only view/locale/page/pageSize', async ({ page }) => {
  await authenticated(page);
  const requests = await mockMyBots(page, (url) => ({
    body: myBotsResponse(url.searchParams.get('view') as MyBotsView),
  }));
  await page.goto('/en/my-bots');
  await expect(page.getByRole('tab', { name: 'My Bots', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Created', exact: true }).click();
  await expect(page.getByRole('link', { name: 'created Bot', exact: true })).toBeVisible();
  await expect(page.locator('[data-bot-id="id-created-bot"]')).not.toContainText('Remove bookmark');
  await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();
  await page.getByRole('tab', { name: 'Developers', exact: true }).click();
  await expect(page.getByText('@octo_author', { exact: true })).toBeVisible();
  await expect(page.getByText('Following a developer is a manual preference in BotHot. It does not confirm identity, authorship, or any relationship with BotHot.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unfollow' })).toBeVisible();
  await expect(page.locator('[data-developer-provider] a')).toHaveCount(0);

  await page.goto('/zh/my-bots?view=created');
  await expect(page.getByRole('tab', { name: '创建', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'created Bot', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: '我的 Bot', exact: true }).click();
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: '收藏', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消收藏' })).toBeVisible();
  await page.getByRole('tab', { name: '开发者', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消关注' })).toBeVisible();

  for (const url of requests) {
    expect([...url.searchParams.keys()].sort()).toEqual(['locale', 'pageSize', 'view']);
    expect(url.searchParams.get('pageSize')).toBe('20');
    expect(url.searchParams.get('userId')).toBeNull();
    expect(url.searchParams.get('role')).toBeNull();
  }
});

test('supports keyboard tabs, shareable URLs, popstate, and deterministic invalid-query fallback', async ({ page }) => {
  await authenticated(page);
  const requests = await mockMyBots(page, (url) => ({ body: myBotsResponse(url.searchParams.get('view') as MyBotsView) }));
  await page.goto('/en/my-bots');
  const installed = page.getByRole('tab', { name: 'My Bots', exact: true });
  const created = page.getByRole('tab', { name: 'Created', exact: true });
  const bookmarks = page.getByRole('tab', { name: 'Bookmarks', exact: true });
  const developers = page.getByRole('tab', { name: 'Developers', exact: true });
  await installed.focus();
  await installed.press('ArrowRight');
  await expect(bookmarks).toBeFocused();
  await expect(page).toHaveURL(/view=bookmarked/);
  await bookmarks.press('End');
  await expect(developers).toBeFocused();
  await expect(page).toHaveURL(/view=developers/);
  await developers.press('Home');
  await expect(created).toBeFocused();
  await expect(page).toHaveURL(/view=created/);
  await created.press('ArrowLeft');
  await expect(developers).toBeFocused();
  await expect(page).toHaveURL(/view=developers/);

  await page.goBack();
  await expect(created).toBeFocused();
  await expect(page).toHaveURL(/view=created/);
  await page.evaluate(() => window.history.pushState({}, '', '/en/my-bots?view=bookmarked&page=3&userId=private'));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await expect(page.getByRole('tab', { name: 'Bookmarks', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL('/en/my-bots?view=bookmarked&page=3');
  expect(page.url()).not.toContain('private');
  expect(requests.at(-1)?.searchParams.get('page')).toBe('3');

  await page.goto('/en/my-bots?view=invalid&page=0&userId=private&pageSize=50');
  await expect(installed).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL('/en/my-bots?view=installed');
  expect(page.url()).not.toContain('private');
  await expect(page.getByRole('tabpanel', { name: 'My Bots', exact: true })).toBeVisible();
});

test('paginates with fixed size and ignores superseded page responses by request identity', async ({ page }) => {
  await authenticated(page);
  const stale = deferred<{ status?: number; body: unknown }>();
  const requests = await mockMyBots(page, async (url) => {
    if (url.searchParams.get('page') === '2') return stale.promise;
    const view = url.searchParams.get('view') as MyBotsView;
    return { body: myBotsResponse(view, view === 'installed' ? { total: 21, hasMore: true } : {}) };
  });
  await page.goto('/en/my-bots');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole('status')).toContainText('Loading My Bots');
  await page.getByRole('tab', { name: 'Created', exact: true }).click();
  await expect(page.getByRole('link', { name: 'created Bot', exact: true })).toBeVisible();
  stale.resolve({ body: myBotsResponse('installed', {
    empty: false, total: 21, hasMore: false,
  }) });
  await expect(page.getByRole('link', { name: 'created Bot', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toHaveCount(0);
  expect(requests.at(-1)?.searchParams.get('view')).toBe('created');
  expect(requests.at(-1)?.searchParams.get('page')).toBeNull();
});

test('clears prior account data on account change and sign-out and ignores stale responses', async ({ page }) => {
  const session = await mockMyBotsSessionTransitions(page, myBotsSession('user-1'));
  const first = deferred<{ status?: number; body: unknown }>();
  let userOneRequests = 0;
  await mockMyBots(page, (url) => {
    const userTwo = url.searchParams.get('locale') === 'zh';
    if (!userTwo) {
      userOneRequests += 1;
      return first.promise;
    }
    return { body: myBotsResponse('installed', { empty: false }) };
  });
  await page.goto('/en/my-bots');
  await expect.poll(() => userOneRequests).toBe(1);
  session.setSession(myBotsSession('user-2'));
  await session.refetch();
  await expect(page.getByRole('status')).toContainText('Loading My Bots');
  await page.getByRole('button', { name: '中文', exact: true }).click();
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toBeVisible();
  first.resolve({ body: myBotsResponse('installed', { empty: false }) });
  await expect(page.getByRole('link', { name: 'installed Bot', exact: true })).toBeVisible();
  session.setSession(null);
  await session.refetch();
  await expect(page.getByRole('button', { name: '登录后查看我的 Bot' })).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
});

test('Created installation toggles in place, prevents duplicates, rolls back, and leaves state unchanged on 401', async ({ page }) => {
  await authenticated(page);
  await mockMyBots(page, () => ({ body: myBotsResponse('created') }));
  const gate = deferred<{ status?: number; body: unknown }>();
  const payloads: Array<{ active: boolean }> = [];
  await page.route(INSTALLATION, async (route) => {
    payloads.push(route.request().postDataJSON());
    const result = await gate.promise;
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
  await page.goto('/en/my-bots?view=created');
  const add = page.getByRole('button', { name: 'Add to My Bots', exact: true });
  await add.click();
  await expect(page.getByRole('button', { name: 'Remove from My Bots', exact: true })).toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Remove from My Bots', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  expect(payloads).toEqual([{ active: true }]);
  gate.resolve({ body: { botId: 'id-created-bot', active: true } });
  await expect(page.getByRole('button', { name: 'Remove from My Bots', exact: true })).toHaveAttribute('aria-busy', 'false');

  await page.unroute(INSTALLATION);
  await page.route(INSTALLATION, (route) => route.fulfill({ status: 500, json: { error: { code: 'internal_error' } } }));
  await page.getByRole('button', { name: 'Remove from My Bots', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('MyBots could not be updated');
  await expect(page.getByRole('button', { name: 'Remove from My Bots', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.unroute(INSTALLATION);
  await mockProviders(page);
  await page.route(INSTALLATION, (route) => route.fulfill({ status: 401, json: { error: { code: 'unauthenticated' } } }));
  await page.getByRole('button', { name: 'Remove from My Bots', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove from My Bots', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Installed Remove hides optimistically, updates totals, restores on failure, and retreats after last-item success', async ({ page }) => {
  await authenticated(page);
  let pageNumber = 1;
  await mockMyBots(page, (url) => {
    pageNumber = Number(url.searchParams.get('page') ?? '1');
    return { body: myBotsResponse('installed', {
      empty: false, total: pageNumber === 1 ? 21 : 21, hasMore: pageNumber === 1,
    }) };
  });
  const firstGate = deferred<{ status?: number; body: unknown }>();
  await page.route(INSTALLATION, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ active: false });
    const result = await firstGate.promise;
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
  await page.goto('/en/my-bots');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove from My Bots', exact: true }).click();
  await expect(page.locator('[data-bot-id="id-installed-bot"]')).toBeHidden();
  await expect(page.getByText('20 Bots', { exact: true })).toBeVisible();
  firstGate.resolve({ status: 500, body: { error: { code: 'internal_error' } } });
  await expect(page.locator('[data-bot-id="id-installed-bot"]')).toBeVisible();
  await expect(page.getByText('21 Bots', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/page=2/);

  await page.unroute(INSTALLATION);
  await page.route(INSTALLATION, (route) => route.fulfill({ json: { botId: 'id-installed-bot', active: false } }));
  await page.getByRole('button', { name: 'Remove from My Bots', exact: true }).click();
  await expect(page).toHaveURL('/en/my-bots?view=installed');
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();
  await expect(page.locator('[data-bot-id="id-installed-bot"]')).toBeVisible();
  expect(pageNumber).toBe(1);
});

test('Bookmarked removal sends active false, updates totals, and rolls back exactly on failure', async ({ page }) => {
  await authenticated(page);
  await mockMyBots(page, () => ({
    body: {
      items: [myBotsBot('bookmarked')],
      total: 2,
      hasMore: true,
    } satisfies MyBotsResponseDTO,
  }));
  const gate = deferred<{ status?: number; body: unknown }>();
  const payloads: unknown[] = [];
  await page.route(BOOKMARK, async (route) => {
    payloads.push(route.request().postDataJSON());
    const result = await gate.promise;
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
  await page.goto('/en/my-bots?view=bookmarked');
  await page.getByRole('button', { name: 'Remove bookmark' }).first().click();
  await expect(page.locator('[data-bot-id="id-bookmarked-bot"]')).toHaveCount(0);
  await expect(page.getByText('1 Bots', { exact: true })).toBeVisible();
  await expect(page.getByText('You have no bookmarks yet.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No items on this page. Use Previous or Next to browse the remaining list.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  expect(payloads).toEqual([{ active: false }]);
  gate.resolve({ status: 500, body: { error: { code: 'internal_error', message: 'PRIVATE DETAIL' } } });
  await expect(page.locator('[data-bot-id="id-bookmarked-bot"]')).toBeVisible();
  await expect(page.getByText('2 Bots', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('The action could not be completed');
  await expect(page.locator('body')).not.toContainText('PRIVATE DETAIL');
});

test('Bookmarked removal keeps a confirmed empty page reachable through Next', async ({ page }) => {
  await authenticated(page);
  await mockMyBots(page, (url) => ({
    body: url.searchParams.get('page') === '2'
      ? {
          items: [myBotsBot('bookmarked', 'remaining-bookmark')],
          total: 1,
          hasMore: false,
        } satisfies MyBotsResponseDTO
      : myBotsResponse('bookmarked', { total: 2, hasMore: true }),
  }));
  const payloads: unknown[] = [];
  await page.route(BOOKMARK, async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { botId: 'id-bookmarked-bot', active: false } });
  });

  await page.goto('/en/my-bots?view=bookmarked');
  await page.getByRole('button', { name: 'Remove bookmark' }).click();
  await expect(page.locator('[data-bot-id="id-bookmarked-bot"]')).toHaveCount(0);
  await expect(page.getByText('1 Bots', { exact: true })).toBeVisible();
  await expect(page.getByText('You have no bookmarks yet.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No items on this page. Use Previous or Next to browse the remaining list.', { exact: true })).toBeVisible();
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(next).toBeEnabled();
  expect(payloads).toEqual([{ active: false }]);

  await next.click();
  await expect(page).toHaveURL('/en/my-bots?view=bookmarked&page=2');
  await expect(page.getByRole('link', { name: 'bookmarked Bot', exact: true })).toBeVisible();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
});

test('Developer Unfollow sends exact normalized identity, removes optimistically, and rolls back', async ({ page }) => {
  await authenticated(page);
  await mockMyBots(page, () => ({ body: myBotsResponse('developers', { total: 2, hasMore: true }) }));
  const gate = deferred<{ status?: number; body: unknown }>();
  const payloads: unknown[] = [];
  await page.route(FOLLOW, async (route) => {
    payloads.push(route.request().postDataJSON());
    const result = await gate.promise;
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
  await page.goto('/en/my-bots?view=developers');
  await page.getByRole('button', { name: 'Unfollow' }).click();
  await expect(page.locator('[data-developer-handle="octo_author"]')).toHaveCount(0);
  await expect(page.getByText('1 developer', { exact: true })).toBeVisible();
  await expect(page.getByText('You are not following any developers yet.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No items on this page. Use Previous or Next to browse the remaining list.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  expect(payloads).toEqual([{ provider: 'github', handle: 'octo_author', active: false }]);
  gate.resolve({ status: 500, body: { error: { code: 'internal_error' } } });
  await expect(page.locator('[data-developer-handle="octo_author"]')).toBeVisible();
  await expect(page.getByText('2 developers', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
});

test('Follow normalizes the public handle, prevents duplicates, and reloads real developer data', async ({ page }) => {
  await authenticated(page);
  let followed = false;
  const requests = await mockMyBots(page, () => ({
    body: {
      items: [
        myBotsDeveloper(),
        ...(followed ? [myBotsDeveloper({
          provider: 'x', handle: 'new_dev', followedAt: '2026-11-02T00:00:00.000Z', botCount: 0,
        })] : []),
      ],
      total: followed ? 2 : 1,
      hasMore: false,
    } satisfies MyBotsResponseDTO,
  }));
  const gate = deferred<{ status?: number; body: unknown }>();
  const payloads: unknown[] = [];
  await page.route(FOLLOW, async (route) => {
    payloads.push(route.request().postDataJSON());
    const result = await gate.promise;
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });

  await page.goto('/en/my-bots?view=developers');
  const form = page.getByRole('form', { name: 'Follow a developer', exact: true });
  await form.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('x');
  const handle = form.getByRole('textbox', { name: 'Developer handle', exact: true });
  await handle.fill(' @New_Dev ');
  const submit = form.getByRole('button', { name: 'Follow developer', exact: true });
  await submit.click();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAttribute('aria-busy', 'true');
  expect(payloads).toEqual([{ provider: 'x', handle: 'new_dev', active: true }]);
  await form.evaluate((element: HTMLFormElement) => element.requestSubmit());
  expect(payloads).toHaveLength(1);

  followed = true;
  gate.resolve({ body: { provider: 'x', handle: 'new_dev', active: true } });
  await expect(handle).toHaveValue('');
  await expect(page.getByText('@new_dev', { exact: true })).toBeVisible();
  await expect(page.getByText('2 developers', { exact: true })).toBeVisible();
  await expect(submit).toHaveAttribute('aria-busy', 'false');
  expect(requests).toHaveLength(2);
  expect(requests.at(-1)?.searchParams.get('view')).toBe('developers');
  await handle.fill('another-dev');
  await expect(submit).toBeEnabled();
});

test('Follow preserves confirmed data and the entered handle on failure and 401', async ({ page }) => {
  await authenticated(page);
  await mockProviders(page);
  await mockMyBots(page, () => ({ body: myBotsResponse('developers') }));
  const payloads: unknown[] = [];
  await page.route(FOLLOW, async (route) => {
    payloads.push(route.request().postDataJSON());
    const attempt = payloads.length;
    await route.fulfill({
      status: attempt === 1 ? 500 : 401,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: attempt === 1 ? 'internal_error' : 'unauthenticated',
          message: attempt === 1 ? 'PRIVATE FOLLOW DETAIL' : 'expired',
        },
      }),
    });
  });

  await page.goto('/en/my-bots?view=developers');
  const handle = page.getByRole('textbox', { name: 'Developer handle', exact: true });
  await handle.fill(' @Retry-Dev ');
  const submit = page.getByRole('button', { name: 'Follow developer', exact: true });
  await submit.click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('The action could not be completed');
  await expect(handle).toHaveValue(' @Retry-Dev ');
  await expect(page.getByText('@octo_author', { exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE FOLLOW DETAIL');

  await submit.click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(handle).toHaveValue(' @Retry-Dev ');
  await expect(page.getByText('@octo_author', { exact: true })).toBeVisible();
  expect(payloads).toEqual([
    { provider: 'github', handle: 'retry-dev', active: true },
    { provider: 'github', handle: 'retry-dev', active: true },
  ]);
});

test('renders distinct bilingual empty states and honest retryable list errors without zero totals', async ({ page }) => {
  await authenticated(page);
  let fail = false;
  await mockMyBots(page, (url) => fail
    ? { status: 500, body: { error: { code: 'internal_error', message: 'PRIVATE DETAIL' } } }
    : { body: myBotsResponse(url.searchParams.get('view') as MyBotsView, { empty: true }) });
  await page.goto('/en/my-bots?view=created');
  await expect(page.getByRole('link', { name: 'Submit a Bot', exact: true })).toHaveAttribute('href', '/en/submit');
  await page.getByRole('tab', { name: 'My Bots', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Browse Bot Square', exact: true })).toHaveAttribute('href', '/en/square');
  await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
  await expect(page.getByRole('link', { name: 'View Leaderboard', exact: true })).toHaveAttribute('href', '/en/leaderboard');
  await page.getByRole('tab', { name: 'Developers', exact: true }).click();
  await expect(page.getByText(/manual preference/)).toBeVisible();

  fail = true;
  await page.goto('/en/my-bots?view=installed');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('My Bots data is unavailable');
  await expect(page.getByText('0 Bots', { exact: true })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('PRIVATE DETAIL');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Browse Bot Square', exact: true })).toBeVisible();

  await page.goto('/zh/my-bots?view=created');
  await expect(page.getByRole('link', { name: '投稿 Bot', exact: true })).toHaveAttribute('href', '/zh/submit');
  await page.getByRole('tab', { name: '开发者', exact: true }).click();
  await expect(page.getByText(/手动关注偏好/)).toBeVisible();
});

test('keeps MyBots noindex/nofollow, canonical-free, and blocked by exact robots boundaries', async ({ page, request, baseURL }) => {
  await mockMyBotsSessionTransitions(page, null);
  for (const locale of ['en', 'zh']) {
    await page.goto(`/${locale}/my-bots`);
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(page.locator('link[rel="canonical"], link[hreflang]')).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  }
  const robots = await request.get('/robots.txt');
  const text = await robots.text();
  for (const rule of ['/en/my-bots$', '/en/my-bots/', '/zh/my-bots$', '/zh/my-bots/']) {
    expect(text).toContain(`Disallow: ${rule}`);
  }
  expect(baseURL).toBe('http://127.0.0.1:3000');
});

test('keeps MyBots pages out of the generated sitemap', async ({ request }) => {
  test.skip(!hasE2EDatabase, databaseSkipReason);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBeTruthy();
  expect(await sitemap.text()).not.toContain('/my-bots');
});

test('uses a desktop grid and mobile single column with wrapping content, large targets, visible focus, and reduced-motion safety', async ({ page }) => {
  await authenticated(page);
  const long = 'a'.repeat(180);
  await mockMyBots(page, () => ({
    body: {
      items: [
        myBotsBot('installed', 'one', { name: long, summary: long }),
        myBotsBot('installed', 'two', { name: 'Second', summary: 'Second summary' }),
        myBotsBot('installed', 'three', { name: 'Third', summary: 'Third summary' }),
      ],
      total: 3,
      hasMore: false,
    } satisfies MyBotsResponseDTO,
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/my-bots');
  const cards = page.locator('[data-my-bots-grid] > li');
  await expect(cards).toHaveCount(3);
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  if (!first || !second) throw new Error('Desktop card geometry unavailable');
  expect(second.x).toBeGreaterThan(first.x + first.width - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const button of await page.getByRole('main').getByRole('button').all()) {
    const box = await button.boundingBox();
    if (box && await button.isVisible()) expect(box.height).toBeGreaterThanOrEqual(44);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileFirst = await cards.nth(0).boundingBox();
  const mobileSecond = await cards.nth(1).boundingBox();
  if (!mobileFirst || !mobileSecond) throw new Error('Mobile card geometry unavailable');
  expect(mobileSecond.y).toBeGreaterThan(mobileFirst.y + mobileFirst.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const tab = page.getByRole('tab', { name: 'My Bots', exact: true });
  await tab.focus();
  expect(await tab.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const duration = await page.getByRole('link', { name: 'Install on x.ai' }).first().evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(duration === '0s' || parseFloat(duration) <= 0.01).toBeTruthy();
});

test('direct official links keep exact attributes and send a nonblocking beacon without identity data', async ({ page }) => {
  await authenticated(page);
  await mockMyBots(page, () => ({ body: myBotsResponse('installed') }));
  await page.goto('/en/my-bots');
  const link = page.getByRole('link', { name: 'Install on x.ai', exact: true });
  await expect(link).toHaveAttribute('href', 'https://x.ai/bot/installed-bot');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');
  const text = await link.evaluate(async (element) => {
    let sent: Blob | null = null;
    Object.defineProperty(navigator, 'sendBeacon', {
      configurable: true,
      value: (_url: string, data: Blob) => { sent = data; return false; },
    });
    element.addEventListener('click', (event) => event.preventDefault(), { once: true });
    (element as HTMLAnchorElement).click();
    return sent ? sent.text() : '';
  });
  expect(text).toBeTruthy();
  expect(JSON.parse(text)).toEqual({
    botId: 'id-installed-bot', sourcePage: 'board', boardType: 'all_time', rankPosition: 3,
    navSource: 'board', locale: 'en',
  });
  expect(text).not.toContain('user-1');
});

test('preserves Me, Profile, Home, Leaderboard, BotSquare, and shared navigation regressions', async ({ page }) => {
  await mockMyBotsSessionTransitions(page, null);
  await page.route('**/api/v1/leaderboard?**', (route) => route.fulfill({
    json: {
      snapshotDate: '2026-11-25', revision: 1, updatedAtUtc: '2026-11-25T00:00:00.000Z',
      boardType: 'all_time', trendingMode: 'closed', xDataCutoffDate: '2026-11-24',
      levelTotals: { green: 0, yellow: 0, gray: 0, red: 0 }, items: [], collapsedRedItems: [],
      total: 0, hasMore: false, collapsedRedTotal: 0, collapsedRedHasMore: false, collapsedRedPage: 1,
    },
  }));
  await page.route('**/api/v1/filters?**', (route) => route.fulfill({
    json: { connectors: [], categories: [] },
  }));
  for (const [path, heading] of [
    ['/en/me', 'Account center'],
    ['/en/profile', 'Account center'],
    ['/en/', 'Independent Grok Bot rankings and audits'],
    ['/en/leaderboard', 'All Bots'],
    ['/en/square', 'Bot Square'],
    ['/en/my-bots', 'My Bots'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  for (const name of ['My Bots', 'Profile']) {
    await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute(
      'title',
      'Sign in to open this page',
    );
  }
  await page.goto('/en/profile');
  await expect(nav.getByRole('button', { name: 'Profile', exact: true })).toBeVisible();
});
