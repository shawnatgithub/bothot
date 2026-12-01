import { expect, test } from '@playwright/test';
import { blockExternalRequests, boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  await blockExternalRequests(context, baseURL);
});

test('public boards expose clean canonicals and complete bilingual hreflang', async ({ page, baseURL }) => {
  for (const [path, canonical] of [
    ['/en/', '/en/'],
    ['/zh/', '/zh/'],
    ['/en/leaderboard', '/en/leaderboard'],
    ['/zh/leaderboard', '/zh/leaderboard'],
    ['/en/new', '/en/new'],
    ['/zh/trending', '/zh/trending'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}${canonical}`);
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
      'href',
      `${baseURL}${canonical.replace(/^\/zh/, '/en')}`,
    );
    await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute(
      'href',
      `${baseURL}${canonical.replace(/^\/en/, '/zh')}`,
    );
    await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
      'href',
      `${baseURL}${canonical.replace(/^\/zh/, '/en')}`,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /index/);
    await expect(page.getByRole('main')).toHaveCount(1);
  }
});

test('filtered and paginated boards remain noindex with clean board canonicals', async ({ page, baseURL }) => {
  await page.goto('/en/leaderboard?q=mail&connectors=gmail&page=2&redPage=3');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/leaderboard`);

  await page.goto('/zh/new?connectors=gmail&page=2');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/zh/new`);
});

test('robots allows methodology and blocks only private route boundaries', async ({ request, baseURL }) => {
  const response = await request.get('/robots.txt');
  expect(response.ok()).toBeTruthy();
  const text = await response.text();

  expect(text).toMatch(/^User-agent:\s*\*/im);
  expect(text).toMatch(/^Allow:\s*\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/api\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/admin\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/me\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/me\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/me\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/profile\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/profile\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/profile\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/profile\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/my-bots\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/my-bots\/$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/my-bots\$$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/my-bots\/$/im);
  expect(text).not.toMatch(/^Disallow:\s*\/en\/my-bots$/im);
  expect(text).not.toMatch(/^Disallow:\s*\/zh\/my-bots$/im);
  expect(text).toMatch(/^Disallow:\s*\/zh\/submit$/im);
  expect(text).toMatch(/^Disallow:\s*\/en\/appeal\/$/im);
  expect(text).toMatch(/^Sitemap:\s*http:\/\/127\.0\.0\.1:3000\/sitemap\.xml$/im);
  expect(text).not.toMatch(/^Disallow:\s*\/en\/me$/im);
  expect(text).not.toMatch(/^Disallow:\s*\/zh\/me$/im);
  expect(baseURL).toBe('http://127.0.0.1:3000');
});

test('default locale OG routes return real 1200x630 PNGs', async ({ request, page, baseURL }) => {
  for (const locale of ['en', 'zh'] as const) {
    const imageAlt = locale === 'zh' ? 'BotHot 排行榜与审计预览' : 'BotHot leaderboard and audit preview';
    await page.goto(`/${locale}/`);
    const metadataImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(metadataImage).toBe(`${baseURL}/${locale}/opengraph-image`);
    await expect(page.locator('meta[name="twitter:image"]'))
      .toHaveAttribute('content', `${baseURL}/${locale}/opengraph-image`);
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', imageAlt);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
    await expect(page.locator('meta[property="og:image:type"]')).toHaveAttribute('content', 'image/png');
    await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute('content', imageAlt);
    await expect(page.locator('meta[name="twitter:image:width"]')).toHaveAttribute('content', '1200');
    await expect(page.locator('meta[name="twitter:image:height"]')).toHaveAttribute('content', '630');

    const response = await request.get(`/${locale}/opengraph-image`);
    expect(response.status(), locale).toBe(200);
    expect(response.headers()['content-type'], locale).toContain('image/png');
    const bytes = await response.body();
    expect(bytes.subarray(1, 4).toString(), locale).toBe('PNG');
    expect(bytes.readUInt32BE(16), locale).toBe(1200);
    expect(bytes.readUInt32BE(20), locale).toBe(630);
    expect(new URL(metadataImage ?? '', baseURL).origin).toBe(baseURL);
  }
});

test('methodology is bilingual, factual, and exposes exactly fifteen public rules', async ({ page, baseURL }) => {
  await page.goto('/en/methodology');
  await expect(page.getByRole('heading', { level: 1, name: 'Audit Methodology' })).toBeVisible();
  await expect(page.locator('#rules tbody tr')).toHaveCount(15);
  await expect(page.getByText('GitHub: 0.45', { exact: true })).toBeVisible();
  await expect(page.getByText('X: 0.35', { exact: true })).toBeVisible();
  await expect(page.getByText('Blog/Reddit: 0.20, with no Phase 1 data', { exact: true })).toBeVisible();
  await expect(page.getByText('Phase 1 display denominator: 0.80', { exact: true })).toBeVisible();
  await expect(page.getByText('Payment never affects ranking or risk level.', { exact: true })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/methodology`);

  await page.goto('/zh/methodology');
  await expect(page.getByRole('heading', { level: 1, name: '审计方法论' })).toBeVisible();
  await expect(page.locator('#rules tbody tr')).toHaveCount(15);
  await expect(page.getByText('GitHub：0.45', { exact: true })).toBeVisible();
  await expect(page.getByText('Phase 1 展示分分母：0.80', { exact: true })).toBeVisible();
  await expect(page.getByText('任何付费都不影响排名或风险评级。', { exact: true })).toBeVisible();
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', `${baseURL}/en/methodology`);
});

