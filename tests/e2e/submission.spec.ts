import { expect, test, type Page } from '@playwright/test';
import type { CreateSubmissionResponseDTO } from '@/types/api-contract';
import { blockExternalRequests } from './fixtures/leaderboard';

const DRAFT_KEY = 'bothot:submission-draft:v1';
const SUBMISSIONS_ENDPOINT = /\/api\/v1\/submissions$/;
const VALID_DRAFT = {
  url: 'https://x.ai/bot/example',
  reason: 'Useful public development assistant.',
  citationUrls: ['https://example.com/reference'],
};

interface TestSession {
  user: { id: string; name: string; role: 'user' };
  expires: string;
}

function testSession(): TestSession {
  return {
    user: { id: 'user-1', name: 'Test User', role: 'user' },
    expires: '2099-01-01T00:00:00.000Z',
  };
}

async function mockSession(page: Page, initial: TestSession | null) {
  let current = initial;
  await page.route('**/api/auth/session', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(current),
  }));
  return {
    setSession(next: TestSession | null) { current = next; },
    async refetch() {
      await page.evaluate(() => {
        const channel = new BroadcastChannel('next-auth');
        channel.postMessage({ event: 'storage', data: { trigger: 'getSession' } });
        channel.close();
      });
    },
  };
}

async function fillDraft(page: Page, draft = VALID_DRAFT) {
  await page.getByRole('textbox', { name: 'Official Bot URL' }).fill(draft.url);
  await page.getByRole('textbox', { name: 'Reason (optional)' }).fill(draft.reason);
  const citations = page.getByRole('textbox', { name: /^Citation URL/ });
  if (await citations.count() === 0) {
    await page.getByRole('button', { name: 'Add citation URL' }).click();
  }
  await citations.first().fill(draft.citationUrls[0] ?? '');
}

async function readDraft(page: Page) {
  return page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY);
}

async function mockSubmissionResponse(
  page: Page,
  response: { status?: number; body: CreateSubmissionResponseDTO | { error: { code: string; message: string } } },
) {
  await page.route(SUBMISSIONS_ENDPOINT, (route) => route.fulfill({
    status: response.status ?? 200,
    contentType: 'application/json',
    body: JSON.stringify(response.body),
  }));
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('renders a localized session-free noindex submission page with one main landmark', async ({ page }) => {
  await mockSession(page, null);
  const response = await page.goto('/en/submit');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Submit a Bot');
  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveAttribute('type', 'url');
  await expect(page.getByRole('textbox', { name: 'Reason (optional)' })).toHaveAttribute('maxlength', '200');
  await expect(page.locator('main form[novalidate]')).toHaveCount(1);
  await expect(page.locator('main#main-content')).toHaveCount(1);
  await expect(page.locator('main main')).toHaveCount(0);
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
});

test('renders the Chinese submission copy', async ({ page }) => {
  await mockSession(page, null);
  await page.goto('/zh/submit');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('投稿 Bot');
  await expect(page.getByRole('button', { name: '提交审核', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '官方 Bot 链接' })).toBeVisible();
});

test('restores the complete draft after reload and clears it explicitly', async ({ page }) => {
  await mockSession(page, null);
  await page.goto('/en/submit');
  await fillDraft(page);

  await expect.poll(() => readDraft(page)).toContain('https://example.com/reference');
  await page.reload();

  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue(VALID_DRAFT.url);
  await expect(page.getByRole('textbox', { name: 'Reason (optional)' })).toHaveValue(VALID_DRAFT.reason);
  await expect(page.getByRole('textbox', { name: /^Citation URL/ })).toHaveValue(VALID_DRAFT.citationUrls[0]);
  await page.getByRole('button', { name: 'Clear draft' }).click();

  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue('');
  await expect.poll(() => readDraft(page)).toBeNull();
});

test('validates on blur and submit and caps citations at five without sending invalid input', async ({ page }) => {
  await mockSession(page, null);
  let submissions = 0;
  await page.route(SUBMISSIONS_ENDPOINT, (route) => {
    submissions += 1;
    return route.fulfill({ status: 500, json: { error: { code: 'internal_error', message: 'unexpected' } } });
  });
  await page.goto('/en/submit');

  const url = page.getByRole('textbox', { name: 'Official Bot URL' });
  await url.fill('https://example.com/bot/not-x');
  await page.getByRole('textbox', { name: 'Reason (optional)' }).click();
  await expect(url).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.locator('#submission-form-error')).toContainText('Enter a canonical HTTPS x.ai/bot URL');
  expect(submissions).toBe(0);

  await url.fill(VALID_DRAFT.url);
  const addCitation = page.getByRole('button', { name: 'Add citation URL' });
  for (let index = 0; index < 5; index += 1) {
    await addCitation.click();
    await expect(page.getByRole('textbox', { name: /^Citation URL/ })).toHaveCount(index + 1);
    await page.locator(`#submission-citation-${index}`).fill(`https://example.com/${index}`);
  }
  await expect(addCitation).toBeDisabled();
  await page.getByRole('button', { name: 'Remove citation 2' }).click();
  await expect(addCitation).toBeEnabled();
});

