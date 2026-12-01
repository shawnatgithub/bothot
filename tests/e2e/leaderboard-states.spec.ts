import { expect, test, type Page } from '@playwright/test';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

interface TestSession {
  user: { id: string; name: string; role: 'user' };
  expires: string;
}

function testSession(userId: string): TestSession {
  return {
    user: { id: userId, name: `Test User ${userId}`, role: 'user' },
    expires: '2099-01-01T00:00:00.000Z',
  };
}

async function mockSessionTransitions(page: Page, initialSession: TestSession | null) {
  let currentSession = initialSession;
  let requestCount = 0;
  await page.route('**/api/auth/session', async (route) => {
    requestCount += 1;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(currentSession),
    });
  });
  return {
    get current() { return currentSession; },
    get requestCount() { return requestCount; },
    setSession(next: TestSession | null) { currentSession = next; },
    async refetch() {
      await page.evaluate(() => {
        const channel = new BroadcastChannel('next-auth');
        channel.postMessage({ event: 'storage', data: { trigger: 'getSession' } });
        channel.close();
      });
    },
  };
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

for (const scenario of [
  { locale: 'en', unavailable: 'Bot count unavailable', fabricatedZero: '0 bots' },
  { locale: 'zh', unavailable: 'Bot 数量暂不可用', fabricatedZero: '0 个 Bot' },
]) {
  test(`shows localized unavailable counts for a malformed successful ${scenario.locale} leaderboard`, async ({ page }) => {
    const malformedBody: Record<string, unknown> = {
      ...boardDto(),
      levelTotals: { green: 1 },
    };
    delete malformedBody.total;
    await mockLeaderboard(page, () => ({ body: malformedBody }));

    await page.goto(`/${scenario.locale}/leaderboard?q=malformed-counts`);

    await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
    await expect(page.getByText(/NaN/)).toHaveCount(0);
    await expect(page.getByText(scenario.fabricatedZero, { exact: true })).toHaveCount(0);
    await expect(page.getByText(scenario.unavailable, { exact: true })).toHaveCount(1);
  });
}

test('shows a skeleton for a filtered first load and a retryable first-load error', async ({ page }) => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await mockLeaderboard(page, async () => {
    await gate;
    return { body: boardDto() };
  });

  await page.goto('/en/leaderboard?q=slow');
  await expect(page.getByRole('status', { name: 'Loading leaderboard…' })).toBeVisible();
  release?.();
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();

  await mockLeaderboard(page, () => ({
    status: 503,
    body: { error: { code: 'service_unavailable', message: 'private detail' } },
  }));
  await page.goto('/en/leaderboard?q=error');
  await expect(page.getByRole('alert').filter({ hasText: 'temporarily unavailable' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByText('0 bots', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Bot count unavailable', { exact: true })).toHaveCount(1);
  await expect(page.getByText('No bots on the board yet.')).toHaveCount(0);
  await expect(page.getByText('private detail')).toHaveCount(0);
});

test('recovers from a first-load error when retry succeeds', async ({ page }) => {
  let fail = true;
  await mockLeaderboard(page, () => fail
    ? { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } }
    : { body: boardDto() });

  await page.goto('/en/leaderboard?q=retry');
  const boardError = page.getByRole('alert').filter({ hasText: 'temporarily unavailable' });
  await expect(boardError).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).click();

  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(boardError).toHaveCount(0);
});

test('renders empty-board and filtered-empty states without inventing rows', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({ items: [], collapsedRedItems: [], total: 0, collapsedRedTotal: 0 }),
  }));

  await page.goto('/en/leaderboard?q=none');
  await expect(page.getByText('No bots match these filters.')).toBeVisible();
  await expect(page.getByText('0 bots', { exact: true })).toBeVisible();
  await expect(page.getByText('Bot count unavailable', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);

  await page.goto('/en/leaderboard?q=');
  await expect(page.getByText('No bots on the board yet.')).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
});