test('legal pages and contact are localized, canonical, and footer-linked', async ({ page, baseURL }) => {
  for (const [locale, pages] of [
    ['en', [
      ['/privacy', 'Privacy Policy', 'Privacy Policy'],
      ['/terms', 'Terms of Service', 'Terms of Service'],
      ['/disclaimer', 'Independent Disclaimer', 'Disclaimer'],
    ]],
    ['zh', [
      ['/privacy', '隐私政策', '隐私政策'],
      ['/terms', '用户协议', '用户协议'],
      ['/disclaimer', '独立免责声明', '免责声明'],
    ]],
  ] as const) {
    for (const [path, heading, footerLabel] of pages) {
      await page.goto(`/${locale}${path}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/${locale}${path}`);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo').getByRole('link', { name: footerLabel, exact: true }))
        .toHaveAttribute('href', `/${locale}${path}`);
    }
  }

  await page.goto('/en/contact');
  await expect(page.getByRole('heading', { level: 1, name: 'Contact' })).toBeVisible();
  await expect(page.getByText('Contact email must be configured before publication.', { exact: true })).toBeVisible();
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

  await page.goto('/zh/contact');
  await expect(page.getByRole('heading', { level: 1, name: '联系我们' })).toBeVisible();
  await expect(page.getByText('发布前需配置联系邮箱。', { exact: true })).toBeVisible();
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
});

test('private account, submission, and appeal routes stay noindex without inherited canonicals', async ({ page }) => {
  for (const path of [
    '/en/me', '/zh/me', '/en/profile', '/zh/profile', '/en/my-bots', '/zh/my-bots', '/en/submit', '/zh/submit',
    '/en/appeal/example-bot', '/zh/appeal/example-bot',
  ]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"], link[hreflang]')).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(1);
  }
});

test('closed Trending explains availability and never renders supplied rows', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({ boardType: 'trending', trendingMode: 'closed' }),
  }));

  await page.goto('/en/trending?q=closed');
  await expect(page.locator('[data-trending-mode="closed"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trending is not open yet', exact: true })).toBeVisible();
  await expect(page.getByText('No Trending rows are available yet. You can submit a Bot for review.', { exact: true })).toBeVisible();
  // 页脚产品列也有投稿入口，这里只断言正文里的提示链接。
  await expect(page.locator('#main-content').getByRole('link', { name: 'Submit a Bot', exact: true }))
    .toHaveAttribute('href', '/en/submit');
  await expect(page.locator('[data-bot-id]')).toHaveCount(0);
  await expect(page.locator('[data-trending-metric]')).toHaveCount(0);
});

test('simple Trending shows only snapshot citation counts', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({
      boardType: 'trending',
      trendingMode: 'simple',
      items: [{ ...botItem('simple-bot', 1), newCitations7d: 4, weeklyGrowthRate: 1.45 }],
    }),
  }));

  await page.goto('/en/trending?q=simple');
  await expect(page.locator('[data-trending-mode="simple"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New Citations This Week', exact: true })).toBeVisible();
  await expect(page.locator('[data-bot-id="simple-bot"] [data-trending-metric="simple"]')).toHaveText('4 new citations');
  await expect(page.locator('[data-bot-id="simple-bot"]')).not.toContainText('145%');
  await expect(page.getByText('No Trending rows are available yet. You can submit a Bot for review.', { exact: true })).toHaveCount(0);
});

test('formal Trending shows signed weekly growth and preserves missing values', async ({ page }) => {
  await mockLeaderboard(page, () => ({
    body: boardDto({
      boardType: 'trending',
      trendingMode: 'formal',
      items: [
        { ...botItem('growing-bot', 1), newCitations7d: 9, weeklyGrowthRate: 1.45 },
        { ...botItem('missing-bot', 2), weeklyGrowthRate: null },
      ],
    }),
  }));

  await page.goto('/zh/trending?q=formal');
  await expect(page.locator('[data-trending-mode="formal"]')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '本周飙升', exact: true })).toBeVisible();
  await expect(page.locator('[data-bot-id="growing-bot"] [data-trending-metric="formal"]')).toHaveText('+145%');
  await expect(page.locator('[data-bot-id="missing-bot"] [data-trending-metric="formal"]')).toHaveText('暂无数据');
  await expect(page.locator('[data-bot-id="growing-bot"]')).not.toContainText('9 new citations');
});

test('mobile methodology footer links retain visible focus and 44px tap targets without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/zh/methodology');
  const footer = page.getByRole('contentinfo');
  const contact = footer.getByRole('link', { name: '联系我们', exact: true });
  await contact.focus();
  await expect(contact).toBeFocused();
  expect(await contact.evaluate((node) => {
    const style = getComputedStyle(node);
    return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
  })).toBeTruthy();
  const tapTargets = await footer.getByRole('navigation').getByRole('link').evaluateAll((links) =>
    links.map((link) => {
      const rect = link.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  );
  expect(tapTargets.length).toBeGreaterThan(0);
  for (const target of tapTargets) {
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
