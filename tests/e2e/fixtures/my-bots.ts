import type { Page } from '@playwright/test';
import type {
  Locale,
  MyBotsBotItemDTO,
  MyBotsDeveloperItemDTO,
  MyBotsResponseDTO,
  MyBotsView,
} from '@/types/api-contract';

export interface MyBotsTestSession {
  user: { id: string; name: string; email?: string; role: 'user' };
  expires: string;
}

export function myBotsSession(userId = 'user-1'): MyBotsTestSession {
  return {
    user: { id: userId, name: `Test User ${userId}`, role: 'user' },
    expires: '2099-01-01T00:00:00.000Z',
  };
}

export async function mockMyBotsSessionTransitions(page: Page, initialSession: MyBotsTestSession | null) {
  let currentSession = initialSession;
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: currentSession }));
  return {
    setSession(next: MyBotsTestSession | null) { currentSession = next; },
    async refetch() {
      await page.evaluate(() => {
        const channel = new BroadcastChannel('next-auth');
        channel.postMessage({ event: 'storage', data: { trigger: 'getSession' } });
        channel.close();
      });
    },
  };
}

export function myBotsBot(
  source: MyBotsBotItemDTO['source'],
  slug = `${source}-bot`,
  overrides: Partial<MyBotsBotItemDTO> = {},
): MyBotsBotItemDTO {
  return {
    source,
    botId: `id-${slug}`,
    slug,
    name: `${source} Bot`,
    officialUrl: `https://x.ai/bot/${slug}`,
    summary: `Summary for ${source}`,
    isSummaryMachineTranslated: false,
    safetyLevel: 'green',
    rank: 3,
    userInstalled: source === 'installed',
    ...overrides,
  };
}

export function myBotsDeveloper(overrides: Partial<MyBotsDeveloperItemDTO> = {}): MyBotsDeveloperItemDTO {
  return {
    provider: 'github', handle: 'octo_author', followedAt: '2026-11-01T00:00:00.000Z', botCount: 5,
    ...overrides,
  };
}

export function myBotsResponse(
  view: MyBotsView,
  overrides: { total?: number; hasMore?: boolean; empty?: boolean } = {},
): MyBotsResponseDTO {
  const total = overrides.total ?? (overrides.empty ? 0 : 1);
  const hasMore = overrides.hasMore ?? false;
  if (view === 'developers') {
    return {
      items: overrides.empty ? [] : [myBotsDeveloper()], total, hasMore,
    };
  }
  return {
    items: overrides.empty ? [] : [myBotsBot(view)], total, hasMore,
  };
}

export async function mockMyBots(
  page: Page,
  handler: (url: URL) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>,
) {
  const requests: URL[] = [];
  await page.route('**/api/v1/my-bots?**', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const result = await handler(url);
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
  return requests;
}

export function localeOf(path: string): Locale {
  return path.startsWith('/zh') ? 'zh' : 'en';
}
