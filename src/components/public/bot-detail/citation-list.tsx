import { useTranslations } from 'next-intl';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import { formatUtcDate, isExternalHttpUrl } from './format';

export function CitationList({
  citations,
  locale,
}: {
  citations: BotDetailDTO['citations'];
  locale: Locale;
}) {
  const t = useTranslations();

  return (
    <section data-testid="citation-list" aria-labelledby="citations-title" className="mt-8">
      <h2 id="citations-title" className="text-xl font-bold">{t('detail.citations.title')}</h2>
      <p className="mt-2 text-sm text-neutral-600">
        {t('detail.citations.summary', { github: citations.githubCount, x: citations.xCount })}
      </p>
      {citations.xDataCutoffDate && (
        <p className="text-sm text-neutral-500">
          {t('detail.citations.cutoff', { date: formatUtcDate(citations.xDataCutoffDate, locale) })}
        </p>
      )}
      {citations.items.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-600">{t('detail.citations.empty')}</p>
      ) : (
        <ul className="mt-4 divide-y divide-neutral-200">
          {citations.items.map((citation) => {
            const safeUrl = isExternalHttpUrl(citation.sourceUrl);
            const label = `${t(`detail.citations.${citation.sourceType}`)} · @${citation.citerHandle}`;
            return (
              <li key={citation.sourceUrl} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                {safeUrl ? (
                  <a
                    href={citation.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-11 inline-flex min-w-0 max-w-full break-all items-center text-brand-700 underline focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    {label}
                  </a>
                ) : (
                  <span className="break-all">{label} · {t('detail.citations.invalidUrl')}</span>
                )}
                <time dateTime={citation.citedAt} className="text-neutral-500">
                  {formatUtcDate(citation.citedAt, locale)}
                </time>
                {citation.isManual && (
                  <span className="rounded bg-neutral-100 px-2 py-1 text-xs">{t('detail.citations.manual')}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