test('retains the last successful response and offers retry after a refresh failure', async ({ page }) => {
  let fail = false;
  await mockLeaderboard(page, () => fail
    ? { status: 500, body: { error: { code: 'internal_error', message: 'private detail' } } }
    : { body: boardDto({ items: [botItem('original', 1)] }) });

  await page.goto('/en/leaderboard?q=original');
  await expect(page.locator('[data-bot-id="original"]')).toBeVisible();
  fail = true;
  await page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' }).fill('refresh');

  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="original"]')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('accepts only the newest debounced search response', async ({ page }) => {
  let releaseOld: (() => void) | undefined;
  const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
  await mockLeaderboard(page, async (url) => {
    if (url.searchParams.get('q') === 'old') {
      await oldGate;
      return { body: boardDto({ items: [botItem('old-result', 1)] }) };
    }
    return { body: boardDto({ items: [botItem('new-result', 1)] }) };
  });

  await page.goto('/en/leaderboard?q=initial');
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });
  await search.fill('old');
  await expect.poll(() => page.url()).toContain('q=old');
  await search.fill('new');
  await expect(page.locator('[data-bot-id="new-result"]')).toBeVisible();
  releaseOld?.();
  await expect(page.locator('[data-bot-id="old-result"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="new-result"]')).toBeVisible();
});

test('keeps public rows and retries a failed personalized refresh', async ({ page }) => {
  let releaseSession: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'user-1', name: 'Test User', role: 'user' },
        expires: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
  });
  let failPersonalization = false;
  await mockLeaderboard(page, () => {
    if (failPersonalization) {
      failPersonalization = false;
      return { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } };
    }
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userUpvoted: true, userBookmarked: true }],
      }),
    };
  });

  await page.goto('/en/leaderboard?q=personal-refresh');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  failPersonalization = true;
  releaseSession?.();
  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'temporarily unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();

  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('button', { name: 'Remove bookmark', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Data may be out of date.')).toHaveCount(0);
});

test('retries the public board when authentication resolves after a first-load failure', async ({ page }) => {
  let releaseSession: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'user-1', name: 'Test User', role: 'user' },
        expires: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
  });
  let sessionReleased = false;
  let publicRequests = 0;
  await mockLeaderboard(page, () => {
    publicRequests += 1;
    if (!sessionReleased) {
      return { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } };
    }
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userUpvoted: true }],
      }),
    };
  });

  await page.goto('/en/leaderboard?q=late-auth-retry');
  const boardError = page.getByRole('alert').filter({ hasText: 'temporarily unavailable' });
  await expect(boardError).toBeVisible();
  sessionReleased = true;
  releaseSession?.();
  await page.getByRole('button', { name: 'Retry' }).click();

  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(boardError).toHaveCount(0);
  await expect(page.locator('[data-bot-id="bot-1"]').getByRole('button', { name: /^Remove vote/ }))
    .toHaveAttribute('aria-pressed', 'true');
  expect(publicRequests).toBe(3);
});

test('does not let delayed auth personalization abort a newer public query', async ({ page }) => {
  let releaseSession: (() => void) | undefined;
  let releasePublic: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  const publicGate = new Promise<void>((resolve) => { releasePublic = resolve; });
  let newerRequests = 0;

  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'user-1', name: 'Test User', role: 'user' },
        expires: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
  });
  await mockLeaderboard(page, async (url) => {
    if (url.searchParams.get('q') === 'initial') {
      return { body: boardDto({ items: [botItem('initial-result', 1)] }) };
    }
    newerRequests += 1;
    if (newerRequests === 1) {
      await publicGate;
      return { body: boardDto({ items: [botItem('newer-result', 1)] }) };
    }
    return {
      body: boardDto({
        items: [{ ...botItem('newer-result', 1), userUpvoted: true, userBookmarked: true }],
      }),
    };
  });

  await page.goto('/en/leaderboard?q=initial');
  await expect(page.locator('[data-bot-id="initial-result"]')).toBeVisible();
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });
  await search.fill('newer');
  await expect.poll(() => newerRequests).toBe(1);
  await expect(page).toHaveURL(/q=newer/);

  releaseSession?.();
  releasePublic?.();
  await expect.poll(() => newerRequests).toBe(2);

  await expect(page.locator('[data-bot-id="newer-result"]')).toBeVisible();
  await expect(page.locator('[data-bot-id="initial-result"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="newer-result"]').getByRole('button', { name: /^Remove vote/ }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bot-id="newer-result"]').getByRole('button', { name: 'Remove bookmark', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/q=newer/);
});

