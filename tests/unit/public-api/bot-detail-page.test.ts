import { createElement, Fragment } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { botDetailFixture } from '../../fixtures/bot-detail';

const boundary = vi.hoisted(() => ({
  getBotDetail: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }),
  setRequestLocale: vi.fn(),
  auth: vi.fn(() => { throw new Error('Server page must not read auth'); }),
  requestCache: new Map<unknown, Array<{ args: unknown[]; value: unknown }>>(),
}));

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    // The default React build makes cache() a no-op; model the Server Component request cache.
    cache: <Args extends unknown[], Result>(fn: (...args: Args) => Result) =>
      (...args: Args): Result => {
        let entries = boundary.requestCache.get(fn);
        if (!entries) {
          entries = [];
          boundary.requestCache.set(fn, entries);
        }
        const cached = entries.find((entry) => (
          entry.args.length === args.length
          && args.every((arg, index) => Object.is(arg, entry.args[index]))
        ));
        if (cached) return cached.value as Result;
        const value = fn(...args);
        entries.push({ args, value });
        return value;
      },
  };
});

vi.mock('@/lib/public-api/detail', () => ({ getBotDetail: boundary.getBotDetail }));
vi.mock('next/navigation', () => ({ notFound: boundary.notFound }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: boundary.setRequestLocale,
  getTranslations: vi.fn(async ({ locale }: { locale: string }) => (
    key: string,
    values?: { name?: string },
  ) => (
    key === 'metaTitle'
      ? `${values?.name} | BotHot ${locale === 'zh' ? '审计' : 'Audit'}`
      : key
  )),
}));
vi.mock('@/components/public/bot-detail/detail-view', () => ({
  DetailView: ({ initialDetail }: { initialDetail: { name: string } }) => (
    createElement('h1', null, initialDetail.name)
  ),
}));
vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));

import BotPage, { generateMetadata, revalidate } from '@/app/[locale]/bots/[slug]/page';
import { PublicApiError } from '@/lib/public-api/errors';

const params = Promise.resolve({ locale: 'en', slug: 'example-bot' });

async function renderPage(input = { locale: 'en', slug: 'example-bot' }) {
  boundary.requestCache.clear();
  const stream = await renderToReadableStream(
    createElement(BotPage, { params: Promise.resolve(input) }),
  );
  await stream.allReady;
  return new Response(stream).text();
}

