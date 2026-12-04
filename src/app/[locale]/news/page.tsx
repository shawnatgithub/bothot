import { hasLocale } from 'next-intl';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { publicMetadata } from '@/components/public/seo-url';
import { capturePublicApiError } from '@/lib/public-api/http';
import {
  getHotNews,
  getNewsList,
  getPublicNewsSources,
} from '@/lib/news/queries';
import type { NewsListItem, NewsListPage, PublicNewsSource } from '@/lib/news/queries';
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

  // 优雅降级（审核建议 P0）：数据库故障时渲染降级面板 + Retry，
  // 而不是让整页抛 500。
  let unavailable = false;
  let list: NewsListPage = { items: [], nextCursor: null };
  let hot: NewsListItem[] = [];
  let sources: PublicNewsSource[] = [];

  try {
    list = await getNewsList({ topic: topic === 'all' ? null : topic, limit: 20 });
  } catch {
    unavailable = true;
    capturePublicApiError('news-page-list');
  }
  try {
    hot = await getHotNews({ limit: 10 });
  } catch {
    capturePublicApiError('news-page-hot');
  }
  try {
    sources = await getPublicNewsSources();
  } catch {
    capturePublicApiError('news-page-sources');
  }

  return (
    <NewsroomView
      locale={locale}
      topic={topic}
      list={list}
      hot={hot}
      sources={sources}
      unavailable={unavailable}
    />
  );
}
