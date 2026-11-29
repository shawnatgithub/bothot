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
  language: LANGUAGE,
}).strict();

export const OfficialNewsCacheSchema = z.object({
  version: z.literal(1),
  refreshedAt: ISO_UTC,
  items: z.array(OfficialNewsItemSchema).max(100),
}).strict();

export const OfficialNewsViewSchema = z.object({
  status: z.enum(['ready', 'empty', 'unavailable']),
  items: z.array(OfficialNewsItemSchema).max(20),
  refreshedAt: ISO_UTC.nullable(),
  stale: z.boolean(),
}).strict();

export type OfficialNewsItem = z.infer<typeof OfficialNewsItemSchema>;
export type OfficialNewsCache = z.infer<typeof OfficialNewsCacheSchema>;
export type OfficialNewsView = z.infer<typeof OfficialNewsViewSchema>;

export interface OfficialFeedSource {
  readonly id: 'openai' | 'github';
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
  'network_error',
] as const;

export type NewsCollectionErrorCode = typeof NEWS_COLLECTION_ERROR_CODES[number];

export const NewsSourceResultSchema = z.object({
  sourceId: z.enum(['openai', 'github']),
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

export interface NewsCollectionResult {
  collectedAt: string;
  items: OfficialNewsItem[];
  sources: NewsSourceResult[];
}
