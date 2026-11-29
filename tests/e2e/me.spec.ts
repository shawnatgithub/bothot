import { expect, test, type Page } from '@playwright/test';
import type {
  AppealListResponseDTO,
  BookmarkListResponseDTO,
  DeleteAccountResponseDTO,
  MeDTO,
  SubmissionListResponseDTO,
} from '@/types/api-contract';
import { blockExternalRequests } from './fixtures/leaderboard';

const ME_ENDPOINT = /\/api\/v1\/me(?:\?.*)?$/;
const DELETE_ENDPOINT = /\/api\/v1\/me\/account$/;
const BOOKMARKS_ENDPOINT = /\/api\/v1\/bookmarks(?:\?.*)?$/;
const SUBMISSIONS_ENDPOINT = /\/api\/v1\/submissions(?:\?.*)?$/;
const APPEALS_ENDPOINT = /\/api\/v1\/appeals(?:\?.*)?$/;
const DRAFT_KEY = 'bothot:submission-draft:v1';
const FIRST_SESSION_ID = '3a3e4e96-72f4-4a35-b5f5-e4bd0b5799f2';
const SECOND_SESSION_ID = 'b52a1dc1-c6af-4be6-a6f5-a44f421f32e3';

interface TestSession {
  user: {
    id: string;
    role: 'user' | 'ops' | 'reviewer' | 'admin';
    sessionId: string;
  };
  expires: string;
}

function testSession(role: TestSession['user']['role'] = 'user'): TestSession {
  return {
    user: { id: 'user-1', role, sessionId: FIRST_SESSION_ID },
    expires: '2099-01-01T00:00:00.000Z',
  };
}

function meDto(overrides: Partial<MeDTO> = {}): MeDTO {
  return {
    user: {
      id: 'user-1',
      role: 'user',
      locale: 'en',
      createdAt: '2026-01-02T23:30:00.000Z',
    },
    identities: [
      { provider: 'x', handle: 'test-author', linkedAt: '2026-02-03T04:05:00.000Z' },
    ],
    upvotes: {
      items: [
        {
          botId: 'bot-upvoted',
          slug: 'upvoted-bot',
          name: 'Upvoted Bot',
          summary: 'A summarized public Bot.',
          isSummaryMachineTranslated: true,
          safetyLevel: 'yellow',
          rank: null,
          votedAt: '2026-03-04T05:06:00.000Z',
        },
      ],
      total: 21,
      hasMore: true,
    },
    ...overrides,
  };
}

const bookmarks: BookmarkListResponseDTO = {
  items: [
    {
      botId: 'bot-bookmarked',
      slug: 'bookmarked-bot',
      name: 'Bookmarked Bot',
      officialUrl: 'https://x.ai/bot/bookmarked-bot',
      summary: 'A bookmarked public Bot.',
      isSummaryMachineTranslated: false,
      safetyLevel: 'red',
      rank: 4,
      bookmarkedAt: '2026-04-05T06:07:00.000Z',
    },
  ],
  total: 1,
  hasMore: false,
};

const freshBookmarks: BookmarkListResponseDTO = {
  items: [
    {
      ...bookmarks.items[0],
      botId: 'bot-fresh-bookmarked',
      slug: 'fresh-bookmarked-bot',
      name: 'Fresh Bookmarked Bot',
      officialUrl: 'https://x.ai/bot/fresh-bookmarked-bot',
      summary: 'A freshly loaded public Bot.',
    },
  ],
  total: 1,
  hasMore: false,
};

const submissions: SubmissionListResponseDTO = {
  items: [
    {
      id: 'submission-1',
      submittedUrl: 'https://x.ai/bot/submitted-bot',
      status: 'approved',
      createdAt: '2026-05-06T07:08:00.000Z',
      reviewedAt: '2026-05-07T08:09:00.000Z',
      botSlug: 'submitted-bot',
    },
  ],
  total: 1,
  hasMore: false,
};

const appeals: AppealListResponseDTO = {
  items: [
    {
      id: 'appeal-1',
      botId: 'bot-appealed',
      botSlug: 'appealed-bot',
      status: 'revised',
      ruleIds: ['R-01', 'Y-02'],
      openedAt: '2026-06-07T09:10:00.000Z',
      dueAt: '2026-06-14T09:10:00.000Z',
      resolvedAt: '2026-06-10T10:11:00.000Z',
      resolution: 'The published report was revised.',
    },
  ],
  total: 1,
  hasMore: false,
};

async function mockSession(page: Page, initial: TestSession | null) {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: initial }));
}

async function mockProviders(page: Page) {
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: {} }));
}

async function mockAccount(page: Page, me: MeDTO = meDto()) {
  let requests = 0;
  await page.route(ME_ENDPOINT, (route) => {
    requests += 1;
    return route.fulfill({ json: me });
  });
  return { get requests() { return requests; } };
}

