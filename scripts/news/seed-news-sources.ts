/**
 * T-14 新闻聚合：幂等写入默认订阅源（按 slug upsert）。
 * 仅写入 loopback `bothot*` 数据库；复用 seed-demo-bots 的
 * validateLocalDatabaseUrl 校验，永不打印连接串。
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config as dotenvConfig } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

dotenvConfig();

interface SeedSource {
  slug: string;
  name: string;
  nameZh: string | null;
  kind: 'rss' | 'api';
  feedUrl: string;
  siteUrl: string | null;
  language: string;
  topicFocus: 'bot' | 'agent' | 'automation' | 'general' | null;
  config: unknown;
  autoApprove: boolean;
  enabled: boolean;
  fetchIntervalMin: number;
  maxItemsPerFetch: number;
}

const SEED_SOURCES: readonly SeedSource[] = [
  {
    slug: 'openai',
    name: 'OpenAI',
    nameZh: 'OpenAI',
    kind: 'rss',
    feedUrl: 'https://openai.com/news/rss.xml',
    siteUrl: 'https://openai.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 30,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'github-changelog',
    name: 'GitHub Changelog',
    nameZh: 'GitHub 更新日志',
    kind: 'rss',
    feedUrl: 'https://github.blog/changelog/feed/',
    siteUrl: 'https://github.blog/changelog/',
    language: 'en',
    topicFocus: 'automation',
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 30,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'github-blog',
    name: 'GitHub Blog',
    nameZh: 'GitHub 官方博客',
    kind: 'rss',
    feedUrl: 'https://github.blog/feed/',
    siteUrl: 'https://github.blog/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'techcrunch-ai',
    name: 'TechCrunch AI',
    nameZh: 'TechCrunch AI',
    kind: 'rss',
    feedUrl: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    siteUrl: 'https://techcrunch.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: false,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'venturebeat-ai',
    name: 'VentureBeat AI',
    nameZh: 'VentureBeat AI',
    kind: 'rss',
    feedUrl: 'https://venturebeat.com/category/ai/feed/',
    siteUrl: 'https://venturebeat.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: false,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'theverge-ai',
    name: 'The Verge AI',
    nameZh: 'The Verge AI',
    kind: 'rss',
    feedUrl: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    siteUrl: 'https://www.theverge.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'arstechnica',
    name: 'Ars Technica',
    nameZh: 'Ars Technica',
    kind: 'rss',
    feedUrl: 'https://arstechnica.com/feed/',
    siteUrl: 'https://arstechnica.com/',
    language: 'en',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: false,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'hn-agents',
    name: 'Hacker News (agent search)',
    nameZh: 'Hacker News（Agent 检索）',
    kind: 'api',
    feedUrl: 'https://hn.algolia.com/api/v1/search_by_date?query=AI%20agent%20OR%20chatbot%20OR%20automation&tags=story&hitsPerPage=30',
    siteUrl: 'https://news.ycombinator.com/',
    language: 'en',
    topicFocus: 'agent',
    config: {
      listPath: 'hits',
      fields: {
        url: 'url',
        title: 'title',
        publishedAt: 'created_at',
        summary: 'story_text',
        author: 'author',
      },
    },
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 30,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'google-news-ai',
    name: 'Google News (AI agents)',
    nameZh: 'Google News（AI Agent）',
    kind: 'rss',
    feedUrl: 'https://news.google.com/rss/search?q=AI%20agent%20OR%20AI%20bot%20OR%20automation&hl=en-US&gl=US&ceid=US:en',
    siteUrl: 'https://news.google.com/',
    language: 'en',
    topicFocus: 'agent',
    config: null,
    autoApprove: true,
    enabled: true,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: 'jiqizhixin',
    name: 'Synced (jiqizhixin)',
    nameZh: '机器之心',
    kind: 'rss',
    feedUrl: 'https://www.jiqizhixin.com/rss',
    siteUrl: 'https://www.jiqizhixin.com/',
    language: 'zh-CN',
    topicFocus: 'agent',
    config: null,
    autoApprove: true,
    enabled: false,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
  {
    slug: '36kr-news',
    name: '36Kr',
    nameZh: '36氪',
    kind: 'rss',
    feedUrl: 'https://36kr.com/feed',
    siteUrl: 'https://36kr.com/',
    language: 'zh-CN',
    topicFocus: null,
    config: null,
    autoApprove: true,
    enabled: false,
    fetchIntervalMin: 60,
    maxItemsPerFetch: 20,
  },
];

async function createClient(): Promise<PrismaClient> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: validateLocalDatabaseUrl(connectionString) }),
  });
}

export async function seedNewsSources(client: PrismaClient): Promise<{ seeded: number; slugs: string[] }> {
  for (const source of SEED_SOURCES) {
    await client.newsSource.upsert({
      where: { slug: source.slug },
      create: { ...source },
      update: {
        enabled: source.enabled,
        name: source.name,
        nameZh: source.nameZh,
        kind: source.kind,
        feedUrl: source.feedUrl,
        siteUrl: source.siteUrl,
        language: source.language,
        topicFocus: source.topicFocus,
        config: source.config === null ? undefined : source.config,
        fetchIntervalMin: source.fetchIntervalMin,
        maxItemsPerFetch: source.maxItemsPerFetch,
      },
    });
  }
  return { seeded: SEED_SOURCES.length, slugs: SEED_SOURCES.map((source) => source.slug) };
}

async function main(): Promise<void> {
  const client = await createClient();
  try {
    const result = await seedNewsSources(client);
    const total = await client.newsSource.count();
    console.log(JSON.stringify({ ok: true, ...result, totalSources: total }));
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  });
}
