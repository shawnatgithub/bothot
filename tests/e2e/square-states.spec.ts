import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { expect, test } from '@playwright/test';
import en from '../../messages/en.json';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { SquareControls } from '@/components/public/square/square-controls';
import { databaseSkipReason, hasE2EDatabase } from './database-availability';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';
import {
  mockInstallation,
  mockSquareSession,
  mockSquareSessionTransitions,
  squareSession,
} from './fixtures/square';

test.beforeEach(async ({ context, page, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
  await mockSquareSession(page, null);
});

test('shows structural loading and a retryable first-load unavailable state without fabricated zero', async ({ page }) => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await mockLeaderboard(page, async () => {
    await gate;
    return { body: boardDto() };
  });

  await page.goto('/en/square?page=invalid');
  await expect(page.getByRole('status', { name: 'Loading BotSquare…' })).toBeVisible();
  release?.();
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();

  await mockLeaderboard(page, () => ({
    status: 503,
    body: { error: { code: 'service_unavailable', message: 'private database detail' } },
  }));
  await page.goto('/en/square?page=invalid');
  const error = page.getByRole('alert').filter({ hasText: 'BotSquare data is unavailable. Please try again.' });
  await expect(error).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.getByText('0 public Bots', { exact: true })).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('private database detail');
});

test('recovers from a first-load error when retry succeeds', async ({ page }) => {
  let fail = true;
  await mockLeaderboard(page, () => fail
    ? { status: 503, body: { error: { code: 'service_unavailable', message: 'unavailable' } } }
    : { body: boardDto() });

  await page.goto('/en/square?page=invalid');
  await expect(page.getByRole('alert').filter({ hasText: 'BotSquare data is unavailable.' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();

  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'BotSquare data is unavailable.' })).toHaveCount(0);
});

test('renders genuine empty and filtered-empty states with a working clear-filters action', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({ items: [], collapsedRedItems: [], total: 0, collapsedRedTotal: 0 }),
  }));

  await page.goto('/en/square?page=invalid');
  await expect(page.getByText('There are no public Bots to show yet.')).toBeVisible();
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
  await expect(page.getByText('0 public Bots', { exact: true })).toBeVisible();

  await page.goto('/en/square?q=missing');
  await expect(page.getByText('No Bots match these filters.')).toBeVisible();
  await page.getByRole('region', { name: 'Marketplace results' })
    .getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/square$/);
  await expect(page.getByText('There are no public Bots to show yet.')).toBeVisible();
});

test('keeps malformed successful counts unavailable while retaining real cards', async ({ page }) => {
  const malformed: Record<string, unknown> = { ...boardDto() };
  delete malformed.total;
  delete malformed.collapsedRedTotal;
  await mockLeaderboard(page, () => ({ body: malformed }));

  await page.goto('/en/square?q=malformed');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page.getByText('Bot count unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText(/NaN/)).toHaveCount(0);
  await expect(page.getByText('0 public Bots', { exact: true })).toHaveCount(0);
});

test('retains the last successful cards and offers retry after a refresh failure', async ({ page }) => {
  let fail = false;
  await mockLeaderboard(page, () => fail
    ? { status: 500, body: { error: { code: 'internal_error', message: 'private detail' } } }
    : { body: boardDto({ items: [botItem('original-square', 1)] }) });

  await page.goto('/en/square?q=original');
  await expect(page.locator('[data-bot-id="original-square"]')).toBeVisible();
  fail = true;
  await page.getByRole('searchbox', { name: 'Search Bots', exact: true }).fill('refresh');

  await expect(page.getByText('Data may be out of date.')).toBeVisible();
  await expect(page.locator('[data-bot-id="original-square"]')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'BotSquare data is unavailable.' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('[data-bot-id="original-square"]')).toBeVisible();
});

test('accepts only the newest debounced search response', async ({ page }) => {
  let releaseOld: (() => void) | undefined;
  const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
  await mockLeaderboard(page, async (url) => {
    if (url.searchParams.get('q') === 'old') {
      await oldGate;
      return { body: boardDto({ items: [botItem('old-square-result', 1)] }) };
    }
    return { body: boardDto({ items: [botItem('new-square-result', 1)] }) };
  });

  await page.goto('/en/square?q=initial');
  const search = page.getByRole('searchbox', { name: 'Search Bots', exact: true });
  await search.fill('old');
  await expect(page).toHaveURL(/q=old/);
  await search.fill('new');
  await expect(page.locator('[data-bot-id="new-square-result"]')).toBeVisible();
  releaseOld?.();
  await expect(page.locator('[data-bot-id="old-square-result"]')).toHaveCount(0);
  await expect(page.locator('[data-bot-id="new-square-result"]')).toBeVisible();
});

test('renders the partial-filter presentation while retaining public cards and usable search/risk controls', async ({ page }) => {
  test.skip(!hasE2EDatabase, databaseSkipReason);
  await mockLeaderboard(page, () => ({ body: boardDto() }));
  await page.goto('/en/square?q=partial');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();

  // The route unit test exercises the server filter-service failure. Mount the
  // same real controls in their documented partial state for browser semantics.
  const markup = renderToStaticMarkup(createElement(
    SessionProvider,
    null,
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages: en, timeZone: 'UTC' },
      createElement(
        LoginDialogProvider,
        null,
        createElement(SquareControls, {
          query: { page: 1 },
          filters: { connectors: [], categories: [] },
          filtersUnavailable: true,
          searchValue: '',
          onSearchChange: () => undefined,
          onChange: () => undefined,
        }),
      ),
    ),
  ));
  await page.locator('#square-filters-heading').evaluate((heading, controlsMarkup) => {
    const section = heading.closest('section');
    if (!section) throw new Error('Square filter section is unavailable');
    section.innerHTML = controlsMarkup;
  }, markup);

  await expect(page.getByText('Category options are unavailable. Search and risk filters still work.')).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search Bots', exact: true })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Risk level', exact: true })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toBeDisabled();
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  await expect(page.locator('[data-bot-id="bot-1"]').getByRole('link', { name: 'Install on x.ai', exact: true })).toBeVisible();
});

