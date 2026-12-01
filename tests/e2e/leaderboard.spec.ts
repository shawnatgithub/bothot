import { expect, test, type Page } from '@playwright/test';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

async function mockSession(page: Page, authenticated: boolean) {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(authenticated ? {
      user: { id: 'user-1', name: 'Test User', role: 'user' },
      expires: new Date(Date.now() + 86_400_000).toISOString(),
    } : null),
  }));
}

function relativeLuminance(color: string): number {
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!channels || channels.length !== 3 || channels.some((channel) => !Number.isFinite(channel))) {
    throw new Error(`Unsupported computed color: ${color}`);
  }
  const linear = channels.map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('shows desktop board notes beside ranked rows with a methodology link', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en/leaderboard?q=notes');
  const rankedRows = page.getByRole('region', { name: 'Leaderboard boards' });
  const notes = page.getByRole('complementary', { name: 'Board notes', exact: true });
  await expect(rankedRows).toBeVisible();
  await expect(notes).toBeVisible();
  await expect(notes.getByRole('heading', { name: 'Seven-day movement' })).toBeVisible();
  await expect(notes.getByRole('heading', { name: 'High-risk rows stay unranked' })).toBeVisible();
  await expect(notes.getByRole('link', { name: 'How ranking and audit results work' }))
    .toHaveAttribute('href', '/en/methodology');

  const [rowsBox, notesBox] = await Promise.all([
    rankedRows.boundingBox(),
    notes.boundingBox(),
  ]);
  expect(rowsBox).not.toBeNull();
  expect(notesBox).not.toBeNull();
  expect(notesBox!.x).toBeGreaterThanOrEqual(rowsBox!.x + rowsBox!.width);
});

test('uses a light computed background for the evidence hero', async ({ page }) => {
  await page.goto('/en/leaderboard?q=light-hero');
  const hero = page.getByRole('heading', { level: 1, name: 'All Bots', exact: true })
    .locator('xpath=ancestor::section[1]');
  await expect(hero).toBeVisible();

  const backgroundColor = await hero.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(relativeLuminance(backgroundColor)).toBeGreaterThan(0.7);
});

test('keeps the active category count at WCAG AA contrast on its accent background', async ({ page }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en/leaderboard?category=office');
  const activeCategory = page.getByRole('link', { name: /Office Assistant/ });
  await expect(activeCategory).toHaveAttribute('aria-current', 'true');
  const count = activeCategory.locator('span');
  await expect(count).toBeVisible();

  const colors = await count.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas context is required to resolve computed colors');
    const foreground = getComputedStyle(element).color;
    const background = getComputedStyle(element.parentElement!).backgroundColor;
    context.fillStyle = background;
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = foreground;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return { foreground, background, rendered: `rgb(${red}, ${green}, ${blue})` };
  });

  const foregroundLuminance = relativeLuminance(colors.rendered);
  const backgroundLuminance = relativeLuminance(colors.background);
  const contrast = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
  expect(contrast, `computed ${colors.foreground} on ${colors.background}`).toBeGreaterThanOrEqual(4.5);
});

test('keeps enabled connector counts at WCAG AA contrast', async ({ page }) => {
  await page.goto('/en/leaderboard?q=connector-contrast');
  const count = page.getByRole('checkbox', { name: /Slack/ }).locator('..').locator('span');
  await expect(count).toBeVisible();

  const colors = await count.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas context is required to resolve computed colors');
    const foreground = getComputedStyle(element).color;
    const background = getComputedStyle(element.closest('section')!).backgroundColor;
    context.fillStyle = background;
    context.fillRect(0, 0, 1, 1);
    context.fillStyle = foreground;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return { foreground, background, rendered: `rgb(${red}, ${green}, ${blue})` };
  });

  const foregroundLuminance = relativeLuminance(colors.rendered);
  const backgroundLuminance = relativeLuminance(colors.background);
  const contrast = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
  expect(contrast, `computed ${colors.foreground} on ${colors.background}`).toBeGreaterThanOrEqual(4.5);
});

