import { expect, test } from '@playwright/test';

// SEO/JSON-LD assertions are added by a later task once the homepage structured
// data lands; this suite only proves the rendered shell stays error-free.
const SMOKE_ROUTES = ['/', '/en/leaderboard', '/zh/leaderboard', '/en/news', '/zh/news'];

const IGNORED_CONSOLE_NOISE =
  /Download the React DevTools|favicon|Failed to load resource: the server responded with a status of 404/i;

for (const route of SMOKE_ROUTES) {
  test(`${route} renders without console or hydration errors`, async ({
    page,
    baseURL,
  }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

    const response = await page.goto(`${baseURL ?? ''}${route}`, {
      waitUntil: 'domcontentloaded',
    });
    expect(response?.status()).toBeLessThan(500);

    await expect(page.getByRole('main')).toBeVisible();
    // Matched by href so the localized link text (Leaderboard / 排行榜) stays irrelevant.
    await expect(
      page.locator('main a[href*="leaderboard"], header a[href*="leaderboard"]'),
    ).not.toHaveCount(0);

    const noise = problems.filter((line) => !IGNORED_CONSOLE_NOISE.test(line));
    expect(noise, noise.join('\n')).toEqual([]);
  });
}
