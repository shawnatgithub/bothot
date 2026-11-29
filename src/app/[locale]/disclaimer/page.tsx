import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { generateLegalMetadata, LegalPage, readLegalCopy } from '@/components/public/legal-page';

export const revalidate = 300;

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? generateLegalMetadata(locale, 'disclaimer') : {};
}

export default async function DisclaimerPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <LegalPage copy={await readLegalCopy(locale, 'disclaimer')} />;
}
