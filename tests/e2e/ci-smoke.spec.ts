import { expect, test } from '@playwright/test';

// 冒烟路由必须无 console/hydration 错误；SEO 与 JSON-LD 由下方专项用例守住。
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

type JsonLdNode = Record<string, unknown>;

function jsonLdNode(graph: JsonLdNode[], type: string): JsonLdNode {
  const node = graph.find((entry) => entry['@type'] === type);
  if (!node) throw new Error(`JSON-LD graph is missing a ${type} node`);
  return node;
}

/**
 * T-05：结构化数据必须由服务端渲染且只做事实描述。🔴 Bot 不进入 ItemList，
 * 因此这里同时守住名次一致性与担保措辞。
 */
for (const locale of ['en', 'zh'] as const) {
  test(`${locale} homepage renders SEO metadata and three JSON-LD blocks`, async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL ?? ''}/${locale}/`, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      new RegExp(`/${locale}/?$`),
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /.+/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      new RegExp(`/${locale}/opengraph-image`),
    );
    await expect(
      page.locator('head link[rel="alternate"][hreflang="x-default"]'),
    ).toHaveAttribute('href', /\/en\/?$/);

    const block = page.locator('script[type="application/ld+json"]');
    await expect(block).toHaveCount(1);
    const raw = (await block.textContent()) ?? '';
    expect(raw).not.toMatch(/"(?:Verified|Safe)"/);
    expect(raw).not.toMatch(/认证|安全保证/);

    const graph: JsonLdNode[] = JSON.parse(raw);
    expect(graph.map((node) => node['@type'])).toEqual(
      expect.arrayContaining(['Organization', 'WebSite', 'ItemList']),
    );

    expect(String(jsonLdNode(graph, 'Organization').url)).toMatch(new RegExp(`/${locale}/?$`));

    const webSite = jsonLdNode(graph, 'WebSite');
    expect(webSite.inLanguage).toEqual(['en', 'zh']);
    const searchAction = webSite.potentialAction as Record<string, string>;
    expect(searchAction.target).toContain(`/${locale}/leaderboard?q={search_term_string}`);

    const itemList = jsonLdNode(graph, 'ItemList');
    const entries = itemList.itemListElement as JsonLdNode[];
    expect(Number.isInteger(itemList.numberOfItems)).toBe(true);
    expect(entries.length).toBeLessThanOrEqual(itemList.numberOfItems as number);
    for (const entry of entries) {
      expect(entry['@type']).toBe('ListItem');
      expect(Number.isInteger(entry.position)).toBe(true);
      expect(String(entry.url)).toMatch(new RegExp(`/${locale}/bots/`));
      expect(String(entry.name).length).toBeGreaterThan(0);
    }
  });

  test(`${locale} board and news routes stay indexable with localized canonicals`, async ({
    page,
    baseURL,
  }) => {
    for (const suffix of ['/leaderboard', '/news']) {
      const path = `/${locale}${suffix}`;
      await page.goto(`${baseURL ?? ''}${path}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`${path}$`),
      );
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index/);
      await expect(
        page.locator('head link[rel="alternate"][hreflang="x-default"]'),
      ).toHaveAttribute('href', new RegExp(`/en${suffix}$`));
    }
  });
}