async function submitAccountDeletionTwice(page: Page) {
  await page.locator('#me-delete-confirmation').evaluate((input: HTMLInputElement) => {
    const form = input.closest('form');
    if (!form) throw new Error('Account deletion form is missing');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('renders an anonymous noindex account page without fetching personal APIs', async ({ page }) => {
  await mockSession(page, null);
  await mockProviders(page);
  let personalRequests = 0;
  await page.route(/\/api\/v1\/(me|bookmarks|submissions|appeals)(?:\?.*)?$/, (route) => {
    personalRequests += 1;
    return route.fulfill({ json: {} });
  });

  const response = await page.goto('/en/me');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account center');
  await expect(page.getByRole('button', { name: 'Sign in to view your account' })).toBeVisible();
  await expect(page.locator('main#main-content')).toHaveCount(1);
  await expect(page.locator('main main')).toHaveCount(0);
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  expect(personalRequests).toBe(0);

  await page.getByRole('button', { name: 'Sign in to view your account' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
});

test('renders the Chinese anonymous account copy', async ({ page }) => {
  await mockSession(page, null);
  await page.goto('/zh/me');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('个人中心');
  await expect(page.getByRole('button', { name: '登录后查看个人账号' })).toBeVisible();
});

test('renders private bilingual Profile routes without fetching personal APIs', async ({ page }) => {
  await mockSession(page, null);
  let personalRequests = 0;
  await page.route(/\/api\/v1\/(me|bookmarks|submissions|appeals)(?:\?.*)?$/, (route) => {
    personalRequests += 1;
    return route.fulfill({ json: {} });
  });

  for (const [path, title, eyebrow, description] of [
    ['/en/profile', 'Account center', 'Private account workspace', 'Manage linked identities and review your Bot activity in one place.'],
    ['/zh/profile', '个人中心', '私密账号工作台', '在同一处管理关联身份，并查看你的 Bot 活动记录。'],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByText(eyebrow, { exact: true })).toBeVisible();
    await expect(page.getByText(description, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: path.startsWith('/zh') ? '登录后查看个人账号' : 'Sign in to view your account' })).toBeVisible();
    await expect(page.locator('main#main-content')).toHaveCount(1);
    await expect(page.locator('main main')).toHaveCount(0);
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(page.locator('link[rel="canonical"], link[hreflang]')).toHaveCount(0);
  }
  expect(personalRequests).toBe(0);
});

test('lays out the light Profile workspace side by side on desktop and stacked on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockSession(page, testSession());
  const longHandle = 'a'.repeat(96);
  await mockAccount(page, meDto({
    identities: [{ provider: 'x', handle: longHandle, linkedAt: '2026-02-03T04:05:00.000Z' }],
  }));
  await page.goto('/en/profile');

  const profile = page.getByRole('complementary', { name: 'Profile', exact: true });
  const activity = page.locator('#me-lists-title').locator('..');
  await expect(profile).toBeVisible();
  await expect(profile.getByText(`@${longHandle}`, { exact: true }).first()).toBeVisible();
  await expect(activity).toBeVisible();
  await expect(profile).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('heading', { name: 'Activity and records' })).toBeVisible();

  const desktopProfile = await profile.boundingBox();
  const desktopActivity = await activity.boundingBox();
  if (!desktopProfile || !desktopActivity) throw new Error('Profile workspace geometry is unavailable');
  expect(desktopActivity.x).toBeGreaterThan(desktopProfile.x + desktopProfile.width - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileProfile = await profile.boundingBox();
  const mobileActivity = await activity.boundingBox();
  if (!mobileProfile || !mobileActivity) throw new Error('Mobile Profile workspace geometry is unavailable');
  expect(mobileActivity.y).toBeGreaterThan(mobileProfile.y + mobileProfile.height - 1);
  expect(mobileProfile.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('loads only upvotes on mount and renders profile, badges, dates, and missing identity link', async ({ page }) => {
  await mockSession(page, testSession());
  const account = await mockAccount(page);
  const otherRequests: string[] = [];
  for (const endpoint of [BOOKMARKS_ENDPOINT, SUBMISSIONS_ENDPOINT, APPEALS_ENDPOINT]) {
    await page.route(endpoint, (route) => {
      otherRequests.push(route.request().url());
      return route.fulfill({ json: {} });
    });
  }
  await page.goto('/en/me');

  await expect(page.locator('#me-profile-title').locator('..').getByText('@test-author', { exact: true })).toBeVisible();
  await expect(page.getByText('User', { exact: true })).toBeVisible();
  await expect(page.getByText('Joined Jan 2, 2026')).toBeVisible();
  await expect(page.locator('form[action="/api/auth/link/github"]')).toHaveCount(1);
  await expect(page.locator('form[action="/api/auth/link/twitter"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Upvoted Bot' })).toHaveAttribute('href', '/en/bots/upvoted-bot');
  await expect(page.getByText('🟡 BotHot Audit · Medium Risk')).toBeVisible();
  await expect(page.getByText('Machine translation', { exact: true })).toBeVisible();
  await expect(page.getByText('Not ranked', { exact: true })).toBeVisible();
  await expect(page.getByText('Voted Mar 4, 2026')).toBeVisible();
  expect(account.requests).toBe(1);
  expect(new URL(otherRequests[0] ?? 'http://127.0.0.1', 'http://127.0.0.1').search).toBe('');
  expect(otherRequests).toHaveLength(0);
  await expect(page.getByRole('tab', { name: 'Upvotes' })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect.poll(() => account.requests).toBe(2);
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeEnabled();
});

test('supports keyboard tab navigation without mobile horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSession(page, testSession());
  await mockAccount(page, meDto({ upvotes: { items: [], total: 0, hasMore: false } }));
  const bookmarkRequests: string[] = [];
  await page.route(BOOKMARKS_ENDPOINT, (route) => {
    bookmarkRequests.push(route.request().url());
    return route.fulfill({ json: bookmarks });
  });
  await page.goto('/en/me');

  const upvotesTab = page.getByRole('tab', { name: 'Upvotes' });
  await upvotesTab.focus();
  await upvotesTab.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Bookmarks' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Bookmarks' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  expect(bookmarkRequests).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('opens login on a list 401 while retaining the last successful tab data', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page, meDto({ upvotes: { items: [], total: 0, hasMore: false } }));
  let bookmarkRequests = 0;
  await page.route(BOOKMARKS_ENDPOINT, (route) => {
    bookmarkRequests += 1;
    return bookmarkRequests === 1
      ? route.fulfill({ json: bookmarks })
      : route.fulfill({
          status: 401,
          json: { error: { code: 'unauthenticated', message: 'PRIVATE SESSION DETAIL' } },
        });
  });
  await page.route(SUBMISSIONS_ENDPOINT, (route) => route.fulfill({ json: submissions }));
  await page.goto('/en/me');
  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Submissions' }).click();
  await expect(page.getByText('submission-1')).toBeVisible();
  await page.getByRole('tab', { name: 'Bookmarks' }).click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE SESSION DETAIL');
});

test('loads active tabs lazily with exact queries and never renders private appeal fields', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page, meDto({ upvotes: { items: [], total: 0, hasMore: false } }));
  const requests: string[] = [];
  await page.route(BOOKMARKS_ENDPOINT, (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: bookmarks });
  });
  await page.route(SUBMISSIONS_ENDPOINT, (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      json: {
        ...submissions,
        items: [{ ...submissions.items[0], reason: 'PRIVATE SUBMISSION REASON' }],
      },
    });
  });
  await page.route(APPEALS_ENDPOINT, (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      json: {
        ...appeals,
        items: [{
          ...appeals.items[0],
          reason: 'PRIVATE APPEAL REASON',
          contactEmail: 'private@example.com',
          attachments: ['https://example.com/private'],
        }],
      },
    });
  });
  await page.goto('/en/me');
  await expect(page.getByRole('tab', { name: 'Upvotes' })).toHaveAttribute('aria-selected', 'true');
  expect(requests).toHaveLength(0);

  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  await expect(page.getByText('🔴 BotHot Audit · High Risk')).toBeVisible();
  await expect(page.getByText('Bookmarked Apr 5, 2026')).toBeVisible();

  await page.getByRole('tab', { name: 'Submissions' }).click();
  await expect(page.getByText('submission-1')).toBeVisible();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'submitted-bot' })).toHaveAttribute('href', '/en/bots/submitted-bot');

  await page.getByRole('tab', { name: 'Appeals' }).click();
  await expect(page.getByText('appeal-1')).toBeVisible();
  await expect(page.getByRole('link', { name: 'appealed-bot' })).toHaveAttribute('href', '/en/bots/appealed-bot');
  await expect(page.getByText('R-01, Y-02')).toBeVisible();
  await expect(page.getByText('Revised', { exact: true })).toBeVisible();
  await expect(page.getByText('The published report was revised.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE');
  await expect(page.locator('body')).not.toContainText('private@example.com');
  await expect(page.locator('body')).not.toContainText('https://example.com/private');
  await expect(page.getByRole('tabpanel')).toHaveCount(1);

  expect(requests).toHaveLength(3);
  expect(new URL(requests[0]).searchParams.get('page')).toBe('1');
  expect(new URL(requests[0]).searchParams.get('pageSize')).toBe('20');
  expect(new URL(requests[1]).searchParams.get('page')).toBe('1');
  expect(new URL(requests[1]).searchParams.get('pageSize')).toBe('20');
  expect(new URL(requests[2]).searchParams.get('locale')).toBe('en');
});

