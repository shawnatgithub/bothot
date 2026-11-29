import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function NotFoundPage() {
  const t = await getTranslations('detail.notFound');
  const nav = await getTranslations('nav');

  return (
    <section className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="mt-3 text-neutral-600">{t('description')}</p>
      <Link href="/" className="mt-6 inline-flex min-h-11 items-center text-brand-700 underline">
        {nav('allTime')}
      </Link>
    </section>
  );
}
