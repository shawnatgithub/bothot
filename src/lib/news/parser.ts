import { XMLParser, XMLValidator } from 'fast-xml-parser';
import {
  OfficialNewsItemSchema,
  type NewsCollectionErrorCode,
  type OfficialFeedSource,
  type OfficialNewsItem,
} from './contracts';
import {
  canonicalizeNewsUrl,
  cleanSourceText,
  createNewsId,
  dedupeNewsItems,
  deriveSummary,
  isRelevantNews,
  normalizeLanguage,
  sortNewsItems,
} from './normalize';

const ERROR_MESSAGES: Record<NewsCollectionErrorCode, string> = {
  invalid_url: 'Official feed URL was rejected',
  redirect_rejected: 'Official feed redirect was rejected',
  http_error: 'Official feed request failed',
  invalid_content_type: 'Official feed content type was rejected',
  response_too_large: 'Official feed response was too large',
  timeout: 'Official feed request timed out',
  invalid_xml: 'Official feed XML was invalid',
  network_error: 'Official feed network request failed',
};

export class NewsCollectionError extends Error {
  readonly code: NewsCollectionErrorCode;

  constructor(code: NewsCollectionErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'NewsCollectionError';
    this.code = code;
  }
}

type XmlRecord = Record<string, unknown>;

function record(value: unknown): XmlRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as XmlRecord
    : null;
}

function list(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return cleanSourceText(String(value));
  }
  const node = record(value);
  if (!node) return '';
  return cleanSourceText(text(node['#text']));
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function atomLink(value: unknown, baseUrl: string): string | null {
  for (const candidate of list(value)) {
    const node = record(candidate);
    if (!node) continue;
    const rel = text(node['@_rel']).toLowerCase();
    if (rel && rel !== 'alternate') continue;
    const href = text(node['@_href']);
    if (!href) continue;
    try {
      return new URL(href, baseUrl).toString();
    } catch {
      return null;
    }
  }
  return null;
}

function feedLanguage(root: XmlRecord, source: OfficialFeedSource): string {
  return normalizeLanguage(text(root['@_lang']) || undefined, source.language);
}

function buildItem(input: {
  title: unknown;
  summary: unknown;
  articleUrl: string | null;
  publishedAt: unknown;
  updatedAt?: unknown;
  language: unknown;
  source: OfficialFeedSource;
}): OfficialNewsItem | null {
  const title = cleanSourceText(text(input.title));
  const summary = deriveSummary(text(input.summary));
  const canonicalUrl = canonicalizeNewsUrl(input.articleUrl ?? '');
  const publishedAt = isoDate(input.publishedAt);
  if (!title || !canonicalUrl || !publishedAt || !isRelevantNews(title, summary)) return null;

  const updatedAt = isoDate(input.updatedAt);
  const item = {
    id: createNewsId(canonicalUrl),
    canonicalUrl,
    title,
    summary,
    sourceName: input.source.name,
    sourceUrl: input.source.sourceUrl,
    articleUrl: canonicalUrl,
    publishedAt,
    ...(updatedAt ? { updatedAt } : {}),
    language: normalizeLanguage(text(input.language) || undefined, input.source.language),
  };
  const parsed = OfficialNewsItemSchema.safeParse(item);
  return parsed.success ? parsed.data : null;
}

function parseRss(root: XmlRecord, source: OfficialFeedSource): OfficialNewsItem[] {
  const channel = record(root.channel);
  if (!channel) return [];
  const language = text(channel.language) || undefined;
  return list(channel.item).flatMap((entry) => {
    const item = record(entry);
    if (!item) return [];
    const normalized = buildItem({
      title: item.title,
      summary: item.description ?? item.encoded ?? item.content,
      articleUrl: text(item.link) || null,
      publishedAt: item.pubDate ?? item.date,
      updatedAt: item.updated,
      language: item.language ?? language,
      source,
    });
    return normalized ? [normalized] : [];
  });
}

function parseAtom(root: XmlRecord, source: OfficialFeedSource): OfficialNewsItem[] {
  const language = feedLanguage(root, source);
  return list(root.entry).flatMap((entry) => {
    const item = record(entry);
    if (!item) return [];
    const normalized = buildItem({
      title: item.title,
      summary: item.summary ?? item.content,
      articleUrl: atomLink(item.link, source.sourceUrl),
      publishedAt: item.published ?? item.updated,
      updatedAt: item.updated,
      language: item['@_lang'] ?? language,
      source,
    });
    return normalized ? [normalized] : [];
  });
}

function parseRdf(root: XmlRecord, source: OfficialFeedSource): OfficialNewsItem[] {
  const channel = record(root.channel);
  const language = text(channel?.language) || undefined;
  return list(root.item).flatMap((entry) => {
    const item = record(entry);
    if (!item) return [];
    const normalized = buildItem({
      title: item.title,
      summary: item.description ?? item.encoded,
      articleUrl: text(item.link) || null,
      publishedAt: item.date,
      updatedAt: item.modified,
      language: item.language ?? language,
      source,
    });
    return normalized ? [normalized] : [];
  });
}

export function parseOfficialFeed(xml: string, source: OfficialFeedSource): OfficialNewsItem[] {
  if (/<!\s*DOCTYPE\b/i.test(xml)) throw new NewsCollectionError('invalid_xml');

  let document: unknown;
  try {
    if (XMLValidator.validate(xml) !== true) {
      throw new NewsCollectionError('invalid_xml');
    }
    document = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      processEntities: false,
      parseTagValue: false,
      trimValues: true,
      maxNestedTags: 100,
    }).parse(xml);
  } catch {
    throw new NewsCollectionError('invalid_xml');
  }

  const root = record(document);
  if (!root) throw new NewsCollectionError('invalid_xml');
  let items: OfficialNewsItem[];
  if (root.rss) items = parseRss(record(root.rss) ?? {}, source);
  else if (root.feed) items = parseAtom(record(root.feed) ?? {}, source);
  else if (root.RDF) items = parseRdf(record(root.RDF) ?? {}, source);
  else throw new NewsCollectionError('invalid_xml');

  return sortNewsItems(dedupeNewsItems(items));
}
