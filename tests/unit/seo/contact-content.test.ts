import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentPage } from '@/components/public/content-page';
import { buildContactMailto, normalizeContactEmail } from '@/components/public/contact';

vi.mock('next/navigation', () => ({ notFound: vi.fn() }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getMessages: vi.fn(async () => ({
    legal: {
      contact: {
        title: 'Contact',
        description: 'Contact BotHot.',
        intro: 'Contact BotHot.',
        missing: 'Contact is unavailable.',
        emailLabel: 'Email',
      },
    },
  })),
  getTranslations: vi.fn(async () => () => 'BotHot preview'),
}));

import ContactPage from '@/app/[locale]/contact/page';

afterEach(() => vi.unstubAllEnvs());

describe('optional contact email', () => {
  it('returns null for empty or invalid values', () => {
    expect(normalizeContactEmail(undefined)).toBeNull();
    expect(normalizeContactEmail('   ')).toBeNull();
    expect(normalizeContactEmail('not-an-email')).toBeNull();
    expect(normalizeContactEmail('team@example.test\nBcc:other@example.test')).toBeNull();
  });

  it.each([
    'team..name@example.test',
    '.team@example.test',
    'team.@example.test',
    'team@example..test',
    'team@-example.test',
    'team@example-.test',
    'team@example.test?subject=injected',
    'team@example.test#fragment',
    'team@example.test/path',
  ])('rejects malformed or injectable address %s', (value) => {
    expect(normalizeContactEmail(value)).toBeNull();
  });

  it('trims a valid configured address without inventing a fallback', () => {
    expect(normalizeContactEmail(' team@example.test ')).toBe('team@example.test');
    expect(normalizeContactEmail('team+bot@example.test')).toBe('team+bot@example.test');
  });
});

describe('contact mailto links', () => {
  it.each([
    ['team?subject=injected@example.test', 'mailto:team%3Fsubject%3Dinjected@example.test'],
    ['team#fragment@example.test', 'mailto:team%23fragment@example.test'],
    ['team%name@example.test', 'mailto:team%25name@example.test'],
    ['team+bot@example.test', 'mailto:team+bot@example.test'],
  ])('keeps %s in the recipient instead of URL query or fragment syntax', (email, expected) => {
    const href = buildContactMailto(email);
    const url = new URL(href);

    expect(href).toBe(expected);
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
    expect(decodeURIComponent(url.pathname)).toBe(email);
  });

  it.each(['en', 'zh'])('renders a safe %s contact link for URL delimiters in the local part', async (locale) => {
    vi.stubEnv('NEXT_PUBLIC_CONTACT_EMAIL', 'team?subject=injected@example.test');
    const page = await ContactPage({ params: Promise.resolve({ locale }) });
    const html = renderToStaticMarkup(page);

    expect(html).toContain('href="mailto:team%3Fsubject%3Dinjected@example.test"');
    expect(html).not.toContain('href="mailto:team?subject=injected@example.test"');
  });
});

describe('static content page', () => {
  it('renders titled sections with stable anchor IDs and no nested main landmark', () => {
    const html = renderToStaticMarkup(createElement(ContentPage, {
      title: 'Privacy Policy',
      description: 'Current Phase 1 data behavior.',
      sections: [{
        id: 'accounts',
        title: 'Accounts',
        paragraphs: ['BotHot uses GitHub and X sign-in.'],
      }],
    }));

    expect(html).toMatch(/<h1[^>]*>Privacy Policy<\/h1>/);
    expect(html).toContain('id="accounts"');
    expect(html).toMatch(/<h2[^>]*>Accounts<\/h2>/);
    expect(html).toContain('BotHot uses GitHub and X sign-in.');
    expect(html).not.toContain('<main');
  });
});