test('does not enable authenticated writes until userInstalled hydration completes', async ({ page }) => {
  let releaseSession: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(squareSession('user-1')),
    });
  });
  let releasePersonalization: (() => void) | undefined;
  const personalizationGate = new Promise<void>((resolve) => { releasePersonalization = resolve; });
  let stallPersonalization = false;
  let personalizedRequests = 0;
  await mockLeaderboard(page, async () => {
    personalizedRequests += 1;
    if (stallPersonalization) await personalizationGate;
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userInstalled: stallPersonalization }],
      }),
    };
  });

  await page.goto('/en/square?q=hydration');
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card).toBeVisible();
  stallPersonalization = true;
  const publicRequests = personalizedRequests;
  releaseSession?.();
  await expect.poll(() => personalizedRequests).toBeGreaterThan(publicRequests);
  const add = card.getByRole('button', { name: 'Checking MyBots state…', exact: true });
  await expect(add).toBeDisabled();
  await expect(card).toContainText('Your saved state is loading. Installation changes will be enabled after it is ready.');
  await expect(add).not.toHaveAttribute('aria-pressed');

  releasePersonalization?.();
  const remove = card.getByRole('button', { name: 'Remove from My Bots', exact: true });
  await expect(remove).toBeEnabled();
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
});

test('retains public cards and retries a failed personalized installation-state refresh', async ({ page }) => {
  let releaseSession: (() => void) | undefined;
  const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    await sessionGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(squareSession('user-1')),
    });
  });
  let requests = 0;
  let failPersonalization = false;
  await mockLeaderboard(page, () => {
    requests += 1;
    if (failPersonalization) {
      failPersonalization = false;
      return { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } };
    }
    return {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userInstalled: requests > 1 }],
      }),
    };
  });

  await page.goto('/en/square?q=personalization-error');
  await expect(page.locator('[data-bot-id="bot-1"]')).toBeVisible();
  failPersonalization = true;
  releaseSession?.();
  await expect(page.getByRole('alert').filter({ hasText: 'MyBots state could not be loaded. Public details are still available.' })).toBeVisible();
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card.getByRole('button', { name: 'MyBots state unavailable', exact: true })).toBeDisabled();
  await expect(card.getByRole('link', { name: 'Install on x.ai', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('private detail');

  await page.getByRole('button', { name: 'Retry MyBots state', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Remove from My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
});

test('keeps anonymous Add usable after a failed logout refresh without leaking prior user state', async ({ page }) => {
  const sessions = await mockSquareSessionTransitions(page, squareSession('user-a'));
  let failPublicRefresh = false;
  await mockLeaderboard(page, () => failPublicRefresh
    ? { status: 503, body: { error: { code: 'service_unavailable', message: 'private detail' } } }
    : {
      body: boardDto({
        items: [{ ...botItem('bot-1', 1), userInstalled: true }],
      }),
    });
  const writes: unknown[] = [];
  await mockInstallation(page, (_slug, payload) => {
    writes.push(payload);
    return { body: { botId: 'bot-1', active: payload.active } };
  });

  await page.goto('/en/square?q=logout-failure');
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card.getByRole('button', { name: 'Remove from My Bots', exact: true })).toBeVisible();

  failPublicRefresh = true;
  sessions.setSession(null);
  await sessions.refetch();

  await expect(page.getByRole('alert').filter({ hasText: 'BotSquare data is unavailable.' })).toBeVisible();
  const add = card.getByRole('button', { name: 'Add to My Bots', exact: true });
  await expect(add).toBeEnabled();
  await expect(add).toHaveAttribute('aria-pressed', 'false');
  await add.click();
  await expect(page.getByRole('dialog', { name: 'Sign in to BotHot' })).toBeVisible();
  expect(writes).toHaveLength(0);
  await expect(page.locator('body')).not.toContainText('private detail');
});

test('resets installation state across authenticated identity changes and logout', async ({ page }) => {
  const sessions = await mockSquareSessionTransitions(page, squareSession('user-a'));
  let installed = true;
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{ ...botItem('bot-1', 1), userInstalled: installed }],
    }),
  }));

  await page.goto('/en/square?q=identity');
  const card = page.locator('[data-bot-id="bot-1"]');
  await expect(card.getByRole('button', { name: 'Remove from My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');

  installed = false;
  sessions.setSession(squareSession('user-b'));
  await sessions.refetch();
  await expect(card.getByRole('button', { name: 'Add to My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByRole('button', { name: 'Add to My Bots', exact: true })).toBeEnabled();

  installed = true;
  sessions.setSession(null);
  await sessions.refetch();
  await expect(card.getByRole('button', { name: 'Add to My Bots', exact: true }))
    .toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByRole('button', { name: 'Remove from My Bots', exact: true })).toHaveCount(0);
});
