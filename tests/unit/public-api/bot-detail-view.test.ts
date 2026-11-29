import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from 'next-auth/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import zh from '../../../messages/zh.json';
import { AUDIT_RULE_IDS, botDetailFixture } from '../../fixtures/bot-detail';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { SafetyCard } from '@/components/public/bot-detail/safety-card';
import { CitationList } from '@/components/public/bot-detail/citation-list';
import { DetailView } from '@/components/public/bot-detail/detail-view';
import { AppealPanel } from '@/components/public/bot-detail/appeal-panel';
import type { BotDetailDTO } from '@/types/api-contract';

function render(
  locale: 'en' | 'zh',
  node: ReturnType<typeof createElement>,
) {
  return renderToStaticMarkup(createElement(
    NextIntlClientProvider,
    { locale, messages: locale === 'zh' ? zh : en, timeZone: 'UTC' },
    createElement(
      SessionProvider,
      { session: null },
      createElement(LoginDialogProvider, null, node),
    ),
  ));
}

function renderDetail(
  locale: 'en' | 'zh' = 'en',
  overrides: Parameters<typeof botDetailFixture>[0] = {},
): string {
  return render(locale, createElement(DetailView, {
    initialDetail: botDetailFixture(overrides),
    locale,
    slug: botDetailFixture(overrides).slug,
  }));
}