beforeEach(() => {
  boundary.requestCache.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-26T23:59:59.000Z'));
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');
  vi.clearAllMocks();
  boundary.getBotDetail.mockResolvedValue(botDetailFixture());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('Bot detail server page', () => {
  it('renders the anonymous DTO at current UTC noon without reading auth', async () => {
    const html = await renderPage();

    expect(html).toContain('Example Bot');
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(1);
    expect(JSON.parse(scripts[0][1])).toMatchObject([
      { '@type': 'SoftwareApplication', name: 'Example Bot' },
      { '@type': 'BreadcrumbList' },
    ]);
    expect(boundary.getBotDetail).toHaveBeenCalledWith({
      slug: 'example-bot',
      locale: 'en',
      userId: null,
      now: new Date('2026-11-26T12:00:00.000Z'),
    });
    expect(boundary.setRequestLocale).toHaveBeenCalledWith('en');
    expect(boundary.auth).not.toHaveBeenCalled();
    expect(revalidate).toBe(300);
  });

  it('shares one UTC-consistent detail load between metadata and page rendering', async () => {
    boundary.requestCache.clear();
    vi.spyOn(Date.prototype, 'toISOString')
      .mockReturnValueOnce('2026-11-26T23:59:59.999Z')
      .mockReturnValueOnce('2026-11-27T00:00:00.000Z');
    const requestParams = Promise.resolve({ locale: 'en', slug: 'example-bot' });

    async function Metadata() {
      await generateMetadata({ params: requestParams });
      return null;
    }

    const stream = await renderToReadableStream(
      createElement(
        Fragment,
        null,
        createElement(Metadata),
        createElement(BotPage, { params: requestParams }),
      ),
    );
    await stream.allReady;
    const html = await new Response(stream).text();

    expect(html).toContain('Example Bot');
    expect(boundary.getBotDetail).toHaveBeenCalledOnce();
    expect(boundary.getBotDetail).toHaveBeenCalledWith({
      slug: 'example-bot',
      locale: 'en',
      userId: null,
      now: new Date('2026-11-26T12:00:00.000Z'),
    });
  });

  it('builds active metadata with self-canonical bilingual alternates and indexable robots', async () => {
    await expect(generateMetadata({ params })).resolves.toMatchObject({
      title: 'Example Bot | BotHot Audit',
      description: botDetailFixture().summary,
      alternates: {
        canonical: 'https://bothot.test/en/bots/example-bot',
        languages: {
          en: 'https://bothot.test/en/bots/example-bot',
          'zh-Hans': 'https://bothot.test/zh/bots/example-bot',
          'x-default': 'https://bothot.test/en/bots/example-bot',
        },
      },
      robots: { index: true, follow: true },
      openGraph: {
        type: 'website',
        siteName: 'BotHot',
        locale: 'en_US',
        alternateLocale: ['zh_CN'],
      },
      twitter: { card: 'summary_large_image' },
    });
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it('uses the requested locale for metadata and detail loading', async () => {
    const localized = botDetailFixture({ summary: '协调研发工作并总结公开仓库动态。' });
    boundary.getBotDetail.mockResolvedValue(localized);

    await expect(generateMetadata({
      params: Promise.resolve({ locale: 'zh', slug: 'example-bot' }),
    })).resolves.toMatchObject({
      title: 'Example Bot | BotHot 审计',
      description: localized.summary,
      alternates: { canonical: 'https://bothot.test/zh/bots/example-bot' },
      robots: { index: true, follow: true },
    });
    expect(boundary.getBotDetail).toHaveBeenCalledWith(expect.objectContaining({
      locale: 'zh',
      userId: null,
    }));
    expect(boundary.setRequestLocale).toHaveBeenCalledWith('zh');
  });

  it.each([
    {
      age: 30,
      archivedAt: '2026-10-27T00:00:00.000Z',
      robots: { index: true, follow: true },
    },
    {
      age: 31,
      archivedAt: '2026-10-26T23:59:59.000Z',
      robots: { index: false, follow: true },
    },
  ])('keeps a $age-day archived Bot accessible with robots $robots', async ({
    archivedAt,
    robots,
  }) => {
    boundary.getBotDetail.mockResolvedValue(botDetailFixture({
      status: 'archived',
      archivedAt,
    }));

    await expect(generateMetadata({ params })).resolves.toMatchObject({ robots });
    const html = await renderPage();
    expect(html).toContain('Example Bot');
    expect(html.includes('application/ld+json')).toBe(robots.index);
    expect(boundary.notFound).not.toHaveBeenCalled();
  });

  it('excludes an archived detail with no archive date from indexing and JSON-LD', async () => {
    boundary.getBotDetail.mockResolvedValue(botDetailFixture({
      status: 'archived',
      archivedAt: null,
    }));

    await expect(generateMetadata({ params })).resolves.toMatchObject({
      robots: { index: false, follow: true },
    });
    await expect(renderPage()).resolves.not.toContain('application/ld+json');
  });

  it('maps a domain not-found error to the Next not-found boundary', async () => {
    boundary.getBotDetail.mockRejectedValue(new PublicApiError('not_found', 404));

    await expect(renderPage()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(boundary.notFound).toHaveBeenCalledOnce();
  });

  it.each([
    { locale: 'fr', slug: 'example-bot' },
    { locale: 'en', slug: 'Bad_Slug' },
  ])('rejects invalid route input $locale/$slug before loading', async (input) => {
    await expect(renderPage(input)).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(generateMetadata({ params: Promise.resolve(input) })).rejects.toThrow('NEXT_NOT_FOUND');

    expect(boundary.getBotDetail).not.toHaveBeenCalled();
    expect(boundary.setRequestLocale).not.toHaveBeenCalled();
  });

  it.each([
    new PublicApiError('service_unavailable', 503),
    new Error('database unavailable'),
  ])('propagates non-not-found failures to the error boundary: %s', async (error) => {
    boundary.getBotDetail.mockRejectedValue(error);

    await expect(renderPage()).rejects.toBe(error);
    expect(boundary.notFound).not.toHaveBeenCalled();
  });
});