test('blocks red append through delayed auth and retries failed personalization before append', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  let releaseSession: (() => void) | undefined;
  let releasePersonalization: (() => void) | undefined;
  let markPersonalizationStarted: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  const personalizationGate = new Promise<void>((resolve) => { releasePersonalization = resolve; });
  const personalizationStarted = new Promise<void>((resolve) => { markPersonalizationStarted = resolve; });
  let sessionReleased = false;
  let failPersonalization = true;
  let personalizationRequests = 0;
  let page2Requests = 0;

  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'user-1', name: 'Test User', role: 'user' },
        expires: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
  });
  await mockLeaderboard(page, async (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    if (redPage === 2) {
      page2Requests += 1;
      return {
        body: boardDto({
          items: [],
          total: 0,
          collapsedRedItems: redItems.slice(50).map((item) => ({
            ...item,
            userUpvoted: true,
            userBookmarked: true,
          })),
          collapsedRedTotal: 51,
          collapsedRedHasMore: false,
          collapsedRedPage: 2,
        }),
      };
    }
    if (!sessionReleased) {
      return {
        body: boardDto({
          items: [],
          total: 0,
          collapsedRedItems: redItems.slice(0, 50),
          collapsedRedTotal: 51,
          collapsedRedHasMore: true,
        }),
      };
    }

    personalizationRequests += 1;
    if (failPersonalization) {
      failPersonalization = false;
      markPersonalizationStarted?.();
      await personalizationGate;
      return {
        status: 503,
        body: { error: { code: 'service_unavailable', message: 'private detail' } },
      };
    }
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: redItems.slice(0, 50).map((item) => ({
          ...item,
          userUpvoted: true,
          userBookmarked: true,
        })),
        collapsedRedTotal: 51,
        collapsedRedHasMore: true,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=delayed-red-personalization');
  const redGroup = page.locator('section[aria-labelledby="high-risk-heading"]');
  const firstRedCard = page.locator('[data-bot-id="red-1"]');
  const lastInitialRedCard = page.locator('[data-bot-id="red-50"]');
  const showMore = page.getByRole('button', { name: /^Show \d+ more$/ });
  await expect(firstRedCard).toBeVisible();
  await expect(showMore).toBeDisabled();
  await showMore.dispatchEvent('click');
  await expect(page).not.toHaveURL(/redPage=2/);

  sessionReleased = true;
  releaseSession?.();
  await personalizationStarted;
  await expect(showMore).toBeDisabled();
  await showMore.dispatchEvent('click');
  await expect(page).not.toHaveURL(/redPage=2/);

  releasePersonalization?.();
  await expect(page.getByRole('alert').filter({ hasText: 'temporarily unavailable' })).toBeVisible();
  await expect(showMore).toBeDisabled();
  expect(page2Requests).toBe(0);

  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(firstRedCard.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(lastInitialRedCard.getByRole('button', { name: 'Remove bookmark', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(showMore).toBeEnabled();
  await showMore.click();

  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('[data-bot-id="red-51"]').getByRole('button', { name: /^Remove vote/ }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(firstRedCard.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(redGroup.locator('[data-bot-id]')).toHaveCount(51);
  expect(page2Requests).toBe(2);
  expect(personalizationRequests).toBe(2);
});

test('retries a failed red-page append without dropping earlier red rows', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  let allowSecondPage = false;
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    if (redPage === 2 && !allowSecondPage) {
      return { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } };
    }
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: redItems.slice(start, start + 50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=red');
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Show \d+ more$/ })).toBeDisabled();
  await expect(page).toHaveURL(/redPage=2/);

  allowSecondPage = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(51);
});

test('restarts red expansion from the first page for a direct red-page URL', async ({ page }) => {
  const redItems = Array.from({ length: 101 }, (_, index) => botItem(`red-${index + 1}`, null));
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: redItems.slice(start, start + 50),
        collapsedRedTotal: 101,
        collapsedRedHasMore: redPage < 3,
        collapsedRedPage: redPage,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=red&redPage=2');
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();
  await expect(page.locator('[data-bot-id="red-51"]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/redPage=2/);

  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('[data-bot-id="red-1"]')).toBeVisible();
});

test('aborts an anonymous red append and personalizes page 1 after authentication resolves', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  const session = await mockSessionTransitions(page, null);
  let releaseAppend: (() => void) | undefined;
  let markAppendStarted: (() => void) | undefined;
  const appendGate = new Promise<void>((resolve) => { releaseAppend = resolve; });
  const appendStarted = new Promise<void>((resolve) => { markAppendStarted = resolve; });
  let appendAborted = false;
  let authenticatedPageOneLoads = 0;
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/leaderboard' && url.searchParams.get('redPage') === '2') {
      appendAborted = true;
    }
  });

  await mockLeaderboard(page, async (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    if (redPage === 2) {
      markAppendStarted?.();
      await appendGate;
      return {
        body: boardDto({
          items: [botItem('bot-1', 1)],
          collapsedRedItems: [redItems[50]],
          collapsedRedTotal: 51,
          collapsedRedHasMore: false,
          collapsedRedPage: 2,
        }),
      };
    }

    let personalized = false;
    if (session.current) {
      authenticatedPageOneLoads += 1;
      personalized = authenticatedPageOneLoads > 1;
    }
    const flags = {
      userUpvoted: personalized,
      userBookmarked: personalized,
    };
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), ...flags }],
        collapsedRedItems: redItems.slice(0, 50).map((item) => ({ ...item, ...flags })),
        collapsedRedTotal: 51,
        collapsedRedHasMore: true,
        collapsedRedPage: 1,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=anonymous-append-auth');
  const redGroup = page.locator('section[aria-labelledby="high-risk-heading"]');
  const normalCard = page.locator('[data-bot-id="bot-1"]');
  const firstRedCard = page.locator('[data-bot-id="red-1"]');
  const lastInitialRedCard = page.locator('[data-bot-id="red-50"]');
  const showMore = page.getByRole('button', { name: /^Show \d+ more$/ });
  await expect(firstRedCard).toBeVisible();
  await expect(showMore).toBeEnabled();
  await showMore.click();
  await appendStarted;
  await expect(page).toHaveURL(/redPage=2/);

  const sessionRequestsBefore = session.requestCount;
  session.setSession(testSession('user-1'));
  await session.refetch();
  await expect.poll(() => session.requestCount).toBeGreaterThan(sessionRequestsBefore);

  try {
    await expect(page).not.toHaveURL(/redPage=2/);
    await expect.poll(() => appendAborted).toBe(true);
    releaseAppend?.();

    await expect(normalCard).toBeVisible();
    await expect(firstRedCard).toBeVisible();
    await expect(lastInitialRedCard).toBeVisible();
    await expect(page.locator('[data-bot-id="red-51"]')).toHaveCount(0);
    await expect(redGroup.locator('[data-bot-id]')).toHaveCount(50);
    await expect(redGroup.getByText('1 remaining', { exact: true })).toBeVisible();
    await expect(showMore).toBeEnabled();
    for (const card of [normalCard, firstRedCard, lastInitialRedCard]) {
      await expect(card.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(card.getByRole('button', { name: 'Remove bookmark', exact: true }))
        .toHaveAttribute('aria-pressed', 'true');
    }
  } finally {
    releaseAppend?.();
  }
});

