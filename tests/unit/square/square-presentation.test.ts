import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { SquareBotCard, SquareOfficialLink } from '@/components/public/square/square-card';
import { SquareControls } from '@/components/public/square/square-controls';
import {
  SquareEmpty,
  SquareError,
  SquareFilterWarning,
  SquareSkeleton,
} from '@/components/public/square/square-states';
import { botItem } from '../../e2e/fixtures/leaderboard';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

function render(node: ReturnType<typeof createElement>, locale: 'en' | 'zh' = 'en'): string {
  return renderToStaticMarkup(createElement(
    SessionProvider,
    null,
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === 'zh' ? zh : en, timeZone: 'UTC' },
      createElement(LoginDialogProvider, null, node),
    ),
  ));
}

function text(markup: string): string {
  return markup.replace(/<[^>]*>/g, '');
}

afterEach(() => vi.unstubAllGlobals());

describe('Square presentation', () => {
  it.each(['en', 'zh'] as const)('renders a real %s card without invented marketplace metrics', (locale) => {
    const item = {
      ...botItem('card-1', 4),
      summary: 'Public summary from the DTO',
      isSummaryMachineTranslated: true,
      category: { key: 'research', name: locale === 'zh' ? '研究' : 'Research' },
      connectors: [{ key: 'gmail', name: 'Gmail', icon: 'gmail' }],
      subTags: ['R-07'],
    };
    const markup = render(createElement(SquareBotCard, {
      item,
      locale,
      initialInstalled: true,
      installationReady: true,
      navSource: 'board',
    }), locale);

    expect(markup).toContain(`href="/${locale}/bots/card-1"`);
    expect(markup).toContain('Public summary from the DTO');
    expect(markup).toContain(locale === 'zh' ? '机器翻译' : 'Machine translation');
    expect(markup).toContain(item.category.name);
    expect(markup).toContain('Gmail');
    expect(markup).toContain(locale === 'zh' ? zh.badges.green : en.badges.green);
    expect(markup).toContain(locale === 'zh' ? '从我的 Bot 移除' : 'Remove from My Bots');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('href="https://x.ai/bot/card-1"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).not.toContain('raw_storage_key');
    expect(markup).not.toContain('<img');
    expect(text(markup)).not.toMatch(/\$|Rating|Popularity|Install count/i);
  });

  it('marks high-risk cards unranked even if a malformed item carries a rank', () => {
    const markup = render(createElement(SquareBotCard, {
      item: { ...botItem('red-card', 99, 'red'), rank: 99 },
      locale: 'en',
      initialInstalled: false,
      installationReady: true,
      navSource: 'board',
    }));

    expect(markup).toContain('Not ranked');
    expect(markup).toContain(en.badges.red);
    expect(markup).not.toContain('#99');
  });

  it('does not render an unsafe official URL as an install link', () => {
    const markup = render(createElement(SquareBotCard, {
      item: { ...botItem('unsafe-link', 1), officialUrl: 'https://example.test/bot/card-1' },
      locale: 'en',
      initialInstalled: false,
      installationReady: true,
      navSource: 'board',
    }));

    expect(markup).not.toContain('https://example.test/bot/card-1');
    expect(markup).toContain('Add to My Bots');
  });

  it('uses exact direct-link attributes and a nonblocking board beacon', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });
    const item = botItem('beacon-card', 4);
    const link = SquareOfficialLink({
      item,
      locale: 'zh',
      navSource: 'search',
      label: 'Install on x.ai',
    });
    if (!link) throw new Error('Expected a direct x.ai link');

    expect(link.props.href).toBe('https://x.ai/bot/beacon-card');
    expect(link.props.target).toBe('_blank');
    expect(link.props.rel).toBe('noopener');
    expect(link.props.onClick()).toBeUndefined();

    const [url, blob] = sendBeacon.mock.calls[0];
    expect(url).toBe('/api/v1/track/outbound');
    expect(blob.type).toBe('application/json');
    await expect(blob.text()).resolves.toBe(JSON.stringify({
      botId: 'beacon-card',
      sourcePage: 'board',
      boardType: 'all_time',
      rankPosition: 4,
      navSource: 'search',
      locale: 'zh',
    }));

    vi.stubGlobal('navigator', { sendBeacon: () => { throw new Error('blocked'); } });
    expect(link.props.onClick()).toBeUndefined();
  });

  it('keeps search and risk controls usable while disclosing unavailable categories', () => {
    const markup = render(createElement(SquareControls, {
      query: { page: 1 },
      filters: { connectors: [], categories: [] },
      filtersUnavailable: true,
      searchValue: '',
      onSearchChange: () => undefined,
      onChange: () => undefined,
    }));

    expect(markup).toContain('type="search"');
    expect(markup).toContain('id="square-category"');
    expect(markup).toContain('id="square-safety"');
    expect(markup).toMatch(/id="square-category"[^>]*disabled/);
    expect(markup).not.toMatch(/id="square-search"[^>]*disabled/);
    expect(markup).not.toMatch(/id="square-safety"[^>]*disabled/);
    expect(markup).toContain('Category options are unavailable. Search and risk filters still work.');
  });

  it('renders structural loading, genuine empty, filtered empty, and unavailable states honestly', () => {
    const skeleton = render(createElement(SquareSkeleton));
    expect(skeleton).toContain('aria-busy="true"');
    expect(skeleton).toContain('role="status"');

    const empty = render(createElement(SquareEmpty, { filtered: false, onClear: () => undefined }));
    expect(text(empty)).toContain('There are no public Bots to show yet.');

    const filtered = render(createElement(SquareEmpty, { filtered: true, onClear: () => undefined }));
    expect(text(filtered)).toContain('No Bots match these filters.');
    expect(filtered).toContain('Clear filters');

    const unavailable = render(createElement(SquareError, { onRetry: () => undefined }));
    expect(unavailable).toContain('role="alert"');
    expect(text(unavailable)).toContain('BotSquare data is unavailable. Please try again.');
    expect(text(unavailable)).not.toContain('0 bots');

    expect(render(createElement(SquareFilterWarning))).toContain('role="status"');
  });
});
