import {
  type NewsApiSourceConfig,
  type NewsCollectionErrorCode,
  type OfficialFeedSource,
  type OfficialNewsItem,
  OfficialNewsItemSchema,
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
import { NewsCollectionError } from './parser';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const JSON_CONTENT_TYPES = new Set([
  'application/json',
  'application/problem+json',
  'application/vnd.api+json',
  'text/json',
]);

function errorCode(error: unknown): NewsCollectionErrorCode {
  if (error instanceof NewsCollectionError) return error.code;
  if (error instanceof SyntaxError) return 'invalid_json';
  return 'network_error';
}

function resolvePath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const segment of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function plainText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * api 类型订阅源采集：请求 JSON 端点（feedUrl 自带查询参数，即
 * "API 搜索"式抓取），按来源 config 的字段映射抽取候选条目，
 * 走与 RSS 相同的相关性过滤、URL 规范化与去重管线。
 */
export async function fetchJsonApiSource(
  source: OfficialFeedSource,
  config: NewsApiSourceConfig,
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number; maxResponseBytes?: number; now?: () => Date } = {},
): Promise<OfficialNewsItem[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(source.feedUrl, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (response.status >= 300 && response.status < 400) {
      throw new NewsCollectionError('redirect_rejected');
    }
    if (!response.ok) throw new NewsCollectionError('http_error');
    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!contentType || !JSON_CONTENT_TYPES.has(contentType)) {
      throw new NewsCollectionError('invalid_content_type');
    }
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
      throw new NewsCollectionError('response_too_large');
    }
    const body = await response.text();
    if (Buffer.byteLength(body, 'utf8') > maxResponseBytes) {
      throw new NewsCollectionError('response_too_large');
    }
    if (controller.signal.aborted) throw new NewsCollectionError('timeout');

    const payload: unknown = JSON.parse(body);
    const listNode = config.listPath ? resolvePath(payload, config.listPath) : payload;
    if (!Array.isArray(listNode)) throw new NewsCollectionError('invalid_json');
    return buildApiItems(listNode, source, config, options.now ?? (() => new Date()));
  } catch (error) {
    if (error instanceof NewsCollectionError) throw error;
    throw new NewsCollectionError(errorCode(error));
  } finally {
    clearTimeout(timeout);
  }
}

function buildApiItems(
  entries: readonly unknown[],
  source: OfficialFeedSource,
  config: NewsApiSourceConfig,
  now: () => Date,
): OfficialNewsItem[] {
  const items: OfficialNewsItem[] = [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;

    const title = cleanSourceText(plainText(resolvePath(item, config.fields.title)));
    const rawSummary = config.fields.summary
      ? plainText(resolvePath(item, config.fields.summary))
      : '';
    const summary = deriveSummary(rawSummary);
    const canonicalUrl = canonicalizeNewsUrl(plainText(resolvePath(item, config.fields.url)));
    if (!title || !canonicalUrl || !isRelevantNews(title, summary)) continue;

    const rawPublishedAt = config.fields.publishedAt
      ? plainText(resolvePath(item, config.fields.publishedAt))
      : '';
    const parsedPublishedAt = rawPublishedAt ? Date.parse(rawPublishedAt) : Number.NaN;
    const publishedAt = Number.isFinite(parsedPublishedAt)
      ? new Date(parsedPublishedAt).toISOString()
      : now().toISOString();

    const candidate = OfficialNewsItemSchema.safeParse({
      id: createNewsId(canonicalUrl),
      canonicalUrl,
      title,
      summary,
      sourceName: source.name,
      sourceUrl: source.sourceUrl,
      articleUrl: canonicalUrl,
      publishedAt,
      language: normalizeLanguage(source.language),
    });
    if (candidate.success) items.push(candidate.data);
  }
  return sortNewsItems(dedupeNewsItems(items)).slice(0, 100);
}
