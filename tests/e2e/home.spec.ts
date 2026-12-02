import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { expect, test } from '@playwright/test';
import en from '../../messages/en.json';
import zh from '../../messages/zh.json';
import type { LeaderboardItemDTO, LeaderboardResponseDTO } from '@/types/api-contract';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { HomeBotPreview } from '@/components/public/home/home-bot-preview';
import { HomeNewsSection } from '@/components/public/home/home-news';
import { newsItem } from '../fixtures/news';
import { boardDto, botItem, mockLeaderboard } from './fixtures/leaderboard';

const LOCAL_ORIGIN = 'http://127.0.0.1:3000';

function renderBotCard(item: LeaderboardItemDTO): string {
  return renderToStaticMarkup(createElement(
    SessionProvider,
    null,
    createElement(
      NextIntlClientProvider,
      { locale: 'en', messages: en, timeZone: 'UTC' },
      createElement(
        LoginDialogProvider,
        null,
        createElement(HomeBotPreview, { items: [item], locale: 'en' }),
      ),
    ),
  ));
}

function renderNewsMarkup(locale: 'en' | 'zh', stale = false): string {
  const items = [
    newsItem(),
    newsItem({
      id: 'news_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFH',
      canonicalUrl: 'https://github.blog/changelog/github-copilot-agent/',
      articleUrl: 'https://github.blog/changelog/github-copilot-agent/',
      title: 'GitHub Copilot agent update',
      summary: 'GitHub adds agent workflows for Copilot.',
      sourceName: 'GitHub Changelog',
      sourceUrl: 'https://github.blog/changelog/',
      publishedAt: '2026-11-23T08:30:00.000Z',
    }),
  ];
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale, messages: locale === 'en' ? en : zh, timeZone: 'UTC' },
    createElement(HomeNewsSection, {
      locale,
      news: {
        status: 'ready',
        items,
        refreshedAt: '2026-11-24T12:00:00.000Z',
        stale,
      },
    }),
  ));
}

async function mountNews(page: import('@playwright/test').Page, markup: string): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate((content) => {
    const section = document.querySelector('section[aria-labelledby="home-news-title"]');
    const target = section?.querySelector('div.grid')?.lastElementChild;
    if (!(target instanceof HTMLElement)) throw new Error('Home news container is unavailable');
    target.innerHTML = content;
  }, markup);
}

test.beforeEach(async ({ context }) => {
  await context.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin !== LOCAL_ORIGIN) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await context.route('**/api/auth/session', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: 'null',
  }));
});

test('renders the English discovery dashboard with canonical metadata and real route links', async ({ page, baseURL }) => {
  await page.goto('/en/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Independent Grok Bot rankings and audits',
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'View the leaderboard', exact: true }))
    .toHaveAttribute('href', '/en/leaderboard');
  await expect(main.getByRole('link', { name: 'Browse Bot Square', exact: true }))
    .toHaveAttribute('href', '/en/square');

  const boards = main.getByRole('region', { name: 'Choose your board' });
  for (const [name, href] of [
    ['All-time', '/en/leaderboard'],
    ['New', '/en/new'],
    ['Trending', '/en/trending'],
  ] as const) {
    // 整卡链接的可访问名含序号与副标题（SC 2.5.3），因此按子串匹配标题。
    await expect(boards.getByRole('link', { name })).toHaveAttribute('href', href);
  }

  await expect(
    main.getByRole('region', { name: 'Top Bots' })
      .getByRole('link', { name: 'View the full leaderboard' }),
  ).toHaveAttribute('href', '/en/leaderboard');
  await expect(
    main.getByRole('region', { name: 'Latest Bots' })
      .getByRole('link', { name: 'View new Bots' }),
  ).toHaveAttribute('href', '/en/new');
  await expect(main.getByRole('region', { name: 'Explore by category' })).toBeVisible();
  for (const index of ['01 / boards', '02 / top-bots', '03 / latest-bots', '04 / categories', '05 / news']) {
    await expect(main.locator(`[data-index="${index}"]`)).toBeVisible();
  }
  for (const label of ['01 / SNAPSHOT', '06 / NEWS']) {
    await expect(main.getByText(label, { exact: true })).toHaveCount(0);
  }
  await expect(main.getByRole('heading', { name: 'Audit snapshot' })).toHaveCount(0);
  await expect(
    main.getByRole('img', { name: 'Abstract network of connected automation nodes' }),
  ).toBeVisible();

  const news = main.getByRole('region', { name: 'Official-source news' });
  await expect(news.getByRole('status')).toHaveText(
    /No relevant official-source news is available yet\.|Official-source news is temporarily unavailable\. Bot rankings and categories remain available\./,
  );
  await expect(news.getByRole('article')).toHaveCount(0);

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/en/`);
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', `${baseURL}/en/`);
  await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', `${baseURL}/zh/`);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${baseURL}/en/`);
  await expect(page).toHaveTitle(/Independent Grok Bot Rankings & Audits/);
});

