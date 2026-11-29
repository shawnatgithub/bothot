import { hasLocale } from 'next-intl';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { getHotNews, getNewsList, getPublicNewsSources } from '@/lib/news/queries';
import type { NewsTopic } from '@/generated/prisma/enums';
import type { NewsTopicFilter } from '@/components/public/news/topic-labels';
import { NewsroomView } from '@/components/public/news/newsroom-view';

export const revalidate = 300;

const TOPICS: readonly NewsTopic[] = ['bot', 'agent', 'automation', 'general'];

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ topic?: string | string[] }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'news' });
  const og = await getTranslations({ locale, namespace: 'og' });
  return publicMetadata(locale, '/news', `${t('title')} | BotHot`, t('description'), og('defaultAlt'));
}

function parseTopic(value: string | undefined): NewsTopicFilter {
  if (value && (TOPICS as readonly string[]).includes(value)) {
    return value as Exclude<NewsTopicFilter, 'all'>;
  }
  return 'all';
}

export default async function NewsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const { topic: topicParam } = await searchParams;
  const topic = parseTopic(Array.isArray(topicParam) ? topicParam[0] : topicParam);

  const [list, hot, sources] = await Promise.all([
    getNewsList({ topic: topic === 'all' ? null : topic, limit: 20 }),
    getHotNews({ limit: 10 }),
    getPublicNewsSources(),
  ]);

  return <NewsroomView locale={locale} topic={topic} list={list} hot={hot} sources={sources} />;
}
