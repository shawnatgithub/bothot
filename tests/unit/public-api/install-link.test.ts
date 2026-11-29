import type { ReactElement } from 'react';
import { useSession } from 'next-auth/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallLink } from '@/components/public/bot-detail/install-link';

vi.mock('next-auth/react', () => ({ useSession: vi.fn() }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(useSession).mockReset();
});

function installAnchor(session: unknown): ReactElement<{ onClick: () => void }> {
  vi.mocked(useSession).mockReturnValue({
    data: session,
    status: 'unauthenticated',
    update: vi.fn(),
  } as unknown as ReturnType<typeof useSession>);

  const anchor = InstallLink({
    botId: 'bot-1',
    officialUrl: 'https://x.ai/bot/example',
    locale: 'en',
    rankPosition: 4,
  }) as ReactElement<{ onClick: () => void }> | null;
  if (!anchor) throw new Error('Expected an active Bot install anchor');
  return anchor;
}

describe('InstallLink session metadata', () => {
  it('queues the public rank and authenticated session ID', async () => {
    const sendBeacon = vi.fn<(url: string, data: Blob) => boolean>(() => true);
    vi.stubGlobal('navigator', { sendBeacon, webdriver: false });

    installAnchor({ user: { sessionId: 'session-1' } }).props.onClick();

    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [url, data] = sendBeacon.mock.calls[0];
    expect(url).toBe('/api/v1/track/outbound');
    await expect(data.text()).resolves.toBe(JSON.stringify({
      botId: 'bot-1',
      sourcePage: 'detail',
      boardType: 'all_time',
      rankPosition: 4,
      navSource: 'external',
      locale: 'en',
      sessionId: 'session-1',
      isWebdriver: false,
    }));
  });

  it('queues an anonymous beacon when an expired session has no user object', async () => {
    const sendBeacon = vi.fn<(url: string, data: Blob) => boolean>(() => true);
    vi.stubGlobal('navigator', { sendBeacon, webdriver: false });
    const anchor = installAnchor({ expires: '2026-11-25T00:00:00.000Z' });

    expect(() => anchor.props.onClick()).not.toThrow();
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [, data] = sendBeacon.mock.calls[0];
    await expect(data.text()).resolves.toContain('"sessionId":null');
  });
});
