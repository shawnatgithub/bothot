import { useTranslations } from 'next-intl';
import type { SafetyLevel } from '@/types/api-contract';

const RISK_CLASSES: Record<SafetyLevel, string> = {
  green: 'bg-green-50 text-green-800 ring-green-200',
  yellow: 'bg-yellow-50 text-yellow-900 ring-yellow-200',
  gray: 'bg-neutral-100 text-neutral-700 ring-neutral-300',
  red: 'bg-red-50 text-red-800 ring-red-200',
};

export function RiskBadge({ level }: { level: SafetyLevel }) {
  const t = useTranslations('badges');
  return (
    <span
      data-safety-level={level}
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${RISK_CLASSES[level]}`}
    >
      {t(level)}
    </span>
  );
}
