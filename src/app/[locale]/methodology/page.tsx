import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { publicRuleEntries } from '@/components/public/methodology';

export const revalidate = 300;

interface MethodologyCopy {
  title: string;
  description: string;
  intro: string;
  updated: string;
  navTitle: string;
  scopeTitle: string;
  scopeBody: string;
  levelsTitle: string;
  levels: Record<'green' | 'yellow' | 'gray' | 'red', string>;
  priorityTitle: string;
  priorityBody: string;
  rulesTitle: string;
  rulesIntro: string;
  tableId: string;
  tableRule: string;
  tableDescription: string;
  reviewTitle: string;
  reviewSteps: string[];
  scoringTitle: string;
  scoringBody: string;
  scoreFormula: string;
  weightsTitle: string;
  githubWeight: string;
  xWeight: string;
  blogWeight: string;
  denominator: string;
  safetyMultipliers: string;
  tieBreak: string;
  trendingTitle: string;
  trendingFormula: string;
  growthNote: string;
  trendingFormal: string;
  trendingSimple: string;
  trendingClosed: string;
  appealTitle: string;
  appealSteps: string[];
  fairnessTitle: string;
  fairnessPoints: string[];
  changesTitle: string;
  changesBody: string;
}

const sections = [
  ['scope', 'scopeTitle'],
  ['levels', 'levelsTitle'],
  ['rules', 'rulesTitle'],
  ['review', 'reviewTitle'],
  ['scoring', 'scoringTitle'],
  ['trending', 'trendingTitle'],
  ['appeals', 'appealTitle'],
  ['fairness', 'fairnessTitle'],
  ['changes', 'changesTitle'],
] as const;

const levelStyles = {
  green: 'border-emerald-200 bg-emerald-50',
  yellow: 'border-amber-200 bg-amber-50',
  gray: 'border-neutral-200 bg-neutral-50',
  red: 'border-red-200 bg-red-50',
} as const;

const sectionStyle = 'scroll-mt-24 border-b border-neutral-200 py-10 first:pt-0';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'methodology' });
  const og = await getTranslations({ locale, namespace: 'og' });
  return publicMetadata(locale, '/methodology', `${t('title')} | BotHot`, t('description'), og('defaultAlt'));
}

