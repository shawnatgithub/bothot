import type { Page } from '@playwright/test';

export interface SquareTestSession {
  user: { id: string; name: string; role: 'user' };
  expires: string;
}

export function squareSession(userId: string): SquareTestSession {
  return {
    user: { id: userId, name: `Test User ${userId}`, role: 'user' },
    expires: '2099-01-01T00:00:00.000Z',
  };
}

export async function mockSquareSession(page: Page, session: SquareTestSession | null): Promise<void> {
  await page.route('**/api/auth/session', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(session),
  }));
}

export async function mockSquareSessionTransitions(page: Page, initialSession: SquareTestSession | null) {
  let currentSession = initialSession;
  await page.route('**/api/auth/session', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(currentSession),
  }));
  return {
    setSession(next: SquareTestSession | null) { currentSession = next; },
    async refetch() {
      await page.evaluate(() => {
        const channel = new BroadcastChannel('next-auth');
        channel.postMessage({ event: 'storage', data: { trigger: 'getSession' } });
        channel.close();
      });
    },
  };
}

export interface MockInstallationResult {
  status?: number;
  body: unknown;
}

export async function mockInstallation(
  page: Page,
  handler: (slug: string, payload: { active: boolean }) => MockInstallationResult | Promise<MockInstallationResult>,
): Promise<void> {
  await page.route('**/api/v1/bots/*/installation', async (route) => {
    const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[4] ?? '');
    const payload = route.request().postDataJSON() as { active: boolean };
    const result = await handler(slug, payload);
    await route.fulfill({
      status: result.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(result.body),
    });
  });
}
