import { expect, test, type Page } from '@playwright/test';
import type { BotDetailDTO, CreateAppealResponseDTO } from '@/types/api-contract';
import { blockExternalRequests } from './fixtures/leaderboard';

const APPEALS_ENDPOINT = /\/api\/v1\/appeals$/;
const DETAIL_ENDPOINT = /\/api\/v1\/bots\/appeal-bot(?:\?.*)?$/;
const VALID_REASON = 'The cited endpoint is no longer used by this public Bot.';
const PRIVATE_EMAIL = 'previous-owner@example.test';
const PRIVATE_ATTACHMENT = 'https://example.test/private-evidence';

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

function appealDetail(
  overrides: Partial<BotDetailDTO['appeals']> = {},
  safetyLevel: BotDetailDTO['safetyCard']['safetyLevel'] = 'red',
): BotDetailDTO {
  return {
    id: 'bot-1',
    slug: 'appeal-bot',
    name: 'Appeal Bot',
    officialUrl: 'https://x.ai/bot/appeal-bot',
    status: 'active',
    archivedAt: null,
    authorHandle: 'appeal-author',
    categories: [],
    rankings: { allTime: null, new: null, trending: null, bestHistoricalRank: null },
    summary: 'A public Bot used for appeal tests.',
    isSummaryMachineTranslated: false,
    rawUpvotes: 0,
    userUpvoted: false,
    userBookmarked: false,
    safetyCard: {
      safetyLevel,
      subTags: [],
      auditMode: 'manual',
      scannedAt: '2026-11-01T00:00:00.000Z',
      zhProofread: true,
      fallbackToEnglish: false,
      ruleHits: [
        { ruleId: 'R-01', evidence: 'Exact R-01 evidence from the DTO.' },
        { ruleId: 'Y-02', evidence: 'Exact Y-02 evidence from the DTO.' },
      ],
      permissions: [],
    },
    citations: {
      githubCount: 0,
      xCount: 0,
      xDataCutoffDate: null,
      items: [],
    },
    appeals: {
      authorVerification: 'verified',
      canAppeal: true,
      cooldownUntil: null,
      activeAppeal: null,
      publicHistory: [],
      ...overrides,
    },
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

async function mockDetail(page: Page, detail: BotDetailDTO) {
  await page.route(DETAIL_ENDPOINT, (route) => route.fulfill({ json: detail }));
}

async function fillAppeal(page: Page) {
  await page.getByRole('checkbox', { name: /R-01/ }).check();
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill(VALID_REASON);
}

async function fillPrivateAppealFields(page: Page) {
  await page.getByRole('textbox', { name: 'Contact email (optional)' }).fill(PRIVATE_EMAIL);
  await page.getByRole('button', { name: 'Add attachment URL' }).click();
  await page.getByRole('textbox', { name: 'Attachment URLs (optional) 1' }).fill(PRIVATE_ATTACHMENT);
}

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('renders a localized session-free noindex appeal page with one main landmark', async ({ page }) => {
  await mockSession(page, null);
  await mockDetail(page, appealDetail({
    authorVerification: 'unauthenticated',
    canAppeal: false,
  }));
  const response = await page.goto('/en/appeal/appeal-bot');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Appeal an audit result');
  await expect(page.getByRole('button', { name: 'Sign in to check author eligibility' })).toBeVisible();
  await expect(page.locator('main form')).toHaveCount(0);
  await expect(page.locator('main#main-content')).toHaveCount(1);
  await expect(page.locator('main main')).toHaveCount(0);
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
});

test('renders the Chinese appeal copy', async ({ page }) => {
  await mockSession(page, null);
  await mockDetail(page, appealDetail({
    authorVerification: 'unauthenticated',
    canAppeal: false,
  }));
  await page.goto('/zh/appeal/appeal-bot');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('申诉审计结果');
  await expect(page.getByRole('button', { name: '登录后检查作者资格' })).toBeVisible();
});

test('shows the D42 notice with unmodified English evidence on the Chinese appeal form', async ({ page }) => {
  await mockSession(page, testSession());
  const detail = appealDetail();
  detail.safetyCard.zhProofread = false;
  detail.safetyCard.fallbackToEnglish = true;
  detail.safetyCard.ruleHits = [
    { ruleId: 'R-01', evidence: 'Exact English evidence retained during Chinese proofreading.' },
  ];
  await mockDetail(page, detail);
  await page.goto('/zh/appeal/appeal-bot');

  await expect(page.getByText('中文版校对中，暂时显示英文原文')).toBeVisible();
  await expect(page.getByText('Exact English evidence retained during Chinese proofreading.')).toBeVisible();
});

test('shows an active appeal before cooldown and authentication states', async ({ page }) => {
  await mockSession(page, null);
  await mockDetail(page, appealDetail({
    authorVerification: 'unauthenticated',
    canAppeal: false,
    activeAppeal: {
      id: 'appeal-open',
      openedAt: '2026-11-20T12:00:00.000Z',
      dueAt: '2026-11-27T12:00:00.000Z',
    },
    cooldownUntil: '2026-12-20T12:00:00.000Z',
  }));
  await page.goto('/en/appeal/appeal-bot');

  await expect(page.getByText('An appeal is already open')).toBeVisible();
  await expect(page.getByText('appeal-open')).toBeVisible();
  await expect(page.locator('time[datetime="2026-11-20T12:00:00.000Z"]')).toBeVisible();
  await expect(page.locator('time[datetime="2026-11-27T12:00:00.000Z"]')).toBeVisible();
  await expect(page.getByText('This rule is in cooldown')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in to check author eligibility' })).toHaveCount(0);
  await expect(page.locator('main form')).toHaveCount(0);
});

test('shows cooldown before authentication and author eligibility states', async ({ page }) => {
  await mockSession(page, null);
  await mockDetail(page, appealDetail({
    authorVerification: 'unauthenticated',
    canAppeal: false,
    cooldownUntil: '2026-12-20T12:00:00.000Z',
  }));
  await page.goto('/en/appeal/appeal-bot');

  await expect(page.getByText('This rule is in cooldown')).toBeVisible();
  await expect(page.getByText(/You can appeal again after/)).toBeVisible();
  await expect(page.locator('time[datetime="2026-12-20T12:00:00.000Z"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in to check author eligibility' })).toHaveCount(0);
  await expect(page.locator('main form')).toHaveCount(0);
});

for (const state of ['not_author', 'manual_required'] as const) {
  test(`shows the ${state} explanation without a form`, async ({ page }) => {
    await mockSession(page, testSession());
    await mockDetail(page, appealDetail({ authorVerification: state, canAppeal: false }));
    await page.goto('/en/appeal/appeal-bot');

    await expect(page.getByText(state === 'not_author'
      ? 'This account is not the linked Bot author, so the appeal form is unavailable.'
      : 'Automatic author matching is unavailable. A manual author check is required before an appeal can be submitted.'
    )).toBeVisible();
    await expect(page.locator('main form')).toHaveCount(0);
  });
}

test('shows not-appealable copy for green and otherwise unavailable results', async ({ page }) => {
  await mockSession(page, testSession());
  await mockDetail(page, appealDetail({}, 'green'));
  await page.goto('/en/appeal/appeal-bot');

  await expect(page.getByText('The current audit result does not accept an appeal.')).toBeVisible();
  await expect(page.locator('main form')).toHaveCount(0);
});

test('validates rules and reason, caps attachments, and submits the exact payload once', async ({ page }) => {
  await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  let attempts = 0;
  const payloads: unknown[] = [];
  await page.route(APPEALS_ENDPOINT, async (route) => {
    attempts += 1;
    payloads.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        id: 'appeal-1',
        status: 'open',
        openedAt: '2026-11-26T10:00:00.000Z',
        dueAt: '2026-12-03T10:00:00.000Z',
      } satisfies CreateAppealResponseDTO,
    });
  });
  await page.goto('/en/appeal/appeal-bot');

  const submit = page.getByRole('button', { name: 'Submit appeal', exact: true });
  await submit.click();
  await expect(page.locator('#appeal-form-error')).toContainText('Select at least one current rule');
  expect(attempts).toBe(0);

  await page.getByRole('checkbox', { name: /R-01/ }).check();
  const reason = page.getByRole('textbox', { name: 'Reason', exact: true });
  await reason.fill('short');
  await page.getByRole('textbox', { name: 'Contact email (optional)' }).click();
  await expect(reason).toHaveAttribute('aria-invalid', 'true');
  await reason.fill(VALID_REASON);
  await page.getByRole('textbox', { name: 'Contact email (optional)' }).fill('author@example.com');

  const addAttachment = page.getByRole('button', { name: 'Add attachment URL' });
  for (let index = 0; index < 5; index += 1) {
    await addAttachment.click();
    await expect(page.getByRole('textbox', { name: /^Attachment URLs/ })).toHaveCount(index + 1);
    await page.locator(`#appeal-attachment-${index}`).fill(`https://example.com/evidence/${index}`);
  }
  await expect(addAttachment).toBeDisabled();
  await page.getByRole('button', { name: 'Remove attachment 2' }).click();
  await expect(addAttachment).toBeEnabled();
  await addAttachment.click();
  await expect(page.getByRole('textbox', { name: /^Attachment URLs/ })).toHaveCount(5);

  await submit.click();
  await expect(page.getByText('Appeal submitted')).toBeVisible();
  await expect(page.getByText('appeal-1')).toBeVisible();
  await expect(page.locator('time[datetime="2026-12-03T10:00:00.000Z"]')).toBeVisible();
  await expect(page.locator('main form')).toHaveCount(0);
  expect(attempts).toBe(1);
  expect(payloads).toEqual([{
    botId: 'bot-1',
    ruleIds: ['R-01'],
    reason: VALID_REASON,
    contactEmail: 'author@example.com',
    attachments: [
      'https://example.com/evidence/0',
      'https://example.com/evidence/2',
      'https://example.com/evidence/3',
      'https://example.com/evidence/4',
    ],
  }]);
});