test('renders the Chinese dashboard with localized metadata, CTAs, and honest news state', async ({ page, baseURL }) => {
  await page.goto('/zh/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('独立 Grok Bot 排行榜与审计');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: '查看排行榜', exact: true }))
    .toHaveAttribute('href', '/zh/leaderboard');
  await expect(main.getByRole('link', { name: '浏览 Bot 广场', exact: true }))
    .toHaveAttribute('href', '/zh/square');

  for (const index of ['01 / boards', '02 / top-bots', '03 / latest-bots', '04 / categories', '05 / news']) {
    await expect(main.locator(`[data-index="${index}"]`)).toBeVisible();
  }
  for (const chineseLabel of [['01 / boards', '01 / 榜单'], ['04 / categories', '04 / 分类'], ['05 / news', '05 / 新闻']] as const) {
    await expect(main.locator(`[data-index="${chineseLabel[0]}"]`)).toHaveText(chineseLabel[1]);
  }
  for (const englishLabel of ['01 / SNAPSHOT', '06 / NEWS']) {
    await expect(main.getByText(englishLabel, { exact: true })).toHaveCount(0);
  }
  await expect(main.getByRole('heading', { name: '审计快照' })).toHaveCount(0);
  await expect(
    main.getByRole('img', { name: '自动化节点互联的抽象网络' }),
  ).toBeVisible();

  const boards = main.getByRole('region', { name: '选择榜单' });
  for (const [name, href] of [
    ['总榜', '/zh/leaderboard'],
    ['新上榜', '/zh/new'],
    ['本周飙升', '/zh/trending'],
  ] as const) {
    // 整卡链接的可访问名含序号与副标题（SC 2.5.3），因此按子串匹配标题。
    await expect(boards.getByRole('link', { name })).toHaveAttribute('href', href);
  }

  const news = main.getByRole('region', { name: '官方来源新闻' });
  await expect(news.getByRole('status')).toHaveText(
    /暂时没有相关的官方来源新闻。|官方来源新闻暂时无法加载。Bot 排行榜和分类仍可查看。/,
  );
  await expect(news.getByRole('article')).toHaveCount(0);

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/zh/`);
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute('href', `${baseURL}/en/`);
  await expect(page.locator('link[hreflang="zh-Hans"]')).toHaveAttribute('href', `${baseURL}/zh/`);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${baseURL}/en/`);
  await expect(page).toHaveTitle(/独立 Grok Bot 排行榜与审计/);
});

test('keeps the dashboard within a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/en/');

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Abstract network of connected automation nodes' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Choose your board' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
});

test('credits open-license imagery in the footer', async ({ page }) => {
  await page.goto('/en/');

  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Digital Abstraction: Neural Network Glow' }))
    .toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Digital_Abstraction_Neural_Network_Glow_(55258890373).jpg');
  await expect(footer.getByRole('link', { name: 'CC BY 4.0' }))
    .toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(footer.getByRole('link', { name: 'NASA Webb Telescope Mirrors Installed with Robotic Arm Precision' }))
    .toHaveAttribute('href', 'https://www.flickr.com/photos/24662369@N07/24544051132');
  await expect(footer.getByRole('link', { name: 'CC BY 2.0' }))
    .toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/');
  await expect(footer).toContainText('Cropped for display.');
});

