import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { SessionProvider } from 'next-auth/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import {
  MyBotsBotCard,
  MyBotsDeveloperCard,
  MyBotsDeveloperFollowForm,
  MyBotsOfficialLink,
} from '@/components/public/my-bots/my-bots-cards';
import {
  MyBotsAnonymous,
  MyBotsEmpty,
  MyBotsError,
  MyBotsSkeleton,
} from '@/components/public/my-bots/my-bots-states';
import { MyBotsTabs } from '@/components/public/my-bots/my-bots-tabs';
import type { Locale, MyBotsBotItemDTO, MyBotsDeveloperItemDTO } from '@/types/api-contract';

function render(node: ReturnType<typeof createElement>, locale: Locale = 'en'): string {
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

function bot(overrides: Partial<MyBotsBotItemDTO> = {}): MyBotsBotItemDTO {
  return {
    source: 'created', botId: 'bot-1', slug: 'bot-1', name: 'Research Bot',
    officialUrl: 'https://x.ai/bot/bot-1', summary: 'A real DTO summary.',
    isSummaryMachineTranslated: true, safetyLevel: 'yellow', rank: 4, userInstalled: false,
    ...overrides,
  };
}

const developer: MyBotsDeveloperItemDTO = {
  provider: 'github', handle: 'octo_author', followedAt: '2026-11-01T00:00:00.000Z', botCount: 5,
};

afterEach(() => vi.unstubAllGlobals());

describe('MyBots card presentation', () => {
  it.each(['en', 'zh'] as const)('renders only real Bot DTO fields in %s', (locale) => {
    const markup = render(createElement(MyBotsBotCard, {
      item: bot(), locale, onAction: () => undefined,
    }), locale);
    expect(markup).toContain(`href="/${locale}/bots/bot-1"`);
    expect(markup).toContain('A real DTO summary.');
    expect(markup).toContain(locale === 'zh' ? '机器翻译' : 'Machine translation');
    expect(markup).toContain(locale === 'zh' ? 'BotHot 审计 · 中风险' : 'BotHot Audit · Medium Risk');
    expect(markup).toContain(locale === 'zh' ? '第 4 名' : 'Rank 4');
    expect(markup).toContain(locale === 'zh' ? '添加到我的 Bot' : 'Add to My Bots');
    expect(markup).toContain('href="https://x.ai/bot/bot-1"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener"');
    expect(markup).not.toContain('raw_storage_key');
    expect(text(markup)).not.toMatch(/Rating|Popularity|Install count|\$/i);
  });

  it('shows explicit unranked text for null and high-risk ranks', () => {
    for (const item of [bot({ rank: null }), bot({ rank: 99, safetyLevel: 'red' })]) {
      const markup = render(createElement(MyBotsBotCard, { item, locale: 'en', onAction: () => undefined }));
      expect(markup).toContain('Not ranked');
      expect(markup).not.toContain('Rank 99');
    }
  });

  it('does not invent bookmark controls for Created or Installed cards', () => {
    for (const source of ['created', 'installed'] as const) {
      const markup = render(createElement(MyBotsBotCard, {
        item: bot({ source, userInstalled: source === 'installed' }), locale: 'en', onAction: () => undefined,
      }));
      expect(markup).not.toContain('Remove bookmark');
      expect(markup).not.toContain('aria-pressed="false" data-bookmark');
    }
  });

  it('renders a separate bookmark removal only for Bookmarked cards', () => {
    const markup = render(createElement(MyBotsBotCard, {
      item: bot({ source: 'bookmarked' }), locale: 'en', onAction: () => undefined, onRemoveBookmark: () => undefined,
    }));
    expect(markup).toContain('Remove bookmark');
    expect(markup).toContain('min-h-11');
  });

  it('renders real developer fields without inventing an external profile URL', () => {
    const markup = render(createElement(MyBotsDeveloperCard, {
      item: developer, locale: 'en', onUnfollow: () => undefined,
    }));
    expect(markup).toContain('GitHub');
    expect(markup).toContain('@octo_author');
    expect(markup).toContain('Nov 1, 2026');
    expect(markup).toContain('5 Bots');
    expect(markup).toContain('Unfollow');
    expect(markup).not.toContain('href=');
    expect(markup).not.toContain('identity');
  });

  it('renders a manual Follow form with explicit provider/handle labels and busy controls', () => {
    const markup = render(createElement(MyBotsDeveloperFollowForm, {
      busy: true, onFollow: () => Promise.resolve(true),
    }));
    expect(markup).toContain('aria-labelledby="developer-follow-title"');
    expect(markup).toContain('Follow a developer');
    expect(markup).toContain('name="provider"');
    expect(markup).toContain('value="x"');
    expect(markup).toContain('value="github"');
    expect(markup).toContain('name="handle"');
    expect(markup).toContain('Follow developer');
    expect(markup).toContain('disabled=""');
    expect(markup).not.toContain('raw_storage_key');
  });

  it('uses exact direct-link attributes and a nonblocking minimal-shape beacon', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });
    const link = MyBotsOfficialLink({ item: bot({ botId: 'beacon-bot', slug: 'beacon-bot', officialUrl: 'https://x.ai/bot/beacon-bot' }), locale: 'zh', label: '在 x.ai 安装' });
    expect(link.props.href).toBe('https://x.ai/bot/beacon-bot');
    expect(link.props.target).toBe('_blank');
    expect(link.props.rel).toBe('noopener');
    expect(link.props.onClick()).toBeUndefined();
    const [url, blob] = sendBeacon.mock.calls[0];
    expect(url).toBe('/api/v1/track/outbound');
    await expect(blob.text()).resolves.toBe(JSON.stringify({
      botId: 'beacon-bot', sourcePage: 'board', boardType: 'all_time', rankPosition: 4,
      navSource: 'board', locale: 'zh',
    }));
    vi.stubGlobal('navigator', { sendBeacon: () => { throw new Error('blocked'); } });
    expect(link.props.onClick()).toBeUndefined();
  });

  it('omits an unsafe official URL rather than rewriting or proxying it', () => {
    const markup = render(createElement(MyBotsBotCard, {
      item: bot({ officialUrl: 'https://example.test/bot/bot-1' }), locale: 'en', onAction: () => undefined,
    }));
    expect(markup).not.toContain('example.test');
    expect(markup).toContain('Add to My Bots');
  });
});

