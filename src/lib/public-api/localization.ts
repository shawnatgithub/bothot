import type { Locale } from '@/types/api-contract';

const DAY_MS = 86_400_000;

interface SummarySource {
  summaryEn: string;
  summaryZh: string | null;
  summaryZhProofread: boolean;
}

interface RuleEvidenceSource {
  evidenceEn: string;
  evidenceZh: string | null;
}

function hasText(value: string | null): value is string {
  return value !== null && value.trim().length > 0;
}

export function selectSummary(
  source: SummarySource,
  locale: Locale,
): { summary: string; isSummaryMachineTranslated: boolean } {
  if (locale === 'zh' && hasText(source.summaryZh)) {
    return {
      summary: source.summaryZh,
      isSummaryMachineTranslated: !source.summaryZhProofread,
    };
  }
  return { summary: source.summaryEn, isSummaryMachineTranslated: false };
}

export function selectRuleEvidence(
  source: RuleEvidenceSource,
  locale: Locale,
  zhProofread: boolean,
): string {
  if (locale === 'zh' && zhProofread && hasText(source.evidenceZh)) {
    return source.evidenceZh;
  }
  return source.evidenceEn;
}

export function isNewBot(firstCitedAt: Date | null, snapshotDate: Date): boolean {
  if (!firstCitedAt) return false;

  const snapshotDay = Date.parse(utcDateKey(snapshotDate));
  const firstCitationDay = Date.parse(utcDateKey(firstCitedAt));
  const ageDays = (snapshotDay - firstCitationDay) / DAY_MS;
  return ageDays >= 0 && ageDays <= 30;
}

export function weeklyGrowthRate(
  currentScore: number | null,
  previousScore: number | null,
): number | null {
  if (currentScore === null || previousScore === null || previousScore === 0) {
    return null;
  }
  return (currentScore - previousScore) / previousScore;
}

export function utcDateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function addUtcDays(value: Date, days: number): Date {
  return new Date(value.getTime() + days * DAY_MS);
}