test('keeps cached tab rows visible when a later refresh fails', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page, meDto({ upvotes: { items: [], total: 0, hasMore: false } }));
  await page.route(SUBMISSIONS_ENDPOINT, (route) => route.fulfill({ json: submissions }));
  let bookmarkRequests = 0;
  await page.route(BOOKMARKS_ENDPOINT, (route) => {
    bookmarkRequests += 1;
    return bookmarkRequests === 1
      ? route.fulfill({ json: bookmarks })
      : route.fulfill({
          status: 503,
          json: { error: { code: 'service_unavailable', message: 'PRIVATE SERVICE DETAIL' } },
        });
  });
  await page.goto('/en/me');
  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Submissions' }).click();
  await expect(page.getByText('submission-1')).toBeVisible();
  await page.getByRole('tab', { name: 'Bookmarks' }).click();

  await expect(page.getByText('The refresh failed. Showing the last successful data, which may be out of date.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE SERVICE DETAIL');
});

test('ignores a stale tab response after the active tab changes', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page, meDto({ upvotes: { items: [], total: 0, hasMore: false } }));
  let bookmarkRequests = 0;
  let releaseBookmarks: () => void = () => undefined;
  let releaseFreshBookmarks: () => void = () => undefined;
  let finishBookmarks: (fulfilled: boolean) => void = () => undefined;
  let finishFreshBookmarksRequest: () => void = () => undefined;
  const bookmarkGate = new Promise<void>((resolve) => { releaseBookmarks = resolve; });
  const freshBookmarksGate = new Promise<void>((resolve) => { releaseFreshBookmarks = resolve; });
  const bookmarksDone = new Promise<boolean>((resolve) => { finishBookmarks = resolve; });
  const freshBookmarksRequested = new Promise<void>((resolve) => { finishFreshBookmarksRequest = resolve; });
  await page.route(BOOKMARKS_ENDPOINT, async (route) => {
    bookmarkRequests += 1;
    if (bookmarkRequests > 1) {
      finishFreshBookmarksRequest();
      await freshBookmarksGate;
      return route.fulfill({ json: freshBookmarks });
    }
    let fulfilled = false;
    try {
      await bookmarkGate;
      await route.fulfill({ json: bookmarks });
      fulfilled = true;
    } finally {
      finishBookmarks(fulfilled);
    }
  });
  await page.route(SUBMISSIONS_ENDPOINT, (route) => route.fulfill({ json: submissions }));
  await page.goto('/en/me');
  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await page.getByRole('tab', { name: 'Submissions' }).click();
  await expect(page.getByText('submission-1')).toBeVisible();
  releaseBookmarks();
  expect(await bookmarksDone).toBe(true);

  await expect(page.getByRole('tab', { name: 'Submissions' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
  await expect(page.getByText('submission-1')).toBeVisible();

  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await freshBookmarksRequested;
  await expect(page.getByRole('status')).toHaveText('Loading…');
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
  releaseFreshBookmarks();
  await expect(page.getByRole('link', { name: 'Fresh Bookmarked Bot' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
});

test('keeps the cached page number when page two fails to load', async ({ page }) => {
  await mockSession(page, testSession());
  let accountRequests = 0;
  const requestedPages: Array<string | null> = [];
  await page.route(ME_ENDPOINT, (route) => {
    accountRequests += 1;
    const requestedPage = new URL(route.request().url()).searchParams.get('page');
    requestedPages.push(requestedPage);
    return requestedPage === '2'
      ? route.fulfill({
          status: 503,
          json: { error: { code: 'service_unavailable', message: 'PRIVATE SERVICE DETAIL' } },
        })
      : route.fulfill({ json: meDto() });
  });
  await page.goto('/en/me');
  await expect(page.getByRole('link', { name: 'Upvoted Bot' })).toBeVisible();

  await page.getByRole('button', { name: 'Next', exact: true }).click();

  await expect(page.getByText('The refresh failed. Showing the last successful data, which may be out of date.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Upvoted Bot' })).toBeVisible();
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  expect(accountRequests).toBe(2);
  expect(requestedPages).toEqual(['1', '2']);

  await page.route(SUBMISSIONS_ENDPOINT, (route) => route.fulfill({
    json: { items: [], total: 0, hasMore: false },
  }));
  await page.getByRole('tab', { name: 'Submissions' }).click();
  await page.getByRole('tab', { name: 'Upvotes' }).click();
  await expect.poll(() => accountRequests).toBe(3);
  expect(requestedPages).toEqual(['1', '2', '1']);
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();
});

test('ignores a previous user list response after the session account changes', async ({ page }) => {
  let currentSession = testSession();
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: currentSession }));
  await page.route(ME_ENDPOINT, (route) => {
    const base = meDto();
    const isSecondUser = currentSession.user.id === 'user-2';
    return route.fulfill({
      json: {
        ...base,
        user: { ...base.user, id: currentSession.user.id },
        identities: isSecondUser
          ? [{ provider: 'x', handle: 'second-author', linkedAt: '2026-02-03T04:05:00.000Z' }]
          : base.identities,
        upvotes: {
          ...base.upvotes,
          items: isSecondUser
            ? [{ ...base.upvotes.items[0], name: 'Second User Bot' }]
            : base.upvotes.items,
        },
      },
    });
  });
  let bookmarkRequests = 0;
  let releaseBookmarks: () => void = () => undefined;
  let releaseFreshBookmarks: () => void = () => undefined;
  let finishBookmarks: (fulfilled: boolean) => void = () => undefined;
  let finishFreshBookmarksRequest: () => void = () => undefined;
  const bookmarkGate = new Promise<void>((resolve) => { releaseBookmarks = resolve; });
  const freshBookmarksGate = new Promise<void>((resolve) => { releaseFreshBookmarks = resolve; });
  const bookmarksDone = new Promise<boolean>((resolve) => { finishBookmarks = resolve; });
  const freshBookmarksRequested = new Promise<void>((resolve) => { finishFreshBookmarksRequest = resolve; });
  await page.route(BOOKMARKS_ENDPOINT, async (route) => {
    bookmarkRequests += 1;
    if (bookmarkRequests > 1) {
      finishFreshBookmarksRequest();
      await freshBookmarksGate;
      return route.fulfill({ json: freshBookmarks });
    }
    let fulfilled = false;
    try {
      await bookmarkGate;
      await route.fulfill({ json: bookmarks });
      fulfilled = true;
    } finally {
      finishBookmarks(fulfilled);
    }
  });
  await page.goto('/en/me');
  await expect(page.getByRole('link', { name: 'Upvoted Bot' })).toBeVisible();
  await page.getByRole('tab', { name: 'Bookmarks' }).click();

  currentSession = {
    user: { id: 'user-2', role: 'user', sessionId: SECOND_SESSION_ID },
    expires: '2099-01-01T00:00:00.000Z',
  };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('link', { name: 'Second User Bot' })).toBeVisible();
  releaseBookmarks();
  expect(await bookmarksDone).toBe(true);

  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Second User Bot' })).toBeVisible();
  await expect(page.locator('#me-profile-title').locator('..').getByText('@second-author', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  await freshBookmarksRequested;
  await expect(page.getByRole('status')).toHaveText('Loading…');
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
  releaseFreshBookmarks();
  await expect(page.getByRole('link', { name: 'Fresh Bookmarked Bot' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bookmarked Bot', exact: true })).toHaveCount(0);
});

test('finishes server-side account deletion and returns home after the locale changes', async ({ page }) => {
  let currentSession: TestSession | null = testSession();
  let deleteAttempts = 0;
  let signOuts = 0;
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: currentSession }));
  await mockAccount(page);
  let releaseDelete: () => void = () => undefined;
  const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
  await page.route(DELETE_ENDPOINT, async (route) => {
    deleteAttempts += 1;
    expect(route.request().postDataJSON()).toMatchObject({ sessionId: FIRST_SESSION_ID });
    await deleteGate;
    await route.fulfill({
      json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
      headers: {
        'set-cookie': 'authjs.session-token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
      },
    });
    currentSession = null;
  });
  await page.route('**/api/auth/signout', (route) => {
    signOuts += 1;
    return route.fulfill({ json: { url: '/zh' } });
  });
  await page.route('**/zh', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>signed out</body></html>',
  }));
  await page.goto('/en/me');
  await page.evaluate(({ key }) => {
    sessionStorage.setItem(key, JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] }));
  }, { key: DRAFT_KEY });

  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect.poll(() => deleteAttempts).toBe(1);
  await page.getByRole('button', { name: '中文', exact: true }).click();
  await page.waitForURL('**/zh/me');
  releaseDelete();

  await page.waitForURL('**/zh');
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBeNull();
  expect(signOuts).toBe(0);
});

