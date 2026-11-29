import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { RiskBadge } from '@/components/public/leaderboard/risk-badge';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import { formatUtcDate } from './format';

interface SafetyCardProps {
  safetyCard: BotDetailDTO['safetyCard'];
  locale: Locale;
  activeAppeal: BotDetailDTO['appeals']['activeAppeal'];
  children?: ReactNode;
}

function SubTag({ value }: { value: string }) {
  const t = useTranslations();
  if (value.startsWith('also_')) {
    return (
      <span className="min-w-0 break-all rounded bg-neutral-100 px-2 py-1 text-xs">
        {t('detail.subTags.also', { ruleId: value.slice(6) })}
      </span>
    );
  }

  const key = `detail.subTags.${value}`;
  return (
    <span className="min-w-0 break-all rounded bg-neutral-100 px-2 py-1 text-xs">
      {t.has(key) ? t(key) : value}
    </span>
  );
}

export function SafetyCard({
  safetyCard,
  locale,
  activeAppeal,
  children,
}: SafetyCardProps) {
  const t = useTranslations();
  const expanded = safetyCard.safetyLevel === 'red';

  return (
    <section
      data-testid="safety-card"
      aria-labelledby="safety-title"
      className="mt-8 rounded-lg border border-neutral-300 bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="safety-title" className="text-xl font-bold">{t('detail.safety.title')}</h2>
        <span data-testid="risk-badge">
          <RiskBadge level={safetyCard.safetyLevel} />
        </span>
      </div>

      {locale === 'zh' && safetyCard.fallbackToEnglish && (
        <p data-testid="fallback-notice" role="status" className="mt-4 rounded bg-amber-50 p-3 text-sm">
          {t('detail.safety.fallbackNotice')}
        </p>
      )}
      {safetyCard.safetyLevel === 'red' && (
        <p role="alert" className="mt-4 rounded bg-red-50 p-3 font-medium text-red-900">
          {t('detail.safety.highRiskWarning')}
        </p>
      )}
      {activeAppeal && (
        <p className="mt-3 font-medium">{t('detail.safety.underAppeal')}</p>
      )}

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-neutral-500">{t('detail.safety.auditMode')}</dt>
          <dd>{t(`detail.safety.${safetyCard.auditMode}`)}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('detail.safety.scannedAt')}</dt>
          <dd>
            <time dateTime={safetyCard.scannedAt}>{formatUtcDate(safetyCard.scannedAt, locale)}</time>
          </dd>
        </div>
      </dl>

      {safetyCard.subTags.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold">{t('detail.safety.subTags')}</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {safetyCard.subTags.map((tag) => <SubTag key={tag} value={tag} />)}
          </div>
        </div>
      )}

      <h3 className="mt-6 font-semibold">{t('detail.safety.rulesTitle')}</h3>
      {safetyCard.ruleHits.length === 0 && (
        <p className="mt-2 text-sm text-neutral-600">{t('detail.safety.rulesEmpty')}</p>
      )}
      <div className="mt-3 space-y-3">
        {safetyCard.ruleHits.map((hit) => {
          const metadataKey = `auditRules.${hit.ruleId}`;
          const known = t.has(`${metadataKey}.name`);
          return (
            <details key={hit.ruleId} open={expanded} className="min-w-0 rounded border border-neutral-200 p-3">
              <summary className="min-h-11 min-w-0 cursor-pointer break-all py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
                <span data-testid="rule-id" className="break-all">{hit.ruleId}</span>
                {' — '}
                <span>{known ? t(`${metadataKey}.name`) : t('detail.safety.unknownRule')}</span>
              </summary>
              {known && <p className="mt-2 text-sm text-neutral-600">{t(`${metadataKey}.description`)}</p>}
              <p className="mt-2 whitespace-pre-wrap break-all text-sm">{hit.evidence}</p>
            </details>
          );
        })}
      </div>

      <h3 className="mt-6 font-semibold">{t('detail.safety.permissionsTitle')}</h3>
      {safetyCard.permissions.length === 0 ? (
        <p className="mt-2 text-sm text-neutral-600">{t('detail.safety.permissionsEmpty')}</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {safetyCard.permissions.map((permission) => (
            <li key={permission.connectorKey} className="break-all">
              {permission.name} · {t(`detail.safety.${permission.scope}`)}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 text-sm text-neutral-600">{t('detail.safety.scope')}</p>
      <Link
        href={`/${locale}/methodology`}
        className="mt-3 inline-flex min-h-11 items-center text-brand-700 underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {t('detail.safety.methodology')}
      </Link>
      {children}
    </section>
  );
}
