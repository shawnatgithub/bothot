import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { AppealForm } from '@/components/public/AppealForm';
import { routing } from '@/i18n/routing';

export const metadata: Metadata = {
  alternates: { canonical: null, languages: { en: null, 'zh-Hans': null, 'x-default': null } },
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function AppealPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return <AppealForm locale={locale} slug={slug} />;
}
