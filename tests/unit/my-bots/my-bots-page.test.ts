import { beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  notFound: vi.fn(),
  fetchMyBots: vi.fn(),
}));

vi.mock('next-intl/server', () => ({ setRequestLocale: boundary.setRequestLocale }));
vi.mock('next/navigation', () => ({ notFound: boundary.notFound }));
vi.mock('@/lib/public-api/client', () => ({ fetchMyBots: boundary.fetchMyBots }));
vi.mock('@/components/public/my-bots/my-bots-view', () => ({ MyBotsView: vi.fn(() => null) }));

import MyBotsPage, { generateStaticParams, metadata } from '@/app/[locale]/my-bots/page';

function props(locale = 'en', searchParams: Record<string, string | string[] | undefined> = {}) {
  return { params: Promise.resolve({ locale }), searchParams: Promise.resolve(searchParams) };
}

beforeEach(() => vi.resetAllMocks());

describe('MyBots private route', () => {
  it('matches Profile private metadata with null canonical and all language alternates', () => {
    expect(metadata).toEqual({
      alternates: { canonical: null, languages: { en: null, 'zh-Hans': null, 'x-default': null } },
      robots: { index: false, follow: false },
    });
  });

  it('generates only the supported bilingual locale params', () => {
    expect(generateStaticParams()).toEqual([{ locale: 'en' }, { locale: 'zh' }]);
  });

  it('sets request locale, parses shareable query, and performs no server-side private fetch', async () => {
    const result = await MyBotsPage(props('zh', { view: 'bookmarked', page: '2', userId: 'private-user', pageSize: '50' }));
    expect(boundary.setRequestLocale).toHaveBeenCalledWith('zh');
    expect(result.props).toEqual({
      locale: 'zh', initialQuery: { view: 'bookmarked', page: 2 },
    });
    expect(boundary.fetchMyBots).not.toHaveBeenCalled();
  });

  it('uses deterministic installed/page-one fallback for invalid query values', async () => {
    const result = await MyBotsPage(props('en', { view: 'unknown', page: '0' }));
    expect(result.props).toEqual({
      locale: 'en', initialQuery: { view: 'installed', page: 1 },
    });
  });

  it('rejects unsupported locales through notFound without fetching private data', async () => {
    boundary.notFound.mockImplementation(() => { throw new Error('NEXT_NOT_FOUND'); });
    await expect(MyBotsPage(props('fr'))).rejects.toThrow('NEXT_NOT_FOUND');
    expect(boundary.notFound).toHaveBeenCalledOnce();
    expect(boundary.setRequestLocale).not.toHaveBeenCalled();
    expect(boundary.fetchMyBots).not.toHaveBeenCalled();
  });
});