test('resets red expansion and personal flags when an authenticated user logs out', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  const session = await mockSessionTransitions(page, testSession('user-1'));
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    const start = (redPage - 1) * 50;
    const personalized = session.current !== null;
    const flags = { userUpvoted: personalized, userBookmarked: personalized };
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), ...flags }],
        collapsedRedItems: redItems.slice(start, start + 50).map((item) => ({ ...item, ...flags })),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=authenticated-red-logout');
  const redGroup = page.locator('section[aria-labelledby="high-risk-heading"]');
  const normalCard = page.locator('[data-bot-id="bot-1"]');
  const firstRedCard = page.locator('[data-bot-id="red-1"]');
  await expect(firstRedCard.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(redGroup.locator('[data-bot-id]')).toHaveCount(51);

  const sessionRequestsBefore = session.requestCount;
  session.setSession(null);
  await session.refetch();
  await expect.poll(() => session.requestCount).toBeGreaterThan(sessionRequestsBefore);

  await expect(page).not.toHaveURL(/redPage=2/);
  await expect(firstRedCard).toBeVisible();
  await expect(normalCard).toBeVisible();
  await expect(page.locator('[data-bot-id="red-51"]')).toHaveCount(0);
  await expect(redGroup.locator('[data-bot-id]')).toHaveCount(50);
  await expect(redGroup.getByText('1 remaining', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show 1 more', exact: true })).toBeEnabled();
  for (const card of [normalCard, firstRedCard]) {
    await expect(card.getByRole('button', { name: /^Vote/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(card.getByRole('button', { name: 'Bookmark', exact: true })).toHaveAttribute('aria-pressed', 'false');
  }
});

for (const transition of [
  { name: 'user A to user B', initial: testSession('user-a'), next: testSession('user-b') },
  { name: 'authenticated user to anonymous', initial: testSession('user-a'), next: null },
]) {
  test(`sanitizes retained data after ${transition.name} when the public replacement fails`, async ({ page }) => {
    const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
    const session = await mockSessionTransitions(page, transition.initial);
    let releaseFailure: (() => void) | undefined;
    let markReplacementStarted: (() => void) | undefined;
    const failureGate = new Promise<void>((resolve) => { releaseFailure = resolve; });
    const replacementStarted = new Promise<void>((resolve) => { markReplacementStarted = resolve; });
    let failReplacement = false;

    await mockLeaderboard(page, async (url) => {
      const redPage = Number(url.searchParams.get('redPage') ?? '1');
      if (redPage === 2) {
        return {
          body: boardDto({
            items: [],
            total: 0,
            collapsedRedItems: redItems.slice(50),
            collapsedRedTotal: 51,
            collapsedRedHasMore: false,
            collapsedRedPage: 2,
          }),
        };
      }
      if (failReplacement) {
        failReplacement = false;
        markReplacementStarted?.();
        await failureGate;
        return {
          status: 503,
          body: { error: { code: 'service_unavailable', message: 'private detail' } },
        };
      }
      const personalized = session.current?.user.id === 'user-a';
      const flags = { userUpvoted: personalized, userBookmarked: personalized };
      return {
        body: boardDto({
          items: [{ ...botItem('bot-1', 1), ...flags }],
          collapsedRedItems: redItems.slice(0, 50).map((item) => ({ ...item, ...flags })),
          collapsedRedTotal: 51,
          collapsedRedHasMore: true,
          collapsedRedPage: 1,
        }),
      };
    });

    await page.goto('/en/leaderboard?q=failed-identity-replacement');
    const redGroup = page.locator('section[aria-labelledby="high-risk-heading"]');
    const normalCard = page.locator('[data-bot-id="bot-1"]');
    const firstRedCard = page.locator('[data-bot-id="red-1"]');
    const lastFirstPageCard = page.locator('[data-bot-id="red-50"]');
    await expect(firstRedCard.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
    await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
    await expect(redGroup.locator('[data-bot-id]')).toHaveCount(51);

    try {
      const sessionRequestsBefore = session.requestCount;
      failReplacement = true;
      session.setSession(transition.next);
      await session.refetch();
      await expect.poll(() => session.requestCount).toBeGreaterThan(sessionRequestsBefore);
      await replacementStarted;

      await expect(page).not.toHaveURL(/redPage=2/);
      await expect(page.locator('[data-bot-id="red-51"]')).toHaveCount(0);
      await expect(redGroup.locator('[data-bot-id]')).toHaveCount(50);
      await expect(redGroup.getByText('1 remaining', { exact: true })).toBeVisible();
      for (const card of [normalCard, firstRedCard, lastFirstPageCard]) {
        await expect(card.getByRole('button', { name: /^Vote/ })).toHaveAttribute('aria-pressed', 'false');
        await expect(card.getByRole('button', { name: 'Bookmark', exact: true })).toHaveAttribute('aria-pressed', 'false');
      }

      releaseFailure?.();
      const boardError = page.getByRole('alert').filter({ hasText: 'leaderboard is temporarily unavailable' });
      await expect(boardError).toBeVisible();
      await expect(page.getByText('Data may be out of date.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
      await expect(page).not.toHaveURL(/redPage=2/);
      await expect(page.locator('[data-bot-id="red-51"]')).toHaveCount(0);
      await expect(redGroup.locator('[data-bot-id]')).toHaveCount(50);
      for (const card of [normalCard, firstRedCard, lastFirstPageCard]) {
        await expect(card.getByRole('button', { name: /^Vote/ })).toHaveAttribute('aria-pressed', 'false');
        await expect(card.getByRole('button', { name: 'Bookmark', exact: true })).toHaveAttribute('aria-pressed', 'false');
      }

      await page.getByRole('button', { name: 'Retry' }).click();
      await expect(boardError).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Show 1 more', exact: true })).toBeEnabled();
      await expect(page).not.toHaveURL(/redPage=2/);
    } finally {
      releaseFailure?.();
    }
  });
}

test('resets local board state when the hero breadcrumb returns to the clean server query', async ({ page }) => {
  await mockSessionTransitions(page, null);
  await mockLeaderboard(page, (url) => ({
    body: boardDto({
      items: [botItem(url.searchParams.get('q') === 'local' ? 'local-result' : 'server-result', 1)],
    }),
  }));
  const boardRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/leaderboard') {
      boardRequests.push(request.url());
    }
  });

  await page.goto('/en/leaderboard');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });
  await search.fill('local');
  await expect(page.locator('[data-bot-id="local-result"]')).toBeVisible();
  await expect(page).toHaveURL(/q=local/);
  const requestsBeforeReturn = boardRequests.length;

  await page.getByRole('navigation', { name: 'breadcrumb' })
    .getByRole('link', { name: 'Grok Bots', exact: true })
    .click();

  await expect(page).toHaveURL(/\/en\/leaderboard$/);
  await expect(page.locator('[data-bot-id="local-result"]')).toHaveCount(0);
  expect(boardRequests).toHaveLength(requestsBeforeReturn);
  await expect(page.getByRole('region', { name: 'Filters' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(search).toHaveValue('');
});

test('keeps local search and red pagination out of the RSC navigation queue', async ({ page }) => {
  await mockSessionTransitions(page, null);
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        items: [],
        total: 0,
        collapsedRedItems: Array.from({ length: 51 }, (_, index) => botItem(`local-red-${index + 1}`, null)).slice(start, start + 50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });
  const rscRequests: string[] = [];
  page.on('request', (request) => {
    // 生产模式下列表里的 <Link> 会带 Next-Router-Prefetch 预取路由树，那不是导航请求。
    if (
      request.headers().rsc &&
      !request.headers()['next-router-prefetch'] &&
      new URL(request.url()).pathname === '/en/leaderboard'
    ) {
      rscRequests.push(request.url());
    }
  });

  await page.goto('/en/leaderboard?q=local');
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });
  await search.fill('next');
  await expect(page).toHaveURL(/q=next/);
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.locator('[data-bot-id="local-red-51"]')).toBeVisible();
  await expect(page).toHaveURL(/redPage=2/);

  expect(rscRequests).toEqual([]);
});

test('restarts at revision 3 without merging a revision 2 red append, then appends revision 3', async ({ page }) => {
  await mockSessionTransitions(page, null);
  const revisionTwoItems = Array.from({ length: 50 }, (_, index) => botItem(`revision-2-red-${index + 1}`, null));
  const revisionThreeItems = Array.from({ length: 51 }, (_, index) => botItem(`revision-3-red-${index + 1}`, null));
  let revision = 2;
  let secondPageRequests = 0;

  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    if (redPage === 1) {
      return {
        body: boardDto({
          revision,
          items: [],
          total: 0,
          collapsedRedItems: (revision === 2 ? revisionTwoItems : revisionThreeItems).slice(0, 50),
          collapsedRedTotal: 51,
          collapsedRedHasMore: true,
          collapsedRedPage: 1,
        }),
      };
    }

    secondPageRequests += 1;
    if (secondPageRequests === 1) {
      revision = 3;
      return {
        body: boardDto({
          revision: 3,
          items: [],
          total: 0,
          collapsedRedItems: [botItem('stale-revision-page-2', null)],
          collapsedRedTotal: 51,
          collapsedRedHasMore: false,
          collapsedRedPage: 2,
        }),
      };
    }
    return {
      body: boardDto({
        revision: 3,
        items: [],
        total: 0,
        collapsedRedItems: revisionThreeItems.slice(50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: false,
        collapsedRedPage: 2,
      }),
    };
  });

  await page.goto('/en/leaderboard?q=changed-red-snapshot');
  const redGroup = page.locator('section[aria-labelledby="high-risk-heading"]');
  await expect(page.locator('[data-bot-id="revision-2-red-1"]')).toBeVisible();
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect.poll(() => secondPageRequests).toBe(1);

  await expect(page).not.toHaveURL(/redPage=2/);
  await expect(page.getByText(/Snapshot .* revision 3/)).toBeVisible();
  await expect(page.locator('[data-bot-id="stale-revision-page-2"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="revision-2-red-1"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="revision-3-red-1"]')).toBeVisible();
  await expect(redGroup.locator('[data-bot-id]')).toHaveCount(50);
  expect(secondPageRequests).toBe(1);

  await page.getByRole('button', { name: 'Show 1 more', exact: true }).click();
  await expect(page.locator('[data-bot-id="revision-3-red-51"]')).toBeVisible();
  await expect(page).toHaveURL(/redPage=2/);
  await expect(redGroup.locator('[data-bot-id]')).toHaveCount(51);
  await expect(page.locator('[data-bot-id^="revision-2-red-"]')).toHaveCount(0);
  expect(secondPageRequests).toBe(2);
});

