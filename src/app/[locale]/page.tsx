import { getTranslations, setRequestLocale } from 'next-intl/server';

// Placeholder home page — replaced by the real leaderboard in T-09.
export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="mt-2 text-sm text-neutral-500">{t('empty')}</p>
    </main>
  );
}