test('blocks a duplicate account deletion after the locale changes during a pending request', async ({ page }) => {
  let currentSession: TestSession | null = testSession();
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: currentSession }));
  await mockAccount(page);
  let deleteAttempts = 0;
  let releaseDelete: () => void = () => undefined;
  let finishRoute: () => void = () => undefined;
  const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
  const routeDone = new Promise<void>((resolve) => { finishRoute = resolve; });
  await page.route(DELETE_ENDPOINT, async (route) => {
    deleteAttempts += 1;
    try {
      await deleteGate;
      await route.fulfill({
        json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
      });
      currentSession = null;
    } finally {
      finishRoute();
    }
  });
  await page.route('**/zh', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>signed out</body></html>',
  }));
  await page.goto('/en/me');
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect.poll(() => deleteAttempts).toBe(1);

  try {
    await page.getByRole('button', { name: '中文', exact: true }).click();
    await page.waitForURL('**/zh/me');
    const deleteButton = page.getByRole('button', { name: '删除我的账号' });
    await expect(deleteButton).toBeVisible();
    await expect(page.getByRole('textbox', { name: '输入 DELETE 以确认' })).toHaveValue('DELETE');
    await expect(deleteButton).toBeDisabled();
    await submitAccountDeletionTwice(page);
    await expect(deleteButton).toBeDisabled();
    expect(deleteAttempts).toBe(1);
  } finally {
    releaseDelete();
    await routeDone;
    await page.waitForURL('**/zh');
  }
});