export default async function MethodologyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const messages = await getMessages({ locale });
  const copy = messages.methodology as unknown as MethodologyCopy;
  const rules = publicRuleEntries(messages.auditRules);
  const badges = await getTranslations({ locale, namespace: 'badges' });
  const disclaimer = await getTranslations({ locale, namespace: 'footer' });

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
      <header className="max-w-4xl border-b border-neutral-200 pb-10">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-700">BotHot · Phase 1</p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">{copy.title}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-neutral-600">{copy.intro}</p>
        <p className="mt-4 text-sm text-neutral-600">{copy.updated}</p>
      </header>

      <div className="mt-10 grid gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label={copy.navTitle} className="lg:sticky lg:top-24 lg:self-start">
          <p className="text-sm font-semibold text-neutral-900">{copy.navTitle}</p>
          <ul className="mt-4 space-y-2 text-sm text-neutral-600">
            {sections.map(([id, key]) => (
              <li key={id}>
                <a href={`#${id}`} className="rounded hover:text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">
                  {copy[key]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          <section id="scope" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.scopeTitle}</h2>
            <p className="mt-4 leading-8 text-neutral-700">{copy.scopeBody}</p>
          </section>

          <section id="levels" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.levelsTitle}</h2>
            <dl className="mt-6 grid gap-4 sm:grid-cols-2">
              {(['green', 'yellow', 'gray', 'red'] as const).map((level) => (
                <div key={level} className={`rounded-xl border p-5 ${levelStyles[level]}`}>
                  <dt className="font-medium">{badges(level)}</dt>
                  <dd className="mt-2 text-sm leading-6 text-neutral-700">{copy.levels[level]}</dd>
                </div>
              ))}
            </dl>
            <h3 className="mt-8 text-lg font-semibold">{copy.priorityTitle}</h3>
            <p className="mt-3 leading-7 text-neutral-700">{copy.priorityBody}</p>
          </section>

          <section id="rules" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.rulesTitle}</h2>
            <p className="mt-4 leading-7 text-neutral-600">{copy.rulesIntro}</p>
            <div className="mt-6 overflow-x-auto rounded-xl border border-neutral-200">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">{copy.rulesTitle}</caption>
                <thead className="bg-neutral-50">
                  <tr className="border-b border-neutral-200">
                    <th scope="col" className="px-4 py-3 font-semibold">{copy.tableId}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{copy.tableRule}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{copy.tableDescription}</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => (
                    <tr key={rule.id} className="border-b border-neutral-200 align-top last:border-0">
                      <td className="whitespace-nowrap px-4 py-4 font-mono text-xs font-semibold text-neutral-600">{rule.id}</td>
                      <td className="min-w-48 px-4 py-4 font-medium">{rule.name}</td>
                      <td className="px-4 py-4 leading-6 text-neutral-600">{rule.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="review" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.reviewTitle}</h2>
            <ol className="mt-5 list-decimal space-y-3 pl-6 leading-7 text-neutral-700 marker:font-semibold">
              {copy.reviewSteps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </section>

          <section id="scoring" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.scoringTitle}</h2>
            <p className="mt-4 leading-8 text-neutral-700">{copy.scoringBody}</p>
            <pre
              role="region"
              tabIndex={0}
              aria-label={copy.scoringTitle}
              className="mt-6 overflow-x-auto rounded-xl bg-neutral-950 p-5 text-sm leading-7 text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {copy.scoreFormula}
            </pre>
            <h3 className="mt-8 text-lg font-semibold">{copy.weightsTitle}</h3>
            <ul className="mt-4 list-disc space-y-2 pl-6 leading-7 text-neutral-700">
              <li>{copy.githubWeight}</li>
              <li>{copy.xWeight}</li>
              <li>{copy.blogWeight}</li>
              <li>{copy.denominator}</li>
              <li>{copy.safetyMultipliers}</li>
              <li>{copy.tieBreak}</li>
            </ul>
          </section>

          <section id="trending" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.trendingTitle}</h2>
            <pre
              role="region"
              tabIndex={0}
              aria-label={copy.trendingTitle}
              className="mt-6 overflow-x-auto rounded-xl bg-neutral-950 p-5 text-sm leading-7 text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {copy.trendingFormula}
            </pre>
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">{copy.growthNote}</p>
            <div className="mt-6 space-y-4 leading-7 text-neutral-700">
              <p>{copy.trendingFormal}</p>
              <p>{copy.trendingSimple}</p>
              <p>{copy.trendingClosed}</p>
            </div>
          </section>

          <section id="appeals" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.appealTitle}</h2>
            <ol className="mt-5 list-decimal space-y-3 pl-6 leading-7 text-neutral-700 marker:font-semibold">
              {copy.appealSteps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </section>

          <section id="fairness" className={sectionStyle}>
            <h2 className="text-2xl font-semibold tracking-tight">{copy.fairnessTitle}</h2>
            <ul className="mt-5 list-disc space-y-3 pl-6 leading-7 text-neutral-700">
              {copy.fairnessPoints.map((point) => <li key={point}>{point}</li>)}
            </ul>
          </section>

          <section id="changes" className="scroll-mt-24 py-10">
            <h2 className="text-2xl font-semibold tracking-tight">{copy.changesTitle}</h2>
            <p className="mt-4 leading-7 text-neutral-700">{copy.changesBody}</p>
          </section>

          <aside className="rounded-xl border border-neutral-300 bg-neutral-50 p-6 text-sm leading-7 text-neutral-600">
            {disclaimer('disclaimer')}
          </aside>
        </div>
      </div>
    </div>
  );
}
