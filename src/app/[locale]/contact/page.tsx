import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { buildContactMailto, normalizeContactEmail } from '@/components/public/contact';

export const revalidate = 300;

interface ContactCopy {
  title: string;
  description: string;
  intro: string;
  missing: string;
  emailLabel: string;
}

export async function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const messages = await getMessages({ locale });
  const copy = messages.legal.contact as unknown as ContactCopy;
  const og = await getTranslations({ locale, namespace: 'og' });
  return publicMetadata(locale, '/contact', `${copy.title} | BotHot`, copy.description, og('defaultAlt'));
}

export default async function ContactPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages({ locale });
  const copy = messages.legal.contact as unknown as ContactCopy;
  const email = normalizeContactEmail(process.env.NEXT_PUBLIC_CONTACT_EMAIL);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <header className="border-b border-neutral-200 pb-8">
        <h1 className="text-4xl font-bold tracking-tight">{copy.title}</h1>
        <p className="mt-4 text-lg leading-8 text-neutral-600">{copy.intro}</p>
      </header>
      {email ? (
        <p className="mt-8 rounded-xl border border-neutral-200 p-5">
          <span className="font-medium">{copy.emailLabel}: </span>
          <a
            className="rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700"
            href={buildContactMailto(email)}
          >
            {email}
          </a>
        </p>
      ) : (
        <p className="mt-8 rounded-xl border border-neutral-300 bg-neutral-50 p-5 text-neutral-700">
          {copy.missing}
        </p>
      )}
    </div>
  );
}
