import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { databaseSkipReason, hasE2EDatabase } from './database-availability';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

// 任务包 4 的无障碍验收：关键公开页面不得有 critical/serious 级别的 WCAG 违规，
// 且加载过程中的累计布局位移低于 0.1（等价于 Lighthouse CLS 门槛）。
const AUDITED_ROUTES = [
  '/en',
  '/zh',
  '/en/leaderboard',
  '/zh/leaderboard',
  '/en/news',
  '/zh/news',
  '/en/methodology',
];

const IMPACT_LABELS: Record<string, string> = {
  minor: 'minor',
  moderate: 'moderate',
  serious: 'serious',
  critical: 'critical',
};

test.beforeEach(async ({ context, page, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
  await mockLeaderboard(page, () => ({
    body: boardDto({
      items: [{ ...botItem('a11y-bot', 1), name: 'A11y Helper' }],
      collapsedRedItems: [],
      collapsedRedTotal: 0,
      collapsedRedHasMore: false,
    }),
  }));
});

for (const route of AUDITED_ROUTES) {
  test(`${route} reports no serious axe violations`, async ({ page, baseURL }) => {
    await page.goto(`${baseURL ?? ''}${route}`, { waitUntil: 'load' });
    await expect(page.getByRole('main')).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const blocking = results.violations
      .filter((violation) => {
        const impact = IMPACT_LABELS[violation.impact ?? ''];
        return impact === 'serious' || impact === 'critical';
      })
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        targets: violation.nodes.slice(0, 3).map((node) => ({
          target: node.target,
          reason: node.failureSummary,
        })),
      }));

    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}

test('keeps the leaderboard layout shift below the 0.1 CLS budget', async ({
  page,
  baseURL,
}) => {
  test.skip(!hasE2EDatabase, databaseSkipReason);

  await page.addInitScript(() => {
    const scope = window as unknown as { __cls: number };
    scope.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!(entry as PerformanceEntry & { hadRecentInput: boolean }).hadRecentInput) {
          scope.__cls += (entry as PerformanceEntry & { value: number }).value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  await page.goto(`${baseURL ?? ''}/en/leaderboard`, { waitUntil: 'load' });
  await expect(page.locator('[data-bot-id]').first()).toBeVisible();

  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.1);
});
