import { ImageResponse } from 'next/og';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { OG_SIZE, wrapOgText } from '@/components/public/og';
import { loadOgFont, OG_FONT_NAME } from '@/components/public/og-font';

export const alt = 'BotHot leaderboard and audit preview';
export const size = OG_SIZE;
export const contentType = 'image/png';
export const revalidate = 300;

export default async function Image({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: 'og' });

  return new ImageResponse(
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: 72,
      background: '#f8fafc',
      color: '#111827',
      fontFamily: OG_FONT_NAME,
      border: '16px solid #e2e8f0',
    }}>
      <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, color: '#475569' }}>BotHot</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 68, fontWeight: 700, lineHeight: 1.08 }}>
          {wrapOgText(t('defaultTitle'), 1056, 68, 2).map((line, index) => (
            <div key={index} style={{ display: 'flex' }}>{line}</div>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 34, color: '#475569', lineHeight: 1.3 }}>
          {wrapOgText(t('defaultDescription'), 1056, 34, 2).map((line, index) => (
            <div key={index} style={{ display: 'flex' }}>{line}</div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 26, color: '#64748b' }}>{t('independent')}</div>
    </div>,
    { ...OG_SIZE, fonts: [await loadOgFont()] },
  );
}
