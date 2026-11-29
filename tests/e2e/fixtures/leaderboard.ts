import type { BrowserContext, Page } from '@playwright/test';
import type {
  LeaderboardItemDTO,
  LeaderboardResponseDTO,
  SafetyLevel,
} from '@/types/api-contract';

export function botItem(
  botId: string,
  rank: number | null,
  safetyLevel: SafetyLevel = rank === null ? 'red' : 'green',
): LeaderboardItemDTO {
  return {
    botId,
    slug: botId,
    name: `Bot ${botId}`,
    officialUrl: `https://x.ai/bot/${botId}`,
    summary: `Summary for ${botId}`,
    isSummaryMachineTranslated: false,
    rank,
    rankDelta7d: rank === null ? null : 1,
    isNew: false,
    displayScore: rank === null ? 10 : 100 - rank,
    safetyLevel,
    authorHandle: `author-${botId}`,
    category: { key: 'office', name: 'Office Assistant' },
    subTags: [],
    connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
    githubCitations: 2,
    xCitations: 3,
    rawUpvotes: 7,
    userUpvoted: false,
    userBookmarked: false,
    userInstalled: false,
  };
}

export function boardDto(overrides: Partial<LeaderboardResponseDTO> = {}): LeaderboardResponseDTO {
  return {
    snapshotDate: '2026-11-25',
    revision: 2,
    updatedAtUtc: '2026-11-25T11:30:00.000Z',
    boardType: 'all_time',
    trendingMode: 'closed',
    xDataCutoffDate: '2026-11-24',
    levelTotals: { green: 1, yellow: 0, gray: 0, red: 1 },
    items: [botItem('bot-1', 1)],
    collapsedRedItems: [botItem('red-1', null)],
    total: 1,
    hasMore: false,
    collapsedRedTotal: 1,
    collapsedRedHasMore: false,
    collapsedRedPage: 1,
    ...overrides,
  };
}

export interface MockBoardResult {
  status?: number;
  body: unknown;
}

export async function mockLeaderboard(
  page: Page,
  handler: (url: URL) => MockBoardResult | Promise<MockBoardResult>,
): Promise<void> {
  await page.route('**/api/v1/leaderboard?**', async (route) => {
    const result = await handler(new URL(route.request().url()));
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
}

export async function blockExternalRequests(context: BrowserContext, baseURL: string): Promise<void> {
  const allowedOrigin = new URL(baseURL).origin;
  await context.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin !== allowedOrigin) {
      await route.abort();
      return;
    }
    await route.continue();
  });
}