describe('MyBots accessible states', () => {
  it('renders structural loading without counts or private rows', () => {
    const markup = render(createElement(MyBotsSkeleton));
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('data-bot-id');
    expect(text(markup)).not.toContain('0 Bots');
  });

  it.each(['en', 'zh'] as const)('renders localized anonymous sign-in copy in %s', (locale) => {
    const markup = render(createElement(MyBotsAnonymous, { locale, onSignIn: () => undefined }), locale);
    expect(markup).toContain(locale === 'zh' ? '登录后查看我的 Bot' : 'Sign in to view My Bots');
    expect(markup).toContain('min-h-11');
  });

  it('renders four distinct empty states and their real actions', () => {
    const created = render(createElement(MyBotsEmpty, { view: 'created', locale: 'en' }));
    const installed = render(createElement(MyBotsEmpty, { view: 'installed', locale: 'en' }));
    const bookmarked = render(createElement(MyBotsEmpty, { view: 'bookmarked', locale: 'en' }));
    const developers = render(createElement(MyBotsEmpty, { view: 'developers', locale: 'en' }));
    expect(created).toContain('href="/en/submit"');
    expect(installed).toContain('href="/en/square"');
    expect(bookmarked).toContain('href="/en/square"');
    expect(bookmarked).toContain('href="/en/leaderboard"');
    expect(developers).toContain('href="/en/square"');
    expect(text(developers)).toContain('manual preference');
    expect(new Set([created, installed, bookmarked, developers]).size).toBe(4);
  });

  it('renders distinct Chinese empty actions', () => {
    expect(render(createElement(MyBotsEmpty, { view: 'created', locale: 'zh' }), 'zh')).toContain('href="/zh/submit"');
    expect(render(createElement(MyBotsEmpty, { view: 'installed', locale: 'zh' }), 'zh')).toContain('href="/zh/square"');
    expect(render(createElement(MyBotsEmpty, { view: 'bookmarked', locale: 'zh' }), 'zh')).toContain('href="/zh/leaderboard"');
    expect(text(render(createElement(MyBotsEmpty, { view: 'developers', locale: 'zh' }), 'zh'))).toContain('手动关注偏好');
  });

  it('keeps list errors honest and separate from action errors', () => {
    const list = render(createElement(MyBotsError, { onRetry: () => undefined }));
    const action = render(createElement(MyBotsError, { action: true, onRetry: () => undefined }));
    expect(list).toContain('role="alert"');
    expect(text(list)).toContain('My Bots data is unavailable');
    expect(text(list)).not.toContain('0 Bots');
    expect(text(action)).toContain('The action could not be completed');
    expect(action).not.toBe(list);
  });

  it('renders a wrapping tablist with selected/control/roving semantics and a labelled panel', () => {
    const markup = render(createElement(MyBotsTabs, {
      view: 'bookmarked', onChange: () => undefined,
    }));
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('aria-label="My Bots views"');
    expect(markup).toContain('id="my-bots-tab-bookmarked"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-controls="my-bots-panel"');
    expect(markup).toMatch(/id="my-bots-tab-bookmarked"[^>]*tabindex="0"/i);
    expect(markup).toMatch(/id="my-bots-tab-created"[^>]*tabindex="-1"/i);
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('aria-labelledby="my-bots-tab-bookmarked"');
    expect(markup).toContain('flex-wrap');
  });
});
