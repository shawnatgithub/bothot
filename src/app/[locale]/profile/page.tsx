import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { MeView } from '@/components/public/MeView';
import { routing } from '@/i18n/routing';

export const metadata: Metadata = {
  alternates: { canonical: null, languages: { en: null, 'zh-Hans': null, 'x-default': null } },
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return <MeView locale={locale} />;
}