test('rejects an earlier deletion without signing out or clearing the replacement account draft', async ({ page }) => {
  let currentSession = testSession();
  let accountRequests = 0;
  let sessionRequests = 0;
  let deleteSessionId: string | undefined;
  let deleteStatus: number | null = null;
  let signOuts = 0;
  await page.route('**/api/auth/session', (route) => {
    sessionRequests += 1;
    return route.fulfill({ json: currentSession });
  });
  await page.route(ME_ENDPOINT, (route) => {
    accountRequests += 1;
    const base = meDto();
    return route.fulfill({ json: { ...base, user: { ...base.user, id: currentSession.user.id } } });
  });
  let releaseDelete: () => void = () => undefined;
  const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
  await page.route(DELETE_ENDPOINT, async (route) => {
    const payload = route.request().postDataJSON() as { sessionId?: string };
    deleteSessionId = payload.sessionId;
    await deleteGate;
    const staleSession = payload.sessionId !== currentSession.user.sessionId;
    deleteStatus = staleSession ? 409 : 200;
    await route.fulfill({
      status: deleteStatus,
      json: staleSession
        ? { error: { code: 'conflict', message: 'Conflict' } }
        : { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
    });
  });
  await page.route('**/api/auth/signout', (route) => {
    signOuts += 1;
    return route.fulfill({ json: { url: '/en' } });
  });
  await page.goto('/en/me');
  await page.evaluate(({ key }) => {
    sessionStorage.setItem(key, JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] }));
  }, { key: DRAFT_KEY });
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  currentSession = {
    user: { id: 'user-2', role: 'user', sessionId: SECOND_SESSION_ID },
    expires: '2099-01-01T00:00:00.000Z',
  };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#me-profile-title').locator('..').getByText('@test-author', { exact: true })).toBeVisible();
  await expect.poll(() => accountRequests).toBe(2);
  const replacementDraft = JSON.stringify({
    url: 'https://x.ai/bot/second-user-draft',
    reason: 'second user draft',
    citationUrls: [],
  });
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), {
    key: DRAFT_KEY,
    value: replacementDraft,
  });
  const sessionRequestsBeforeDelete = sessionRequests;
  releaseDelete();

  await expect.poll(() => deleteStatus).toBe(409);
  expect(deleteSessionId).toBe(FIRST_SESSION_ID);
  expect(sessionRequests).toBe(sessionRequestsBeforeDelete);
  await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBe(replacementDraft);
  await expect(page.getByRole('textbox', { name: 'Type DELETE to confirm' })).toHaveValue('');
  expect(signOuts).toBe(0);
});

