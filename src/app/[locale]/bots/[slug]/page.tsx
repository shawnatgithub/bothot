import type { Metadata } from 'next';
import { cache, Fragment, use } from 'react';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { DetailView } from '@/components/public/bot-detail/detail-view';
import { buildDetailMetadata } from '@/components/public/bot-detail/detail-metadata';
import { BotDetailJsonLd } from '@/components/public/structured-data';
import { getSiteUrl } from '@/components/public/seo-url';
import { routing } from '@/i18n/routing';
import { getBotDetail } from '@/lib/public-api/detail';
import { isSitemapDetailIndexable } from '@/lib/public-api/indexability';
import { PublicApiError } from '@/lib/public-api/errors';
import { LocaleSchema } from '@/types/api-contract';

export const revalidate = 300;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type BotDetailRouteParams = {
  locale: string;
  slug: string;
};

function currentUtcNoon(): Date {
  const dateKey = new Date().toISOString().slice(0, 10);
  return new Date(`${dateKey}T12:00:00.000Z`);
}

type ValidatedBotDetailRouteParams = {
  locale: (typeof routing.locales)[number];
  slug: string;
};

function validateRouteParams(paramsValue: BotDetailRouteParams): ValidatedBotDetailRouteParams {
  const locale = LocaleSchema.safeParse(paramsValue.locale);
  if (!hasLocale(routing.locales, paramsValue.locale) || !locale.success) notFound();
  if (!slugPattern.test(paramsValue.slug)) notFound();

  return { locale: locale.data, slug: paramsValue.slug };
}

const loadDetail = cache(async (
  locale: ValidatedBotDetailRouteParams['locale'],
  slug: string,
) => {
  setRequestLocale(locale);
  const now = currentUtcNoon();
  try {
    const detail = await getBotDetail({
      slug,
      locale,
      userId: null,
      now,
    });
    return { detail, locale, now };
  } catch (error) {
    if (error instanceof PublicApiError && error.code === 'not_found') notFound();
    throw error;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<BotDetailRouteParams>;
}): Promise<Metadata> {
  const validatedParams = validateRouteParams(await params);
  const { detail, locale, now } = await loadDetail(validatedParams.locale, validatedParams.slug);
  const t = await getTranslations({ locale, namespace: 'detail' });
  const og = await getTranslations({ locale, namespace: 'og' });

  return buildDetailMetadata({
    locale,
    pathname: `/bots/${encodeURIComponent(detail.slug)}`,
    title: t('metaTitle', { name: detail.name }),
    description: detail.summary,
    imageAlt: og('detailAlt'),
    indexable: isSitemapDetailIndexable(detail.status, detail.archivedAt, now),
  });
}

export default function BotDetailPage({
  params,
}: {
  params: Promise<BotDetailRouteParams>;
}) {
  // Unwrap and reject malformed routes before a loading boundary can commit a streamed 200.
  const validatedParams = validateRouteParams(use(params));

  return loadDetail(validatedParams.locale, validatedParams.slug).then(({ detail, locale, now }) => (
    <Fragment>
      {isSitemapDetailIndexable(detail.status, detail.archivedAt, now) && (
        <BotDetailJsonLd detail={detail} locale={locale} siteUrl={getSiteUrl()} />
      )}
      <DetailView
        key={`${locale}:${detail.slug}`}
        initialDetail={detail}
        locale={locale}
        slug={detail.slug}
      />
    </Fragment>
  ));
}