test('resets optimistic interactions when the session switches from user A to user B', async ({ page }) => {
  const session = await mockSessionTransitions(page, testSession('user-a'));
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{
        ...botItem('bot-1', 1),
        userUpvoted: false,
        userBookmarked: session.current?.user.id === 'user-b',
      }],
    }),
  }));
  await page.route('**/api/v1/bots/*/vote', (route) => route.fulfill({
    json: { botId: 'bot-1', active: true, rawUpvotes: 8 },
  }));
  await page.route('**/api/v1/bots/*/bookmark', (route) => route.fulfill({
    json: { botId: 'bot-1', active: true },
  }));

  await page.goto('/en/leaderboard?q=user-switch-interactions');
  const card = page.locator('[data-bot-id="bot-1"]');
  const voteButton = card.getByRole('button', { name: /^(Vote|Remove vote)/ });
  const bookmarkButton = card.getByRole('button', { name: /^(Bookmark|Remove bookmark)/ });
  await expect(voteButton).toBeEnabled();
  await voteButton.click();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toBeEnabled();
  await bookmarkButton.click();
  await expect(bookmarkButton).toHaveAttribute('aria-pressed', 'true');
  await expect(bookmarkButton).toBeEnabled();

  const sessionRequestsBefore = session.requestCount;
  session.setSession(testSession('user-b'));
  await session.refetch();
  await expect.poll(() => session.requestCount).toBeGreaterThan(sessionRequestsBefore);

  await expect(voteButton).toHaveAttribute('aria-pressed', 'false');
  await expect(voteButton).toContainText('7');
  await expect(bookmarkButton).toHaveText('Remove bookmark');
  await expect(bookmarkButton).toHaveAttribute('aria-pressed', 'true');
});

test('shows the Trending closed state instead of a fabricated empty leaderboard', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto({ boardType: 'trending', trendingMode: 'closed' }) }));

  await page.goto('/en/trending?q=closed');
  await expect(page.getByRole('heading', { name: 'Trending is not open yet', exact: true })).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
});

test('keeps controls usable by keyboard at a mobile viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/zh/leaderboard?q=mobile');
  const search = page.getByRole('region', { name: '筛选' }).getByRole('searchbox', { name: '搜索 Bot' });
  await search.focus();
  await expect(search).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('分类')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('keeps the icon-and-text risk badge visible on mobile leaderboard rows', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/zh/leaderboard?q=mobile-risk');
  const visibleBadge = page.locator('span[data-safety-level="green"]:visible');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(visibleBadge).toHaveCount(1);
  await expect(visibleBadge).toHaveText('🟢 BotHot 审计 · 低风险');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(visibleBadge).toBeVisible();
  await expect(visibleBadge).toHaveText('🟢 BotHot 审计 · 低风险');
});