test('deletes an ordinary account only after exact confirmation and clears the draft before returning home', async ({ page }) => {
  let currentSession: TestSession | null = testSession();
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: currentSession }));
  await mockAccount(page);
  let deleteAttempts = 0;
  let deletePayload: unknown;
  let signOuts = 0;
  let releaseDelete: () => void = () => undefined;
  let releaseHome: () => void = () => undefined;
  let finishHomeRequest: () => void = () => undefined;
  let finishDraftCleared: () => void = () => undefined;
  const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
  const homeGate = new Promise<void>((resolve) => { releaseHome = resolve; });
  const homeRequested = new Promise<void>((resolve) => { finishHomeRequest = resolve; });
  const draftCleared = new Promise<void>((resolve) => { finishDraftCleared = resolve; });
  await page.route('**/__test/draft-cleared', (route) => {
    finishDraftCleared();
    return route.fulfill({ status: 204 });
  });
  await page.route(DELETE_ENDPOINT, async (route) => {
    deleteAttempts += 1;
    deletePayload = route.request().postDataJSON();
    await deleteGate;
    await route.fulfill({
      json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
    });
    currentSession = null;
  });
  await page.route('**/api/auth/signout', (route) => {
    signOuts += 1;
    return route.fulfill({ json: { url: '/en' } });
  });
  await page.route('**/en', async (route) => {
    await draftCleared;
    finishHomeRequest();
    await homeGate;
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body>signed out</body></html>',
    });
  });
  await page.goto('/en/me');
  await page.evaluate(({ key }) => {
    sessionStorage.setItem(key, JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] }));
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (storageKey: string) {
      const result = removeItem.call(this, storageKey);
      if (storageKey === key && this.getItem(key) === null) {
        navigator.sendBeacon('/__test/draft-cleared');
      }
      return result;
    };
  }, { key: DRAFT_KEY });

  const confirmation = page.getByRole('textbox', { name: 'Type DELETE to confirm' });
  const deleteButton = page.getByRole('button', { name: 'Delete my account' });
  await expect(deleteButton).toBeDisabled();
  await confirmation.fill('delete');
  await expect(deleteButton).toBeDisabled();
  await confirmation.fill('DELETE');
  await expect(deleteButton).toBeEnabled();
  await submitAccountDeletionTwice(page);
  await expect(deleteButton).toBeDisabled();
  expect(deleteAttempts).toBe(1);
  expect(deletePayload).toEqual({ confirmation: 'DELETE', sessionId: FIRST_SESSION_ID });
  releaseDelete();

  await homeRequested;
  releaseHome();
  await page.waitForURL('**/en');
  await expect(page.getByText('signed out')).toBeVisible();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBeNull();
  expect(signOuts).toBe(0);
});