test('retains fields on 409 and renders only the supplied appeal ID', async ({ page }) => {
  await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  await page.route(APPEALS_ENDPOINT, (route) => route.fulfill({
    status: 409,
    json: {
      error: {
        code: 'conflict',
        message: 'private conflict detail',
        details: { appealId: 'appeal-conflict' },
      },
    },
  }));
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();

  await expect(page.locator('form [role="alert"]')).toContainText('This action conflicts with the current appeal state.');
  await expect(page.getByText('appeal-conflict')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /R-01/ })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Reason', exact: true })).toHaveValue(VALID_REASON);
  await expect(page.locator('body')).not.toContainText('private conflict detail');
});

test('retains fields on 409 and renders only the supplied cooldown cutoff', async ({ page }) => {
  await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  await page.route(APPEALS_ENDPOINT, (route) => route.fulfill({
    status: 409,
    json: {
      error: {
        code: 'conflict',
        message: 'private cooldown detail',
        details: { cooldownUntil: '2026-12-20T12:00:00.000Z' },
      },
    },
  }));
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();

  await expect(page.getByText('This rule is in cooldown')).toBeVisible();
  await expect(page.locator('time[datetime="2026-12-20T12:00:00.000Z"]')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Reason', exact: true })).toHaveValue(VALID_REASON);
  await expect(page.locator('body')).not.toContainText('private cooldown detail');
});

test('offers a detail refresh after invalid_rule without exposing server details', async ({ page }) => {
  await mockSession(page, testSession());
  let detailRequests = 0;
  await page.route(DETAIL_ENDPOINT, (route) => {
    detailRequests += 1;
    const detail = appealDetail();
    if (detailRequests > 1) {
      detail.safetyCard.ruleHits = [{ ruleId: 'Y-02', evidence: 'Refreshed Y-02 evidence.' }];
    }
    return route.fulfill({ json: detail });
  });
  let attempts = 0;
  await page.route(APPEALS_ENDPOINT, (route) => {
    attempts += 1;
    return route.fulfill({
      status: 422,
      json: { error: { code: 'invalid_rule', message: 'private invalid-rule detail' } },
    });
  });
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();

  await expect(page.locator('form [role="alert"]')).toContainText('One or more selected rules are no longer available.');
  await page.getByRole('button', { name: 'Refresh Bot details' }).click();
  await expect(page.getByRole('checkbox', { name: /R-01/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Y-02/ })).toBeVisible();
  await expect(page.getByText('Refreshed Y-02 evidence.')).toBeVisible();
  expect(detailRequests).toBe(2);
  expect(attempts).toBe(1);
  await expect(page.locator('body')).not.toContainText('private invalid-rule detail');
});

test('opens login on 401 without clearing selected rules or reason', async ({ page }) => {
  await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: {} }));
  await page.route(APPEALS_ENDPOINT, (route) => route.fulfill({
    status: 401,
    json: { error: { code: 'unauthenticated', message: 'private session detail' } },
  }));
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();

  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /R-01/ })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Reason', exact: true })).toHaveValue(VALID_REASON);
  await expect(page.locator('body')).not.toContainText('private session detail');
});