test('opens shared login for an anonymous valid draft, returns to the same page, and never auto-submits', async ({ page }) => {
  const session = await mockSession(page, null);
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
  await page.route('**/api/auth/csrf', (route) => route.fulfill({ json: { csrfToken: 'e2e-csrf-token' } }));
  let callbackUrl: string | null = null;
  let submissions = 0;
  await page.route(/\/api\/auth\/signin\/github(?:\?.*)?$/, async (route) => {
    callbackUrl = new URLSearchParams(route.request().postData() ?? '').get('callbackUrl');
    await route.fulfill({ json: { url: callbackUrl ?? '/en/submit' } });
  });
  await page.route(SUBMISSIONS_ENDPOINT, (route) => {
    submissions += 1;
    return route.fulfill({ json: { result: 'accepted', submissionId: 'submission-1', message: 'ok' } });
  });
  await page.goto('/en/submit');
  await fillDraft(page);

  await page.getByRole('button', { name: 'Submit for review' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to BotHot' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Continue with GitHub' }).click();
  await expect.poll(() => callbackUrl).toBe('/en/submit');
  await expect(dialog).toHaveCount(0);

  session.setSession(testSession());
  await session.refetch();
  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue(VALID_DRAFT.url);
  await expect(page.getByRole('textbox', { name: 'Reason (optional)' })).toHaveValue(VALID_DRAFT.reason);
  await expect.poll(() => readDraft(page)).toContain(VALID_DRAFT.url);
  expect(submissions).toBe(0);
  await expect(page.getByRole('button', { name: 'Submit for review' })).toBeEnabled();
});

test('submits the schema payload once, shows pending state, and clears the draft only after success', async ({ page }) => {
  await mockSession(page, testSession());
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const payloads: unknown[] = [];
  await page.route(SUBMISSIONS_ENDPOINT, async (route) => {
    payloads.push(route.request().postDataJSON());
    await gate;
    await route.fulfill({
      json: { result: 'accepted', submissionId: 'submission-1', message: 'private server message' },
    });
  });
  await page.goto('/en/submit');
  await fillDraft(page);

  const submit = page.getByRole('button', { name: 'Submit for review' });
  await submit.click();
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  expect(payloads).toEqual([VALID_DRAFT]);
  expect(await readDraft(page)).toContain(VALID_DRAFT.url);
  release?.();

  await expect(page.getByRole('status').filter({ hasText: 'Submission received' })).toBeVisible();
  await expect(page.getByText('Submission ID: submission-1')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue('');
  await expect.poll(() => readDraft(page)).toBeNull();
  expect(payloads).toHaveLength(1);
  await expect(page.locator('body')).not.toContainText('private server message');
});

test('renders duplicate and rejected localized outcomes with a detail link for duplicates', async ({ page }) => {
  await mockSession(page, testSession());
  await mockSubmissionResponse(page, {
    body: { result: 'duplicate', existingBotSlug: 'existing/bot', message: 'duplicate' },
  });
  await page.goto('/en/submit');
  await fillDraft(page);
  await page.getByRole('button', { name: 'Submit for review' }).click();

  await expect(page.getByRole('status')).toContainText('This Bot is already listed.');
  await expect(page.getByRole('link', { name: 'View listed Bot' })).toHaveAttribute(
    'href',
    '/en/bots/existing%2Fbot',
  );

  await mockSubmissionResponse(page, {
    body: { result: 'rejected', message: 'private rejection detail' },
  });
  await fillDraft(page);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByRole('status')).toContainText('This submission was not accepted.');
  await expect(page.locator('body')).not.toContainText('private rejection detail');
});

test('keeps all input after rate limiting and retries successfully', async ({ page }) => {
  await mockSession(page, testSession());
  let attempts = 0;
  await page.route(SUBMISSIONS_ENDPOINT, (route) => {
    attempts += 1;
    if (attempts === 1) {
      return route.fulfill({
        status: 429,
        json: { error: { code: 'rate_limited', message: 'private rate-limit detail' } },
      });
    }
    return route.fulfill({
      json: { result: 'accepted', submissionId: 'submission-retry', message: 'ok' },
    });
  });
  await page.goto('/en/submit');
  await fillDraft(page);
  await page.getByRole('button', { name: 'Submit for review' }).click();

  await expect(page.locator('form [role="alert"]')).toHaveText(
    'Too many attempts. Your input has been kept; try again later.',
  );
  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue(VALID_DRAFT.url);
  await expect(page.getByRole('textbox', { name: 'Reason (optional)' })).toHaveValue(VALID_DRAFT.reason);
  await expect(page.getByRole('textbox', { name: /^Citation URL/ })).toHaveValue(VALID_DRAFT.citationUrls[0]);
  await expect(page.locator('body')).not.toContainText('private rate-limit detail');
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Submission ID: submission-retry')).toBeVisible();
  expect(attempts).toBe(2);
});

test('opens login on an expired 401 without clearing the draft or exposing server details', async ({ page }) => {
  await mockSession(page, testSession());
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: {} }));
  await mockSubmissionResponse(page, {
    status: 401,
    body: { error: { code: 'unauthenticated', message: 'private session detail' } },
  });
  await page.goto('/en/submit');
  await fillDraft(page);
  await page.getByRole('button', { name: 'Submit for review' }).click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Official Bot URL' })).toHaveValue(VALID_DRAFT.url);
  await expect.poll(() => readDraft(page)).toContain(VALID_DRAFT.url);
  await expect(page.locator('body')).not.toContainText('private session detail');
});

test('reports unavailable draft storage without blocking a valid submission', async ({ page }) => {
  await mockSession(page, testSession());
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() { throw new DOMException('Storage blocked', 'SecurityError'); },
    });
  });
  await mockSubmissionResponse(page, {
    body: { result: 'accepted', submissionId: 'submission-no-storage', message: 'ok' },
  });
  await page.goto('/en/submit');

  await expect(page.getByRole('status')).toHaveText(
    'This browser could not save the draft. Keep this tab open while submitting.',
  );
  await fillDraft(page);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Submission ID: submission-no-storage')).toBeVisible();
});