test('clears the draft when the post-delete session probe still identifies the original account', async ({ page }) => {
  const currentSession = testSession();
  let sessionRequests = 0;
  let sessionRequestsAtDelete = 0;
  await page.route('**/api/auth/session', (route) => {
    sessionRequests += 1;
    return route.fulfill({ json: currentSession });
  });
  await mockAccount(page);
  let deleteAttempts = 0;
  await page.route(DELETE_ENDPOINT, (route) => {
    deleteAttempts += 1;
    sessionRequestsAtDelete = sessionRequests;
    return route.fulfill({
      json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
    });
  });
  await page.route('**/en', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>signed out</body></html>',
  }));
  await page.goto('/en/me');
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), {
    key: DRAFT_KEY,
    value: JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] }),
  });
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  await page.waitForURL('**/en');
  expect(sessionRequests).toBe(sessionRequestsAtDelete + 1);
  expect(deleteAttempts).toBe(1);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBeNull();
});

test('preserves the draft and returns home when the post-delete session probe stalls', async ({ page }) => {
  test.setTimeout(10_000);
  let probeAfterDelete = false;
  let deleteAttempts = 0;
  await page.route('**/api/auth/session', (route) => {
    if (probeAfterDelete) return;
    return route.fulfill({ json: testSession() });
  });
  await mockAccount(page);
  await page.route(DELETE_ENDPOINT, (route) => {
    deleteAttempts += 1;
    probeAfterDelete = true;
    return route.fulfill({
      json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
    });
  });
  await page.route('**/en', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>signed out</body></html>',
  }));
  const draft = JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] });
  await page.goto('/en/me');
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: DRAFT_KEY, value: draft });
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  await page.waitForURL('**/en', { timeout: 6_500 });
  expect(deleteAttempts).toBe(1);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBe(draft);
});

for (const scenario of ['abort', 'http-error', 'malformed-json', 'other-user'] as const) {
  test(`preserves the draft and returns home once when the post-delete session probe ${scenario}`, async ({ page }) => {
    const currentSession: TestSession | null = testSession();
    const otherSession: TestSession = {
      user: { id: 'user-2', role: 'user', sessionId: SECOND_SESSION_ID },
      expires: '2099-01-01T00:00:00.000Z',
    };
    const draft = JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] });
    let probeScenario: typeof scenario | null = null;
    let sessionRequests = 0;
    let sessionRequestsAtDelete = 0;
    await page.route('**/api/auth/session', (route) => {
      sessionRequests += 1;
      if (probeScenario === 'abort') return route.abort('failed');
      if (probeScenario === 'http-error') {
        return route.fulfill({ status: 503, json: { error: 'unavailable' } });
      }
      if (probeScenario === 'malformed-json') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
      }
      if (probeScenario === 'other-user') return route.fulfill({ json: otherSession });
      return route.fulfill({ json: currentSession });
    });
    await mockAccount(page);
    let deleteAttempts = 0;
    await page.route(DELETE_ENDPOINT, (route) => {
      deleteAttempts += 1;
      sessionRequestsAtDelete = sessionRequests;
      probeScenario = scenario;
      return route.fulfill({
        json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true } satisfies DeleteAccountResponseDTO,
      });
    });
    await page.route('**/en', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body>signed out</body></html>',
    }));
    await page.goto('/en/me');
    await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: DRAFT_KEY, value: draft });
    await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
    await page.getByRole('button', { name: 'Delete my account' }).click();

    await page.waitForURL('**/en');
    expect(sessionRequests).toBe(sessionRequestsAtDelete + 1);
    expect(deleteAttempts).toBe(1);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBe(draft);
  });
}

