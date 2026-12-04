import { z } from 'zod';

const ISO_UTC = z.iso.datetime({ offset: false });
const LANGUAGE = z.string().regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);

function publicHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

const PublicHttpsUrl = z.string().url().refine(publicHttpsUrl, 'Expected a public HTTPS URL');

// 封面图允许 http 回退（部分媒体源只提供 http 图片），但必须是合法 URL
const PublicImageUrl = z.string().regex(/^https?:\/\/[^\s]+$/i).max(500);

export const OfficialNewsItemSchema = z.object({
  id: z.string().regex(/^news_[A-Za-z0-9_-]{16,64}$/),
  canonicalUrl: PublicHttpsUrl,
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(400),
  sourceName: z.string().trim().min(1).max(100),
  sourceUrl: PublicHttpsUrl,
  articleUrl: PublicHttpsUrl,
  publishedAt: ISO_UTC,
  updatedAt: ISO_UTC.optional(),
  imageUrl: PublicImageUrl.optional(),
  author: z.string().trim().max(120).optional(),
  language: LANGUAGE,
}).strict();

export const OfficialNewsViewSchema = z.object({
  status: z.enum(['ready', 'empty', 'unavailable']),
  items: z.array(OfficialNewsItemSchema).max(20),
  refreshedAt: ISO_UTC.nullable(),
  stale: z.boolean(),
}).strict();

export type OfficialNewsItem = z.infer<typeof OfficialNewsItemSchema>;
export type OfficialNewsView = z.infer<typeof OfficialNewsViewSchema>;

export interface OfficialFeedSource {
  readonly id: string;
  readonly name: string;
  readonly sourceUrl: string;
  readonly feedUrl: string;
  readonly language: string;
}

export const OFFICIAL_FEEDS = [
  {
    id: 'openai',
    name: 'OpenAI',
    sourceUrl: 'https://openai.com/',
    feedUrl: 'https://openai.com/news/rss.xml',
    language: 'en',
  },
  {
    id: 'github',
    name: 'GitHub Changelog',
    sourceUrl: 'https://github.blog/changelog/',
    feedUrl: 'https://github.blog/changelog/feed/',
    language: 'en',
  },
] as const satisfies readonly OfficialFeedSource[];

export const NEWS_COLLECTION_ERROR_CODES = [
  'invalid_url',
  'redirect_rejected',
  'http_error',
  'invalid_content_type',
  'response_too_large',
  'timeout',
  'invalid_xml',
  'invalid_json',
  'network_error',
] as const;

export type NewsCollectionErrorCode = typeof NEWS_COLLECTION_ERROR_CODES[number];

export const NEWS_SOURCE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * api 类型订阅源的响应映射配置：listPath 指向 JSON 内的数组
 * （点号分隔的路径，缺省表示响应根数组），fields 把数组元素
 * 内的字段路径映射到候选条目属性。
 */
export const NewsApiSourceConfigSchema = z.object({
  listPath: z.string().regex(/^[A-Za-z0-9_.]{1,64}$/).optional(),
  fields: z.object({
    url: z.string().min(1).max(64),
    title: z.string().min(1).max(64),
    publishedAt: z.string().min(1).max(64).optional(),
    summary: z.string().min(1).max(64).optional(),
    imageUrl: z.string().min(1).max(64).optional(),
    author: z.string().min(1).max(64).optional(),
  }).strict(),
}).strict();

export type NewsApiSourceConfig = z.infer<typeof NewsApiSourceConfigSchema>;

/** 入库前的候选条目：由 RSS / API 采集器产出，经 ingest 写入数据库。 */
export const NewsCandidateSchema = z.object({
  externalId: z.string().min(1).max(191),
  url: PublicHttpsUrl,
  canonicalKey: z.string().min(1).max(500),
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(400),
  imageUrl: PublicImageUrl.nullable().optional(),
  author: z.string().trim().max(120).nullable().optional(),
  publishedAt: ISO_UTC,
  language: LANGUAGE,
}).strict();

export type NewsCandidate = z.infer<typeof NewsCandidateSchema>;

export const NewsSourceResultSchema = z.object({
  sourceId: z.string().regex(NEWS_SOURCE_SLUG_PATTERN),
  status: z.enum(['ok', 'error']),
  itemCount: z.number().int().min(0).max(100),
  error: z.enum(NEWS_COLLECTION_ERROR_CODES).optional(),
}).strict();

export const NewsRefreshResultSchema = z.object({
  ok: z.boolean(),
  status: z.enum(['refreshed', 'preserved', 'empty', 'unavailable']),
  stored: z.boolean(),
  preserved: z.boolean(),
  itemCount: z.number().int().min(0).max(100),
  refreshedAt: ISO_UTC.nullable(),
  sources: z.array(NewsSourceResultSchema),
}).strict();

export type NewsSourceResult = z.infer<typeof NewsSourceResultSchema>;
export type NewsRefreshResult = z.infer<typeof NewsRefreshResultSchema>;

/** 后台创建/编辑订阅源的输入契约（manage 新闻源 CRUD）。 */
export const AdminNewsSourceInputSchema = z.object({
  slug: z.string().regex(NEWS_SOURCE_SLUG_PATTERN),
  name: z.string().trim().min(1).max(100),
  nameZh: z.string().trim().max(100).nullable().optional(),
  kind: z.enum(['rss', 'api']),
  feedUrl: z.string().url().max(500).refine(
    (value) => value.startsWith('https://'),
    'feedUrl must use HTTPS',
  ),
  siteUrl: z.string().url().max(500).refine(
    (value) => value.startsWith('https://'),
    'siteUrl must use HTTPS',
  ).nullable().optional(),
  language: LANGUAGE,
  topicFocus: z.enum(['bot', 'agent', 'automation', 'general']).nullable().optional(),
  config: NewsApiSourceConfigSchema.nullable().optional(),
  autoApprove: z.boolean(),
  enabled: z.boolean(),
  fetchIntervalMin: z.number().int().min(5).max(1440),
  maxItemsPerFetch: z.number().int().min(1).max(100),
}).strict();

export type AdminNewsSourceInput = z.infer<typeof AdminNewsSourceInputSchema>;

export const AdminNewsArticlePatchSchema = z.object({
  status: z.enum(['approved', 'pending', 'rejected', 'hidden']),
}).strict();

export type AdminNewsArticlePatch = z.infer<typeof AdminNewsArticlePatchSchema>;