test('clears private fields and ignores a delayed appeal success after the authenticated account changes', async ({ page }) => {
  const session = await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  let release!: () => void;
  let finishRoute!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const routeDone = new Promise<void>((resolve) => { finishRoute = resolve; });
  await page.route(APPEALS_ENDPOINT, async (route) => {
    try {
      await gate;
      await route.fulfill({
        json: {
          id: 'stale-appeal',
          status: 'open',
          openedAt: '2026-11-26T10:00:00.000Z',
          dueAt: '2026-12-03T10:00:00.000Z',
        } satisfies CreateAppealResponseDTO,
      }).catch(() => undefined);
    } finally {
      finishRoute();
    }
  });
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await fillPrivateAppealFields(page);
  const submit = page.locator('main form button[type="submit"]');
  await submit.click();
  await expect(submit).toBeDisabled();

  session.setSession({ ...testSession(), user: { id: 'user-2', name: 'Next User', role: 'user' } });
  await session.refetch();
  const reason = page.getByRole('textbox', { name: 'Reason', exact: true });
  await expect(reason).toBeVisible();
  await expect(reason).toHaveValue('');
  release();
  await routeDone;
  await expect(reason).toBeEnabled();

  await expect(reason).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Contact email (optional)' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: /Attachment URLs \(optional\)/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /R-01/ })).not.toBeChecked();
  await expect(page.getByText('Appeal submitted')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(PRIVATE_EMAIL);
  await expect(page.locator('body')).not.toContainText(PRIVATE_ATTACHMENT);
});

test('clears private fields and ignores a delayed 401 after the authenticated account changes', async ({ page }) => {
  const session = await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  await page.route('**/api/auth/providers', (route) => route.fulfill({ json: {} }));
  let release!: () => void;
  let finishRoute!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const routeDone = new Promise<void>((resolve) => { finishRoute = resolve; });
  await page.route(APPEALS_ENDPOINT, async (route) => {
    try {
      await gate;
      await route.fulfill({
        status: 401,
        json: { error: { code: 'unauthenticated', message: 'private stale session detail' } },
      }).catch(() => undefined);
    } finally {
      finishRoute();
    }
  });
  await page.goto('/en/appeal/appeal-bot');
  await fillAppeal(page);
  await fillPrivateAppealFields(page);
  const submit = page.locator('main form button[type="submit"]');
  await submit.click();
  await expect(submit).toBeDisabled();

  session.setSession({ ...testSession(), user: { id: 'user-2', name: 'Next User', role: 'user' } });
  await session.refetch();
  const reason = page.getByRole('textbox', { name: 'Reason', exact: true });
  await expect(reason).toBeVisible();
  await expect(reason).toHaveValue('');
  release();
  await routeDone;
  await expect(reason).toBeEnabled();

  await expect(reason).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Contact email (optional)' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: /Attachment URLs \(optional\)/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /R-01/ })).not.toBeChecked();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('private stale session detail');
  await expect(page.locator('body')).not.toContainText(PRIVATE_EMAIL);
  await expect(page.locator('body')).not.toContainText(PRIVATE_ATTACHMENT);
});

test('clears private fields and validation when the authenticated account changes', async ({ page }) => {
  const session = await mockSession(page, testSession());
  await mockDetail(page, appealDetail());
  await page.goto('/en/appeal/appeal-bot');
  await page.getByRole('checkbox', { name: /R-01/ }).check();
  await page.getByRole('textbox', { name: 'Reason', exact: true }).fill('short');
  await page.getByRole('textbox', { name: 'Contact email (optional)' }).fill('not-an-email');
  await page.getByRole('button', { name: 'Add attachment URL' }).click();
  await page.getByRole('textbox', { name: 'Attachment URLs (optional) 1' }).fill('not-a-url');
  await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();
  await expect(page.locator('form [role="alert"]')).toContainText('Select at least one current rule');
  await expect(page.locator('#appeal-reason')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#appeal-email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#appeal-attachment-0')).toHaveAttribute('aria-invalid', 'true');

  session.setSession({ ...testSession(), user: { id: 'user-2', name: 'Next User', role: 'user' } });
  await session.refetch();
  const reason = page.getByRole('textbox', { name: 'Reason', exact: true });
  await expect(reason).toBeVisible();

  await expect(reason).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Contact email (optional)' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: /Attachment URLs \(optional\)/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /R-01/ })).not.toBeChecked();
  await expect(page.locator('form [role="alert"]')).toHaveCount(0);
  await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#appeal-email')).not.toHaveAttribute('aria-invalid', 'true');
});

for (const failure of [
  {
    name: '429',
    status: 429,
    code: 'rate_limited',
    expected: 'Too many attempts. Your input has been kept; try again later.',
  },
  {
    name: '503',
    status: 503,
    code: 'service_unavailable',
    expected: 'The service is unavailable. Your input has been kept.',
  },
  {
    name: 'network',
    status: null,
    code: 'network',
    expected: 'The network is unavailable. Your input has been kept.',
  },
]) {
  test(`keeps appeal input and hides private details after a ${failure.name} failure`, async ({ page }) => {
    await mockSession(page, testSession());
    await mockDetail(page, appealDetail());
    await page.route(APPEALS_ENDPOINT, (route) => {
      if (failure.status === null) return route.abort('failed');
      return route.fulfill({
        status: failure.status,
        json: { error: { code: failure.code, message: `private ${failure.name} detail` } },
      });
    });
    await page.goto('/en/appeal/appeal-bot');
    await fillAppeal(page);
    await page.getByRole('button', { name: 'Submit appeal', exact: true }).click();

    await expect(page.locator('form [role="alert"]')).toContainText(failure.expected);
    await expect(page.getByRole('checkbox', { name: /R-01/ })).toBeChecked();
    await expect(page.getByRole('textbox', { name: 'Reason', exact: true })).toHaveValue(VALID_REASON);
    await expect(page.locator('body')).not.toContainText(`private ${failure.name} detail`);
  });
}