test('explains a stale session deletion conflict without changing account state', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page);
  await page.route(DELETE_ENDPOINT, (route) => route.fulfill({
    status: 409,
    json: { error: { code: 'conflict', message: 'PRIVATE SESSION DETAIL' } },
  }));
  await page.goto('/en/me');
  const draft = JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] });
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: DRAFT_KEY, value: draft });
  const confirmation = page.getByRole('textbox', { name: 'Type DELETE to confirm' });
  await confirmation.fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  await expect(page.getByRole('region', { name: 'Delete account', exact: true }).getByRole('alert')).toHaveText('Your sign-in session changed. No account was deleted. Refresh the page before trying again.');
  await expect(confirmation).toHaveValue('DELETE');
  await expect(page.locator('#me-profile-title').locator('..').getByText('@test-author', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/me$/);
  await expect(page.locator('body')).not.toContainText('PRIVATE SESSION DETAIL');
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).toBe(draft);
});

test('opens the current locale login dialog when a pending deletion returns 401 after navigation', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page);
  await mockProviders(page);
  let deleteAttempts = 0;
  let signOuts = 0;
  let releaseDelete: () => void = () => undefined;
  const deleteGate = new Promise<void>((resolve) => { releaseDelete = resolve; });
  await page.route(DELETE_ENDPOINT, async (route) => {
    deleteAttempts += 1;
    await deleteGate;
    await route.fulfill({
      status: 401,
      json: { error: { code: 'unauthenticated', message: 'PRIVATE SESSION DETAIL' } },
    }).catch(() => undefined);
  });
  await page.route('**/api/auth/signout', (route) => {
    signOuts += 1;
    return route.fulfill({ json: { url: '/zh' } });
  });
  await page.goto('/en/me');
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect.poll(() => deleteAttempts).toBe(1);

  try {
    await page.getByRole('button', { name: '中文', exact: true }).click();
    await page.waitForURL('**/zh/me');
    await expect(page.getByRole('textbox', { name: '输入 DELETE 以确认' })).toHaveValue('DELETE');
    await expect(page.getByRole('button', { name: '删除我的账号' })).toBeDisabled();
    releaseDelete();

    await expect(page.getByRole('dialog', { name: '登录 BotHot' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '输入 DELETE 以确认' })).toHaveValue('DELETE');
    await expect(page.locator('body')).not.toContainText('PRIVATE SESSION DETAIL');
    expect(signOuts).toBe(0);
    expect(deleteAttempts).toBe(1);
  } finally {
    releaseDelete();
  }
});

test('resets an idle deletion confirmation after leaving and returning to the account page', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page);
  await page.goto('/en/me');
  await page.getByRole('textbox', { name: 'Type DELETE to confirm' }).fill('DELETE');

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.waitForURL('**/en');
  await page.goto('/en/me');
  await expect(page.getByRole('textbox', { name: 'Type DELETE to confirm' })).toHaveValue('');
});

test('retains account state on deletion failure and opens login on 401 without signing out', async ({ page }) => {
  await mockSession(page, testSession());
  await mockAccount(page);
  await mockProviders(page);
  let signOuts = 0;
  await page.route('**/api/auth/signout', (route) => {
    signOuts += 1;
    return route.fulfill({ json: { url: '/en' } });
  });
  await page.route(DELETE_ENDPOINT, (route) => route.fulfill({
    status: 401,
    json: { error: { code: 'unauthenticated', message: 'PRIVATE SESSION DETAIL' } },
  }));
  await page.goto('/en/me');
  await page.evaluate(({ key }) => {
    sessionStorage.setItem(key, JSON.stringify({ url: 'https://x.ai/bot/draft', reason: 'draft', citationUrls: [] }));
  }, { key: DRAFT_KEY });
  const confirmation = page.getByRole('textbox', { name: 'Type DELETE to confirm' });
  await confirmation.fill('DELETE');
  await page.getByRole('button', { name: 'Delete my account' }).click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(confirmation).toHaveValue('DELETE');
  await expect(page.locator('#me-profile-title').locator('..').getByText('@test-author', { exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE SESSION DETAIL');
  expect(signOuts).toBe(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)).not.toBeNull();
});

test('shows staff deletion restrictions without an active delete control', async ({ page }) => {
  await mockSession(page, testSession('admin'));
  await mockAccount(page, meDto({ user: { ...meDto().user, role: 'admin' } }));
  await page.goto('/en/me');
  await expect(page.getByText('Administrator', { exact: true })).toBeVisible();
  await expect(page.getByText('Staff accounts cannot be self-deleted. Contact an administrator.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete my account' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Type DELETE to confirm' })).toHaveCount(0);
});