test('stacks board notes without page-level horizontal overflow at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en/leaderboard?q=mobile-notes');
  const rankedRows = page.getByRole('region', { name: 'Leaderboard boards' });
  const notes = page.getByRole('complementary', { name: 'Board notes', exact: true });
  await expect(rankedRows).toBeVisible();
  await expect(notes).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const [rowsBox, notesBox] = await Promise.all([
    rankedRows.boundingBox(),
    notes.boundingBox(),
  ]);
  expect(rowsBox).not.toBeNull();
  expect(notesBox).not.toBeNull();
  expect(notesBox!.y).toBeGreaterThanOrEqual(rowsBox!.y + rowsBox!.height - 1);
});

test('renders clean bilingual boards with canonical metadata and no anonymous board refetch', async ({ page, baseURL }) => {
  const boardRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/leaderboard')) boardRequests.push(request.url());
  });

  await page.goto('/en/leaderboard');
  await expect(page.getByRole('heading', { level: 1, name: 'All Bots' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  const utilityBar = page.locator('[data-site-bar]');
  const utilityHeight = await utilityBar.evaluate((element) => element.getBoundingClientRect().height);
  await expect(
    page.getByRole('navigation', { name: 'Leaderboard boards' }).locator('..').locator('..'),
  ).toHaveCSS('top', `${utilityHeight}px`);
  await expect(
    page.getByRole('navigation', { name: 'Leaderboard boards' })
      .getByRole('link', { name: 'New', exact: true }),
  ).toHaveAttribute('href', '/en/new');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/leaderboard`);
  await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', `${baseURL}/zh/leaderboard`);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${baseURL}/en/leaderboard`);
  expect(boardRequests).toHaveLength(0);

  await page.goto('/en/new');
  await expect(page.getByRole('heading', { level: 1, name: 'New' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/new`);

  await page.goto('/zh/trending');
  await expect(page.getByRole('heading', { level: 1, name: '本周飙升' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/zh/trending`);
});

test('routes the slash command palette to the localized leaderboard with q', async ({ page }) => {
  await page.route('**/api/v1/leaderboard*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/en/leaderboard?q=gmail', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="en"><body>leaderboard search destination</body></html>',
  }));

  await page.goto('/en');
  const paletteInput = page.getByRole('combobox', { name: 'Search BotHot' });
  await expect(async () => {
    await page.keyboard.press('/');
    await expect(paletteInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(paletteInput).toHaveAttribute('maxlength', '100');
  await paletteInput.press('ArrowDown');
  await expect(page.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await paletteInput.fill('gmail');
  await paletteInput.press('Enter');

  await page.waitForURL('**/en/leaderboard?q=gmail');
  await expect(page.getByText('leaderboard search destination')).toBeVisible();
});

test('marks filtered and paged entries noindex while keeping the clean canonical', async ({ page, baseURL }) => {
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  await page.goto('/en/leaderboard?q=mail&connectors=gmail&category=dev&page=2&redPage=3');

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/leaderboard`);
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
});

test('synchronizes robots metadata for local filters, pages, and red expansion', async ({ page, baseURL }) => {
  await mockSession(page, false);
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`metadata-red-${index + 1}`, null));
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
    const start = (redPage - 1) * 50;
    return {
      body: boardDto({
        total: 51,
        hasMore: true,
        collapsedRedItems: redItems.slice(start, start + 50),
        collapsedRedTotal: 51,
        collapsedRedHasMore: redPage === 1,
        collapsedRedPage: redPage,
      }),
    };
  });
  const robots = page.locator('meta[name="robots"]');
  const canonical = page.locator('link[rel="canonical"]');
  const canonicalHref = `${baseURL}/en/leaderboard`;

  await page.goto('/en/leaderboard');
  await expect(robots).toHaveAttribute('content', 'index, follow');
  await expect(canonical).toHaveAttribute('href', canonicalHref);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });

  await search.fill('mail');
  await expect(page).toHaveURL(/q=mail/);
  await expect(robots).toHaveAttribute('content', 'noindex, follow');
  await expect(canonical).toHaveAttribute('href', canonicalHref);

  await search.fill('');
  await expect(page).toHaveURL(/\/en\/leaderboard$/);
  await expect(robots).toHaveAttribute('content', 'index, follow');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(robots).toHaveAttribute('content', 'noindex, follow');

  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/leaderboard$/);
  await expect(robots).toHaveAttribute('content', 'index, follow');

  await page.getByRole('button', { name: 'Show 1 more', exact: true }).click();
  await expect(page).toHaveURL(/redPage=2/);
  await expect(robots).toHaveAttribute('content', 'noindex, follow');

  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/leaderboard$/);
  await expect(robots).toHaveAttribute('content', 'index, follow');
  await expect(canonical).toHaveAttribute('href', canonicalHref);
});

test('debounces search, preserves filters, and sends current context with pagination', async ({ page }) => {
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    return { body: boardDto({ total: 51, hasMore: true }) };
  });

  await page.goto('/en/leaderboard?category=dev');
  const search = page.getByRole('region', { name: 'Filters' }).getByRole('searchbox', { name: 'Search bots' });
  await search.fill('Mail');
  await expect.poll(() => requests.some((url) => url.searchParams.get('q') === 'Mail')).toBe(true);
  await expect(page).toHaveURL(/q=Mail/);

  await page.getByRole('checkbox', { name: 'Low risk only' }).check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get('page')).toBe('2');

  const latest = requests.at(-1);
  expect(latest?.searchParams.get('q')).toBe('Mail');
  expect(latest?.searchParams.get('onlyLowRisk')).toBe('true');
  expect(latest?.searchParams.get('category')).toBe('dev');
  expect(latest?.searchParams.get('redPage')).toBeNull();
});

test('shows the exact red total, never ranks red cards, and appends the next red page', async ({ page }) => {
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  const requests: URL[] = [];
  await mockLeaderboard(page, (url) => {
    requests.push(url);
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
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

  await page.goto('/en/leaderboard?q=red&page=2');
  await expect(page.getByRole('heading', { name: 'High-risk bots (51)' })).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(50);
  await expect(page.locator('[data-bot-id="red-1"]')).toContainText('Not ranked');
  await expect(page.getByText('No bots on the board yet.')).toHaveCount(0);
  await expect(page.getByText('No bots match these filters.')).toHaveCount(0);

  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(page.locator('#high-risk-heading').locator('..').locator('..').locator('[data-bot-id]')).toHaveCount(51);
  expect(requests.at(-1)?.searchParams.get('redPage')).toBe('2');
  expect(requests.at(-1)?.searchParams.get('page')).toBe('2');
  expect(requests.at(-1)?.searchParams.get('q')).toBe('red');
});

test('hydrates authenticated vote/bookmark flags through the existing session and API', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      user: { id: 'user-1', name: 'Test User', role: 'user' },
      expires: new Date(Date.now() + 86_400_000).toISOString(),
    }),
  }));
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{ ...botItem('bot-1', 1), userUpvoted: true, userBookmarked: true }],
    }),
  }));

  await page.goto('/en/leaderboard?q=personal');
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card.getByRole('button', { name: /^Remove vote/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('button', { name: 'Remove bookmark', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('opens login for anonymous vote and bookmark clicks without issuing writes', async ({ page }) => {
  await mockSession(page, false);
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.route('**/api/auth/providers', (route) => route.fulfill({
    json: {
      github: {
        id: 'github',
        name: 'GitHub',
        type: 'oauth',
        signinUrl: '/api/auth/signin/github',
        callbackUrl: 'http://127.0.0.1:3000/en/',
      },
    },
  }));
  let writes = 0;
  await page.route('**/api/v1/bots/*/vote', (route) => {
    writes += 1;
    return route.fulfill({ status: 401, json: {} });
  });
  await page.route('**/api/v1/bots/*/bookmark', (route) => {
    writes += 1;
    return route.fulfill({ status: 401, json: {} });
  });

  await page.goto('/en/leaderboard?q=anonymous');
  const card = page.locator('[data-bot-id="bot-1"]');
  await card.getByRole('button', { name: /^Vote/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await card.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  expect(writes).toBe(0);
});

test('optimistically votes and bookmarks, disables pending writes, and rolls back a failed vote', async ({ page }) => {
  await mockSession(page, true);
  await mockLeaderboard(page, () => ({ body: boardDto() }));

  let releaseFirstVote: (() => void) | undefined;
  let releaseFailedVote: (() => void) | undefined;
  const firstVoteGate = new Promise<void>((resolve) => { releaseFirstVote = resolve; });
  const failedVoteGate = new Promise<void>((resolve) => { releaseFailedVote = resolve; });
  const votePayloads: Array<{ active: boolean; navSource?: string }> = [];
  const bookmarkPayloads: Array<{ active: boolean }> = [];

  await page.route('**/api/v1/bots/*/vote', async (route) => {
    const payload = route.request().postDataJSON() as { active: boolean; navSource?: string };
    votePayloads.push(payload);
    if (votePayloads.length === 1) {
      await firstVoteGate;
      await route.fulfill({ json: { botId: 'bot-1', active: true, rawUpvotes: 8 } });
      return;
    }
    await failedVoteGate;
    await route.fulfill({
      status: 503,
      json: { error: { code: 'service_unavailable', message: 'private detail' } },
    });
  });
  await page.route('**/api/v1/bots/*/bookmark', async (route) => {
    const payload = route.request().postDataJSON() as { active: boolean };
    bookmarkPayloads.push(payload);
    await route.fulfill({ json: { botId: 'bot-1', active: payload.active } });
  });

  await page.goto('/en/leaderboard?q=interactions');
  const card = page.locator('[data-bot-id="bot-1"]');
  const voteButton = card.getByRole('button', { name: /^(Vote|Remove vote)/ });
  const bookmarkButton = card.getByRole('button', { name: /^(Bookmark|Remove bookmark)/ });
  await expect(voteButton).toBeEnabled();
  await expect(voteButton).toContainText('7');

  await voteButton.click();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toContainText('8');
  await expect(voteButton).toBeDisabled();
  await expect(bookmarkButton).toBeDisabled();
  releaseFirstVote?.();
  await expect(voteButton).toBeEnabled();

  await bookmarkButton.click();
  await expect(bookmarkButton).toHaveAttribute('aria-pressed', 'true');
  await expect(bookmarkButton).toBeEnabled();

  await voteButton.click();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'false');
  await expect(voteButton).toContainText('7');
  await expect(voteButton).toBeDisabled();
  releaseFailedVote?.();

  await expect(card.getByRole('alert')).toHaveText(
    'Vote or bookmark could not be updated. Please try again.',
  );
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toContainText('8');
  await expect(voteButton).toBeEnabled();
  expect(votePayloads).toEqual([
    { active: true, navSource: 'search' },
    { active: false, navSource: 'search' },
  ]);
  expect(bookmarkPayloads).toEqual([{ active: true }]);
  await expect(card).not.toContainText('private detail');
});

test('keeps an authoritative vote count when personalized hydration arrives later', async ({ page }) => {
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

  let personalize = false;
  let releasePersonalization: (() => void) | undefined;
  let markPersonalizationStarted: (() => void) | undefined;
  const personalizationGate = new Promise<void>((resolve) => { releasePersonalization = resolve; });
  const personalizationStarted = new Promise<void>((resolve) => { markPersonalizationStarted = resolve; });
  await mockLeaderboard(page, async () => {
    if (!personalize) return { body: boardDto() };
    markPersonalizationStarted?.();
    await personalizationGate;
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userUpvoted: true }],
      }),
    };
  });
  await page.route('**/api/v1/bots/*/vote', (route) => route.fulfill({
    json: { botId: 'bot-1', active: true, rawUpvotes: 8 },
  }));

  await page.goto('/en/leaderboard?q=vote-hydration');
  const card = page.locator('[data-bot-id="bot-1"]');
  const voteButton = card.getByRole('button', { name: /^(Vote|Remove vote)/ });
  await expect(card).toBeVisible();
  personalize = true;
  releaseSession?.();
  await personalizationStarted;
  await expect(voteButton).toBeEnabled();
  await voteButton.click();
  await expect(voteButton).toContainText('8');
  await expect(voteButton).toBeEnabled();

  releasePersonalization?.();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toContainText('8');
});

test('preserves a successful vote when another red page is appended', async ({ page }) => {
  await mockSession(page, true);
  const redItems = Array.from({ length: 51 }, (_, index) => botItem(`red-${index + 1}`, null));
  await mockLeaderboard(page, (url) => {
    const redPage = Number(url.searchParams.get('redPage') ?? '1');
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
  await page.route('**/api/v1/bots/*/vote', (route) => route.fulfill({
    json: { botId: 'red-1', active: true, rawUpvotes: 8 },
  }));

  await page.goto('/en/leaderboard?q=red-vote');
  const card = page.locator('[data-bot-id="red-1"]');
  const voteButton = card.getByRole('button', { name: /^(Vote|Remove vote)/ });
  await voteButton.click();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toContainText('8');
  await expect(voteButton).toBeEnabled();

  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(page.locator('[data-bot-id="red-51"]')).toBeVisible();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'true');
  await expect(voteButton).toContainText('8');
});

test('opens login and rolls back when a stale session receives a vote 401', async ({ page }) => {
  await mockSession(page, true);
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.route('**/api/v1/bots/*/vote', (route) => route.fulfill({
    status: 401,
    json: { error: { code: 'unauthenticated', message: 'private detail' } },
  }));

  await page.goto('/en/leaderboard?q=stale-session');
  const card = page.locator('[data-bot-id="bot-1"]');
  const voteButton = card.getByRole('button', { name: /^Vote/ });
  await voteButton.click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(voteButton).toHaveAttribute('aria-pressed', 'false');
  await expect(voteButton).toContainText('7');
  await expect(card).not.toContainText('private detail');
});

test('shows a localized interaction alert and restores the raw vote count on failure', async ({ page }) => {
  await mockSession(page, true);
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.route('**/api/v1/bots/*/vote', (route) => route.fulfill({
    status: 503,
    json: { error: { code: 'service_unavailable', message: 'private detail' } },
  }));

  await page.goto('/zh/leaderboard?q=interactions');
  const card = page.locator('[data-bot-id="bot-1"]');
  const voteButton = card.getByRole('button', { name: /^(投票|取消投票)/ });
  await expect(voteButton).toBeEnabled();
  await voteButton.click();

  await expect(card.getByRole('alert')).toHaveText('投票或收藏更新失败，请重试。');
  await expect(voteButton).toHaveAttribute('aria-pressed', 'false');
  await expect(voteButton).toContainText('7');
  await expect(voteButton).toBeEnabled();
});

test('uses a direct official install link and sends a non-blocking beacon', async ({ page, context }) => {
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

  await page.goto('/en/leaderboard?q=install');
  const link = page.locator('[data-bot-id="bot-1"]').getByRole('link', { name: 'Install on x.ai' });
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

  await page.goto('/en/leaderboard?q=install');
  const link = page.locator('[data-bot-id="bot-1"]').getByRole('link', { name: 'Install on x.ai' });
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    link.click(),
  ]);

  await expect.poll(() => popup.url()).toBe('https://x.ai/bot/bot-1');
  await popup.close();
});

test('keeps Chinese static labels and icon-plus-text risk badges', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [
        { ...botItem('green', 1, 'green'), isSummaryMachineTranslated: true },
        botItem('yellow', 2, 'yellow'),
        botItem('gray', 3, 'gray'),
      ],
      collapsedRedItems: [botItem('red', null, 'red')],
      total: 3,
      collapsedRedTotal: 1,
    }),
  }));

  await page.goto('/zh/leaderboard?q=risk');
  for (const [level, label] of [
    ['green', '🟢 BotHot 审计 · 低风险'],
    ['yellow', '🟡 BotHot 审计 · 中风险'],
    ['gray', '⚪ BotHot 审计 · 信息不足'],
    ['red', '🔴 BotHot 审计 · 高风险'],
  ] as const) {
    const visibleBadge = page.locator(`span[data-safety-level="${level}"]:visible`);
    await expect(visibleBadge).toHaveCount(1);
    await expect(visibleBadge).toHaveText(label);
  }
  await expect(page.locator('[data-bot-id="green"]')).toContainText('机器翻译');
});
