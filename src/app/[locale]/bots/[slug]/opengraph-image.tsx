import { ImageResponse } from 'next/og';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import { routing } from '@/i18n/routing';
import { getBotDetail } from '@/lib/public-api/detail';
import { PublicApiError } from '@/lib/public-api/errors';
import { getRiskBadge, OG_SIZE, wrapOgText } from '@/components/public/og';
import { loadOgFont, OG_FONT_NAME } from '@/components/public/og-font';

export const alt = 'BotHot audit preview';
export const size = OG_SIZE;
export const contentType = 'image/png';
export const revalidate = 300;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default async function Image({ params }: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale) || !slugPattern.test(slug)) notFound();

  let detail: BotDetailDTO;
  try {
    detail = await getBotDetail({ slug, locale: locale as Locale, userId: null });
  } catch (error) {
    if (error instanceof PublicApiError && error.code === 'not_found') notFound();
    throw error;
  }

  const t = await getTranslations({ locale: locale as Locale, namespace: 'og' });
  const badge = getRiskBadge(detail.safetyCard.safetyLevel, locale as Locale);
  const rank = detail.rankings.allTime;

  return new ImageResponse(
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: 64,
      background: '#f8fafc',
      color: '#111827',
      fontFamily: OG_FONT_NAME,
      border: '16px solid #e2e8f0',
    }}>
      <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', width: 24, height: 24, borderRadius: 12, background: badge.color }} />
        <div style={{ display: 'flex', fontSize: 28, color: '#334155' }}>{badge.label}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 66, fontWeight: 700, lineHeight: 1.08 }}>
          {wrapOgText(detail.name, 1072, 66, 2).map((line, index) => (
            <div key={index} style={{ display: 'flex' }}>{line}</div>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 32, color: '#475569', lineHeight: 1.3 }}>
          {wrapOgText(detail.summary, 1072, 32, 3).map((line, index) => (
            <div key={index} style={{ display: 'flex' }}>{line}</div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', fontSize: 25, color: '#64748b' }}>
        <div style={{ display: 'flex' }}>{rank === null ? t('unranked') : t('ranked', { rank })}</div>
        <div style={{ display: 'flex' }}>{t('citations', { github: detail.citations.githubCount, x: detail.citations.xCount })}</div>
      </div>
    </div>,
    { ...OG_SIZE, fonts: [await loadOgFont()] },
  );
}