test('keeps long BotCard text inside the home grid at 320px', async ({ page }) => {
  const longName = 'N'.repeat(240);
  const longSummary = 'S'.repeat(240);
  const longConnector = 'C'.repeat(240);
  const longRule = 'R'.repeat(240);
  const item = {
    ...botItem('long-content', 1),
    name: longName,
    summary: longSummary,
    connectors: [{ key: 'long-connector', name: longConnector, icon: 'gmail' }],
    subTags: [longRule],
  };
  await mockLeaderboard(page, () => ({ body: boardDto({ items: [item] }) }));
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/en/');
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => { await document.fonts.ready; });

  // The homepage preview is server-rendered, so browser API interception cannot
  // replace its SSR data. Mount the real card in the homepage grid contract,
  // creating that grid when the current snapshot is unavailable.
  const mockedItem = await page.evaluate(async () => {
    const response = await fetch('/api/v1/leaderboard?board=all_time&locale=en&page=1&redPage=1&pageSize=50');
    if (!response.ok) throw new Error(`Mocked leaderboard returned ${response.status}`);
    const body = await response.json() as LeaderboardResponseDTO;
    return body.items[0];
  });
  const cardMarkup = renderBotCard(mockedItem);
  expect(cardMarkup).toContain('data-bot-id="long-content"');

  const injectedCount = await page.evaluate((markup) => {
    const section = document.querySelector('section[aria-labelledby="home-top-title"]');
    let grid = section?.querySelector('div.grid');
    if (!grid && section) {
      grid = document.createElement('div');
      grid.className = 'mt-7 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3';
      section.append(grid);
    }
    if (!(grid instanceof HTMLElement)) throw new Error('Home top-Bot section is unavailable');
    grid.insertAdjacentHTML('beforeend', markup);
    return grid.querySelectorAll('article[data-bot-id="long-content"]').length;
  }, cardMarkup);
  expect(injectedCount).toBe(1);

  const card = page.locator('article[data-bot-id="long-content"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  await expect(card.locator('h3')).toHaveText(longName);
  await expect(card.locator('p').first()).toHaveText(longSummary);
  await expect(card.getByText(longConnector, { exact: true })).toBeVisible();
  await expect(card.getByText(`Rule ${longRule}`, { exact: true })).toBeVisible();

  const bounds = await card.evaluate((element) => {
    const targets = [
      element,
      ...element.querySelectorAll('h3, p, span.rounded'),
    ];
    return targets.map((target) => {
      const rect = target.getBoundingClientRect();
      return {
        tag: target.tagName,
        text: target.textContent?.slice(0, 24) ?? '',
        left: rect.left,
        right: rect.right,
        height: rect.height,
        clientWidth: target.clientWidth,
        scrollWidth: target.scrollWidth,
      };
    });
  });

  expect(bounds.length).toBeGreaterThan(4);
  for (const target of bounds) {
    expect(target.left, `${target.tag} ${target.text} left edge`).toBeGreaterThanOrEqual(0);
    expect(target.right, `${target.tag} ${target.text} right edge`).toBeLessThanOrEqual(320);
    expect(target.height, `${target.tag} ${target.text} visibility`).toBeGreaterThan(0);
    expect(target.scrollWidth, `${target.tag} ${target.text} internal overflow`)
      .toBeLessThanOrEqual(target.clientWidth + 1);
  }
});

test('renders desktop official news cards with direct sources and a stale notice', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/');
  await mountNews(page, renderNewsMarkup('en', true));

  const news = page.getByRole('region', { name: 'Official-source news' });
  await expect(news.getByRole('article')).toHaveCount(2);
  await expect(news.getByText('OpenAI describes new tools for agent automation.')).toBeVisible();
  await expect(news.getByText('GitHub Changelog', { exact: true })).toBeVisible();
  const articleLink = news.getByRole('link', { name: 'Read article' }).first();
  await expect(articleLink).toHaveAttribute('href', 'https://openai.com/news/agent-automation/');
  await expect(articleLink).toHaveAttribute('target', '_blank');
  await expect(articleLink).toHaveAttribute('rel', 'noopener');
  await expect(news.getByRole('status')).toContainText('Live collection is delayed.');
  await expect(page.getByRole('region', { name: 'Top Bots' })).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('keeps Chinese source summaries and news cards inside a 390px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/zh/');
  await mountNews(page, renderNewsMarkup('zh'));

  const news = page.getByRole('region', { name: '官方来源新闻' });
  await expect(news.getByRole('article')).toHaveCount(2);
  await expect(news.getByText('英文来源摘要（非中文翻译）', { exact: true }).first()).toBeVisible();
  await expect(news.getByText('OpenAI describes new tools for agent automation.')).toBeVisible();
  await expect(news.getByText('2026年11月23日', { exact: true }).first()).toBeVisible();

  const overflow = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - window.innerWidth,
    articles: Array.from(document.querySelectorAll('section[aria-labelledby="home-news-title"] article'))
      .map((article) => article.scrollWidth - article.clientWidth),
  }));
  expect(overflow.page).toBeLessThanOrEqual(0);
  for (const amount of overflow.articles) expect(amount).toBeLessThanOrEqual(1);
});
