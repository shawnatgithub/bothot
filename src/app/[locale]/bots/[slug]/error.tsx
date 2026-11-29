'use client';

import { useTranslations } from 'next-intl';

export default function ErrorPage({ retry }: { retry: () => void }) {
  const t = useTranslations('detail.error');

  return (
    <section className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="mt-3 text-neutral-600">{t('description')}</p>
      <button
        type="button"
        onClick={retry}
        className="mt-6 min-h-11 rounded bg-brand-700 px-4 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {t('retry')}
      </button>
    </section>
  );
}
