import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { botDetailFixture } from '../../fixtures/bot-detail';

const routeBoundary = vi.hoisted(() => ({
  getBotDetail: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }),
}));

vi.mock('@/lib/public-api/detail', () => ({ getBotDetail: routeBoundary.getBotDetail }));
vi.mock('next/navigation', () => ({ notFound: routeBoundary.notFound }));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async ({ locale }: { locale: string }) => (
    key: string,
    values?: { rank?: number; github?: number; x?: number },
  ) => {
    if (key === 'ranked') return locale === 'zh' ? `总榜名次：#${values?.rank}` : `All-time rank: #${values?.rank}`;
    if (key === 'citations') return `GitHub ${values?.github} · X ${values?.x}`;
    if (key === 'unranked') return locale === 'zh' ? '暂无总榜名次' : 'No all-time rank';
    return `${locale}:${key}`;
  }),
}));

import DefaultImage, { size as defaultSize, contentType as defaultContentType } from '@/app/[locale]/opengraph-image';
import DetailImage, { size as detailSize, contentType as detailContentType } from '@/app/[locale]/bots/[slug]/opengraph-image';
import { getRiskBadge, OG_SIZE, wrapOgText } from '@/components/public/og';
import { loadOgFont, OG_FONT_NAME } from '@/components/public/og-font';
import { PublicApiError } from '@/lib/public-api/errors';

describe('OG presentation policy', () => {
  it('uses the required dimensions', () => {
    expect(OG_SIZE).toEqual({ width: 1200, height: 630 });
  });

  it('wraps long unbroken text within the measured content box and keeps an ellipsis', () => {
    expect(wrapOgText('W'.repeat(56), 1072, 66, 2)).toEqual([
      'W'.repeat(16),
      `${'W'.repeat(15)}…`,
    ]);
    expect(wrapOgText('短'.repeat(40), 1072, 66, 2)).toEqual([
      '短'.repeat(16),
      `${'短'.repeat(15)}…`,
    ]);
    expect(wrapOgText('😀'.repeat(20), 320, 32, 2)).toEqual([
      '😀'.repeat(10),
      '😀'.repeat(10),
    ]);
    expect(wrapOgText('😀'.repeat(21), 320, 32, 2)).toEqual([
      '😀'.repeat(10),
      `${'😀'.repeat(9)}…`,
    ]);
  });

  it('preserves short text and handles empty layout bounds', () => {
    expect(wrapOgText('  trimmed  ', 1072, 66, 2)).toEqual(['trimmed']);
    expect(wrapOgText('abc', 198, 66, 1)).toEqual(['abc']);
    expect(wrapOgText('abc', 0, 66, 1)).toEqual([]);
    expect(wrapOgText('abc', 66, 66, 0)).toEqual([]);
  });

  it.each([
    ['green', 'en', '#16a34a', 'BotHot Audit · Low Risk'],
    ['yellow', 'zh', '#d97706', 'BotHot 审计 · 中风险'],
    ['gray', 'en', '#6b7280', 'BotHot Audit · Insufficient Info'],
    ['red', 'zh', '#dc2626', 'BotHot 审计 · 高风险'],
  ] as const)('pairs the %s/%s risk color with an explicit text label', (level, locale, color, label) => {
    expect(getRiskBadge(level, locale)).toEqual({ color, label });
  });
});

async function expectPng(response: Response): Promise<void> {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('image/png');
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(16)).toBe(1200);
  expect(view.getUint32(20)).toBe(630);
}

async function renderFontProbe(text: string): Promise<Uint8Array> {
  const response = await new ImageResponse(
    createElement('div', {
      style: {
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 64,
        fontFamily: OG_FONT_NAME,
      },
    }, text),
    { ...OG_SIZE, fonts: [await loadOgFont()] },
  );
  return new Uint8Array(await response.arrayBuffer());
}

afterEach(() => vi.clearAllMocks());

describe('OG route execution', () => {
  it('renders Chinese labels with real glyphs instead of the missing-glyph box', async () => {
    const chinese = await renderFontProbe('审计低中高风险信息不足');
    const missing = await renderFontProbe('\uE000\uE001\uE002\uE003\uE004\uE005\uE006\uE007\uE008\uE009\uE00A\uE00B');
    expect(chinese).not.toEqual(missing);
  });

  it.each(['en', 'zh'] as const)('renders the real %s default PNG', async (locale) => {
    const response = await DefaultImage({ params: Promise.resolve({ locale }) });

    expect(defaultSize).toEqual(OG_SIZE);
    expect(defaultContentType).toBe('image/png');
    await expectPng(response);
  });

  it.each(['en', 'zh'] as const)('renders the real anonymous %s detail PNG', async (locale) => {
    routeBoundary.getBotDetail.mockResolvedValue(botDetailFixture());

    const response = await DetailImage({ params: Promise.resolve({ locale, slug: 'example-bot' }) });

    expect(detailSize).toEqual(OG_SIZE);
    expect(detailContentType).toBe('image/png');
    expect(routeBoundary.getBotDetail).toHaveBeenCalledWith({ slug: 'example-bot', locale, userId: null });
    await expectPng(response);
  });

  it('rejects malformed detail routes before loading data', async () => {
    await expect(DetailImage({
      params: Promise.resolve({ locale: 'en', slug: '../private' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(routeBoundary.getBotDetail).not.toHaveBeenCalled();
  });

  it('returns not found when the public detail is unavailable', async () => {
    routeBoundary.getBotDetail.mockRejectedValue(new PublicApiError('not_found', 404));

    await expect(DetailImage({
      params: Promise.resolve({ locale: 'en', slug: 'missing-bot' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
