import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { DM_Mono, Instrument_Sans } from 'next/font/google';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { SessionProvider } from 'next-auth/react';
import { routing } from '@/i18n/routing';
import type { Locale } from '@/types/api-contract';
import { getSiteUrl, publicMetadata } from '@/components/public/seo-url';
import { SiteHeader } from '@/components/public/site-header';
import { SiteFooter } from '@/components/public/site-footer';
import { LoginDialogProvider } from '@/components/public/login-dialog-provider';
import { InAppBrowserNotice } from '@/components/public/in-app-browser-notice';
import '../globals.css';

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-instrument-sans',
});

const dmMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--font-dm-mono',
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  setRequestLocale(locale);
  const resolvedLocale = locale as Locale;
  const t = await getTranslations({ locale: resolvedLocale, namespace: 'meta' });
  const og = await getTranslations({ locale: resolvedLocale, namespace: 'og' });

  return {
    metadataBase: getSiteUrl(),
    ...publicMetadata(resolvedLocale, '/', t('title'), t('description'), og('defaultAlt')),
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const t = await getTranslations({ locale, namespace: 'nav' });

  return (
    <html lang={locale} className={`${instrumentSans.variable} ${dmMono.variable}`}>
      <body className="min-h-screen bg-app-bg font-sans text-app-ink antialiased">
        <SessionProvider>
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            timeZone="UTC"
          >
            <LoginDialogProvider>
              <div className="flex min-h-screen flex-col">
                <div className="flex flex-1 flex-col lg:pl-[var(--app-sidebar-width)]">
                  <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-app focus:bg-app-ink focus:px-4 focus:py-3 focus:text-app-surface"
                  >
                    {t('skipToContent')}
                  </a>
                  <InAppBrowserNotice />
                  <SiteHeader />
                  <main id="main-content" tabIndex={-1} className="flex-1">
                    {children}
                  </main>
                  <SiteFooter />
                </div>
              </div>
            </LoginDialogProvider>
          </NextIntlClientProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
