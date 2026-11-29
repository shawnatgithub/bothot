import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from 'next-auth/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import { botDetailFixture } from '../../fixtures/bot-detail';
import { DetailView } from '@/components/public/bot-detail/detail-view';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { buildDetailOutboundPayload, queueOutboundBeacon } from '@/components/public/bot-detail/format';

function renderDetail(overrides: Parameters<typeof botDetailFixture>[0] = {}): string {
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale: 'en', messages: en, timeZone: 'UTC' },
    createElement(
      SessionProvider,
      { session: null },
      createElement(
        LoginDialogProvider,
        null,
        createElement(DetailView, {
          initialDetail: botDetailFixture(overrides),
          locale: 'en',
          slug: 'example-bot',
        }),
      ),
    ),
  ));
}

describe('detail install link', () => {
  it('renders a direct x.ai anchor for an active Bot', () => {
    const html = renderDetail();

    expect(html).toContain('data-testid="install-link"');
    expect(html).toContain('href="https://x.ai/bot/example"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener"');
    expect(html).toContain('Go to x.ai to install');
  });

  it('does not render an install anchor for an archived Bot', () => {
    const html = renderDetail({ status: 'archived', archivedAt: '2026-11-20T00:00:00.000Z' });

    expect(html).not.toContain('data-testid="install-link"');
    expect(html).not.toContain('href="https://x.ai/bot/example"');
  });

  it('does not render an install anchor for an invalid official URL', () => {
    const html = renderDetail({ officialUrl: 'https://x.ai/bot/example?ref=unsafe' });

    expect(html).not.toContain('data-testid="install-link"');
    expect(html).not.toContain('?ref=unsafe');
  });
});

describe('detail beacon scheduling', () => {
  it('never turns a rejected beacon into a navigation error', () => {
    const payload = buildDetailOutboundPayload({
      botId: 'bot-1',
      locale: 'en',
      rankPosition: 4,
    });
    const sendBeacon = vi.fn(() => { throw new Error('quota exceeded'); });

    expect(queueOutboundBeacon(payload, sendBeacon)).toBe(false);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });
});
