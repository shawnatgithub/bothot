import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Instrument_Sans: () => ({ variable: '--font-instrument-sans' }),
  DM_Mono: () => ({ variable: '--font-dm-mono' }),
}));

vi.mock('next-intl/server', () => ({
  getMessages: vi.fn(async () => ({})),
  getTranslations: vi.fn(async ({ namespace }: { namespace: string }) => (
    key: string,
  ) => `${namespace}:${key}`),
  setRequestLocale: vi.fn(),
}));
vi.mock('next-intl', async (importOriginal) => {
  const nextIntl = await importOriginal<typeof import('next-intl')>();
  return {
    ...nextIntl,
    NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
  };
});
vi.mock('next-auth/react', () => ({
  SessionProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/public/app-shell', () => ({
  PublicAppShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/public/site-footer', () => ({ SiteFooter: () => null }));
vi.mock('@/components/public/login-dialog-provider', () => ({ LoginDialogProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/public/in-app-browser-notice', () => ({ InAppBrowserNotice: () => null }));

import { generateMetadata } from '@/app/[locale]/layout';

afterEach(() => vi.unstubAllEnvs());

describe('locale layout metadata', () => {
  it.each([
    ['en', 'https://bothot.test/en/'],
    ['zh', 'https://bothot.test/zh/'],
  ] as const)('builds absolute %s root metadata', async (locale, canonical) => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://bothot.test');

    await expect(generateMetadata({
      params: Promise.resolve({ locale }),
    })).resolves.toMatchObject({
      metadataBase: new URL('https://bothot.test/'),
      title: 'meta:title',
      description: 'meta:description',
      alternates: {
        canonical,
        languages: {
          en: 'https://bothot.test/en/',
          'zh-Hans': 'https://bothot.test/zh/',
          'x-default': 'https://bothot.test/en/',
        },
      },
      robots: { index: true, follow: true },
      openGraph: {
        siteName: 'BotHot',
        images: [{
          url: `${canonical.replace(/\/$/, '')}/opengraph-image`,
          alt: 'og:defaultAlt',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
      twitter: {
        card: 'summary_large_image',
        images: [{
          url: `${canonical.replace(/\/$/, '')}/opengraph-image`,
          alt: 'og:defaultAlt',
          width: 1200,
          height: 630,
          type: 'image/png',
        }],
      },
    });
  });
});
