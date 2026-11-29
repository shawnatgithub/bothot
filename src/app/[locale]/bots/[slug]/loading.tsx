import { getTranslations } from 'next-intl/server';

export default async function Loading() {
  const t = await getTranslations('detail');

  return (
    <section aria-busy="true" className="mx-auto max-w-5xl px-4 py-8">
      <p className="sr-only">{t('loading')}</p>
      <div aria-hidden="true" className="animate-pulse space-y-4">
        <div className="h-10 w-2/3 rounded bg-neutral-200" />
        <div className="h-24 rounded bg-neutral-100" />
        <div className="h-64 rounded bg-neutral-100" />
      </div>
    </section>
  );
}