describe('DetailView composition', () => {
  it('renders public metadata and personal controls without nesting another main landmark', () => {
    const html = renderDetail();

    expect(html).toContain('Example Bot');
    expect(html).toContain('@ExampleAuthor');
    expect(html).toContain('Development · Office Assistant');
    expect(html).toContain('data-testid="rankings"');
    expect(html).toContain('data-testid="vote-button"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('data-testid="bookmark-button"');
    expect(html).toContain('data-testid="share-button"');
    expect(html).toContain('data-testid="appeal-panel"');
    expect(html).not.toContain('<main');
  });

  it('suppresses the appeal entry when the current report has no rule hits', () => {
    const base = botDetailFixture();
    const html = renderDetail('en', {
      safetyCard: { ...base.safetyCard, ruleHits: [] },
      appeals: { ...base.appeals, authorVerification: 'verified', canAppeal: true },
    });

    expect(html).toContain('A new appeal is not currently available.');
    expect(html).not.toContain('href="/en/appeal/example-bot"');
  });

  it('disables archived interactions while keeping sharing available', () => {
    const html = renderDetail('en', {
      status: 'archived',
      archivedAt: '2026-11-20T00:00:00.000Z',
    });

    expect(html).toContain('Archived Bot');
    expect(html).toMatch(/data-testid="vote-button"[^>]*disabled=""/);
    expect(html).toMatch(/data-testid="bookmark-button"[^>]*disabled=""/);
    expect(html).toContain('data-testid="share-button"');
    expect(html).not.toContain('data-testid="install-link"');
  });

  it('shows the high-risk banner and keeps the public vote count', () => {
    const html = renderDetail('en', {
      rawUpvotes: 7,
      safetyCard: { ...botDetailFixture().safetyCard, safetyLevel: 'red' },
    });

    expect(html).toContain('High-risk audit result');
    expect(html).toContain('data-testid="vote-count"');
    expect(html).toContain('>7</span>');
  });

  it('allows unbroken Bot metadata and summary text to wrap', () => {
    const token = 'x'.repeat(400);
    const html = renderDetail('en', {
      name: token,
      summary: token,
      authorHandle: token,
      categories: [{ key: 'long', name: token }],
    });

    expect(html).toMatch(new RegExp(`<h1[^>]*class="[^"]*break-all[^"]*"[^>]*>${token}</h1>`));
    expect(html).toContain(`<p data-testid="summary" class="mt-2 break-all">${token}</p>`);
    expect(html).toMatch(new RegExp(`<p class="mt-2 break-all text-sm text-neutral-600">[^<]*@${token}</p>`));
    expect(html).toMatch(new RegExp(`<p class="mt-2 break-all text-sm">[^<]*<span[^>]*>[^<]*</span>\\s*${token}</p>`));
  });
});

describe('SafetyCard D42 behavior', () => {
  it('renders the whole Chinese dynamic block in English while static labels stay Chinese', () => {
    const detail = botDetailFixture();
    const safetyCard = {
      ...detail.safetyCard,
      safetyLevel: 'red' as const,
      zhProofread: false,
      fallbackToEnglish: true,
      ruleHits: [
        { ruleId: 'R-01', evidence: 'English R-01 evidence' },
        { ruleId: 'Y-02', evidence: 'English Y-02 evidence' },
      ],
    };
    const html = render('zh', createElement(SafetyCard, {
      safetyCard, locale: 'zh', activeAppeal: null,
    }));

    expect(html).toContain('中文版校对中，暂时显示英文原文');
    expect(html).toContain('安全审计');
    expect(html).toContain('data-testid="risk-badge"');
    expect(html).toContain('🔴 BotHot 审计 · 高风险');
    expect(html).toContain('向非白名单端点发送数据');
    expect(html).toContain('English R-01 evidence');
    expect(html).toContain('English Y-02 evidence');
    expect(html).not.toContain('中文证据');
    expect(html.match(/<details[^>]* open=""/g)).toHaveLength(2);
  });

  it('renders all 15 static names and falls back for an unknown ID without inference', () => {
    const base = botDetailFixture();
    const safetyCard = {
      ...base.safetyCard,
      ruleHits: [
        ...AUDIT_RULE_IDS.map((ruleId) => ({ ruleId, evidence: `Evidence ${ruleId}` })),
        { ruleId: 'G-99', evidence: 'Unknown evidence remains visible' },
      ],
    };
    const html = render('zh', createElement(SafetyCard, {
      safetyCard, locale: 'zh', activeAppeal: null,
    }));

    for (const ruleId of AUDIT_RULE_IDS) {
      expect(html).toContain(ruleId);
      expect(html).toContain(zh.auditRules[ruleId as keyof typeof zh.auditRules].name);
    }
    expect(html).toContain('G-99');
    expect(html).toContain('规则详情暂缺');
    expect(html.match(/G-99/g)).toHaveLength(1);
    expect(html.match(/Unknown evidence remains visible/g)).toHaveLength(1);
  });

  it('keeps rule details closed for non-red reports', () => {
    const html = render('en', createElement(SafetyCard, {
      safetyCard: botDetailFixture().safetyCard,
      locale: 'en',
      activeAppeal: null,
    }));

    expect(html).toContain('<details');
    expect(html).not.toMatch(/<details[^>]* open=""/);
  });

  it('shows an open appeal next to the audit state', () => {
    const base = botDetailFixture();
    const html = render('en', createElement(SafetyCard, {
      safetyCard: base.safetyCard,
      locale: 'en',
      activeAppeal: {
        id: 'appeal-1',
        openedAt: '2026-11-24T12:00:00.000Z',
        dueAt: '2026-12-01T12:00:00.000Z',
      },
    }));

    expect(html).toContain('Under appeal');
  });

  it('allows unbroken rule evidence, tags, and permission names to wrap', () => {
    const token = 'x'.repeat(400);
    const base = botDetailFixture();
    const html = render('en', createElement(SafetyCard, {
      locale: 'en',
      activeAppeal: null,
      safetyCard: {
        ...base.safetyCard,
        subTags: [`unbroken_${token}`],
        ruleHits: [{ ruleId: token, evidence: token }],
        permissions: [{ connectorKey: 'long', name: token, scope: 'write' }],
      },
    }));

    expect(html).toContain(`<p class="mt-2 whitespace-pre-wrap break-all text-sm">${token}</p>`);
    expect(html).toMatch(new RegExp(`<summary[^>]*class="[^"]*break-all[^"]*"`));
    expect(html).toMatch(new RegExp(`<span[^>]*data-testid="rule-id"[^>]*class="[^"]*break-all[^"]*"[^>]*>${token}</span>`));
    expect(html).toMatch(new RegExp(`<span class="[^"]*break-all[^"]*">unbroken_${token}</span>`));
    expect(html).toMatch(new RegExp(`<li class="break-all">${token} · Write</li>`));
  });
});

describe('AppealPanel', () => {
  const baseAppeals = botDetailFixture().appeals;

  function renderAppealPanel(input: {
    appeals?: BotDetailDTO['appeals'];
    safetyLevel?: BotDetailDTO['safetyCard']['safetyLevel'];
    locale?: 'en' | 'zh';
    slug?: string;
    hasRuleHits?: boolean;
  } = {}): string {
    const detail = botDetailFixture();
    const locale = input.locale ?? 'en';
    return render(locale, createElement(AppealPanel, {
      appeals: input.appeals ?? detail.appeals,
      safetyLevel: input.safetyLevel ?? detail.safetyCard.safetyLevel,
      locale,
      slug: input.slug ?? detail.slug,
      hasRuleHits: input.hasRuleHits ?? true,
      onLogin: () => undefined,
    }));
  }

  const entryCases: Array<{
    name: string;
    appeals: BotDetailDTO['appeals'];
    expected: string;
  }> = [
    {
      name: 'unauthenticated',
      appeals: { ...baseAppeals, authorVerification: 'unauthenticated' },
      expected: 'Sign in to check author eligibility',
    },
    {
      name: 'manual review',
      appeals: { ...baseAppeals, authorVerification: 'manual_required' },
      expected: 'Manual author review is required.',
    },
    {
      name: 'not author',
      appeals: { ...baseAppeals, authorVerification: 'not_author' },
      expected: 'does not match the Bot author',
    },
    {
      name: 'matched author',
      appeals: { ...baseAppeals, authorVerification: 'verified', canAppeal: true },
      expected: 'Start an appeal',
    },
    {
      name: 'unavailable',
      appeals: { ...baseAppeals, authorVerification: 'verified', canAppeal: false },
      expected: 'A new appeal is not currently available.',
    },
    {
      name: 'cooldown',
      appeals: {
        ...baseAppeals,
        authorVerification: 'verified',
        canAppeal: true,
        cooldownUntil: '2026-12-20T12:00:00.000Z',
      },
      expected: 'on cooldown until Dec 20, 2026',
    },
    {
      name: 'open appeal',
      appeals: {
        ...baseAppeals,
        authorVerification: 'verified',
        canAppeal: false,
        activeAppeal: {
          id: 'appeal-open-1',
          openedAt: '2026-11-24T12:00:00.000Z',
          dueAt: '2026-12-01T12:00:00.000Z',
        },
      },
      expected: 'Dec 1, 2026',
    },
  ];

  it.each(entryCases)('renders the $name entry state', ({ appeals, expected }) => {
    const html = renderAppealPanel({ appeals });

    expect(html).toContain('data-testid="appeal-panel"');
    expect(html).toContain(expected);
  });

  it('links a matched author to the encoded appeal route without inventing a form', () => {
    const html = renderAppealPanel({
      appeals: { ...baseAppeals, authorVerification: 'verified', canAppeal: true },
      slug: 'example bot/one',
    });

    expect(html).toContain('href="/en/appeal/example%20bot%2Fone"');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('type="email"');
    expect(html).not.toContain('/api/v1/appeals');
  });

  it('links manual author review to the account identity page', () => {
    const html = renderAppealPanel({
      appeals: { ...baseAppeals, authorVerification: 'manual_required' },
    });

    expect(html).toContain('href="/en/me"');
  });

  it('offers only login to an unauthenticated visitor', () => {
    const html = renderAppealPanel();

    expect(html).toContain('Sign in to check author eligibility');
    expect(html).not.toContain('/appeal/example-bot');
    expect(html).not.toContain('<form');
  });

  it('shows the localized cooldown date without an appeal link', () => {
    const html = renderAppealPanel({
      locale: 'zh',
      appeals: {
        ...baseAppeals,
        authorVerification: 'verified',
        canAppeal: true,
        cooldownUntil: '2026-12-20T12:00:00.000Z',
      },
    });

    expect(html).toContain('2026年12月20日');
    expect(html).not.toContain('/appeal/example-bot');
  });

  it('does not offer a new appeal while one is open', () => {
    const html = renderAppealPanel({
      appeals: {
        ...baseAppeals,
        authorVerification: 'verified',
        canAppeal: true,
        activeAppeal: {
          id: 'appeal-open-1',
          openedAt: '2026-11-24T12:00:00.000Z',
          dueAt: '2026-12-01T12:00:00.000Z',
        },
      },
    });

    expect(html).toContain('appeal-open-1');
    expect(html).not.toContain('/appeal/example-bot');
  });

  it('does not offer an appeal when the current report has no rule hits', () => {
    const html = renderAppealPanel({
      appeals: { ...baseAppeals, authorVerification: 'verified', canAppeal: true },
      hasRuleHits: false,
    });

    expect(html).toContain('A new appeal is not currently available.');
    expect(html).not.toContain('/appeal/example-bot');
  });

  it.each(['unauthenticated', 'verified'] as const)(
    'keeps green reports non-appealable in the %s state and renders public history',
    (authorVerification) => {
      const html = renderAppealPanel({
        safetyLevel: 'green',
        appeals: {
          ...baseAppeals,
          authorVerification,
          canAppeal: true,
          publicHistory: [{
            id: 'appeal-old-1',
            status: 'revised',
            resolution: 'Permissions were clarified in the public report.',
            resolvedAt: '2026-11-20T12:00:00.000Z',
          }],
        },
      });

      expect(html).toContain('Low-risk reports do not accept appeals.');
      expect(html).toContain('Revised');
      expect(html).toContain('Permissions were clarified in the public report.');
      expect(html).toContain('Nov 20, 2026');
      expect(html).not.toContain('Sign in to check author eligibility');
      expect(html).not.toContain('/appeal/example-bot');
    },
  );
});

describe('CitationList', () => {
  it('renders safe source links, UTC dates, counts, and the manual label', () => {
    const html = render('en', createElement(CitationList, {
      citations: botDetailFixture().citations, locale: 'en',
    }));

    expect(html).toContain('GitHub 1 · X 1');
    expect(html).toContain('X data through Nov 24, 2026');
    expect(html).toContain('href="https://github.com/example/awesome-bots"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Manually collected');
    expect(html).toMatch(/<time datetime="2026-11-24T08:00:00\.000Z"(?: class="[^"]*")?>Nov 24, 2026<\/time>/i);
  });

  it('does not create an anchor for an unsafe citation URL', () => {
    const base = botDetailFixture();
    const html = render('en', createElement(CitationList, {
      locale: 'en',
      citations: {
        ...base.citations,
        items: [{ ...base.citations.items[0], sourceUrl: 'javascript:alert(1)' }],
      },
    }));

    expect(html).not.toContain('href="javascript:');
    expect(html).not.toMatch(/<a\b/);
    expect(html).toContain('Source link unavailable');
  });

  it('allows unbroken citation handles to wrap inside the row', () => {
    const token = 'x'.repeat(400);
    const base = botDetailFixture();
    const html = render('en', createElement(CitationList, {
      locale: 'en',
      citations: {
        ...base.citations,
        items: [{ ...base.citations.items[0], citerHandle: token }],
      },
    }));

    expect(html).toMatch(new RegExp(`<li class="[^"]*min-w-0[^"]*">`));
    expect(html).toMatch(new RegExp(`<a[^>]*class="[^"]*break-all[^"]*"[^>]*>[^<]*@${token}</a>`));
  });
});
