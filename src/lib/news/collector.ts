import type { OfficialFeedSource, OfficialNewsItem } from './contracts';
import { NewsCollectionError, parseOfficialFeed } from './parser';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const XML_CONTENT_TYPES = new Set([
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
  'text/xml',
]);

function validateSource(source: OfficialFeedSource): void {
  try {
    const url = new URL(source.feedUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
      throw new NewsCollectionError('invalid_url');
    }
  } catch (error) {
    if (error instanceof NewsCollectionError) throw error;
    throw new NewsCollectionError('invalid_url');
  }
}

async function readBoundedXml(
  response: Response,
  maxResponseBytes: number,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) throw new NewsCollectionError('invalid_xml');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let xml = '';
  let completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      size += value.byteLength;
      if (size > maxResponseBytes) throw new NewsCollectionError('response_too_large');
      xml += decoder.decode(value, { stream: true });
    }
    xml += decoder.decode();
    if (Buffer.byteLength(xml, 'utf8') > maxResponseBytes) {
      throw new NewsCollectionError('response_too_large');
    }
    if (signal.aborted) throw new NewsCollectionError('timeout');
    return xml;
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function fetchOfficialFeed(
  source: OfficialFeedSource,
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number; maxResponseBytes?: number } = {},
): Promise<OfficialNewsItem[]> {
  validateSource(source);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(source.feedUrl, {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
      },
    });
    if (response.status >= 300 && response.status < 400) {
      throw new NewsCollectionError('redirect_rejected');
    }
    if (!response.ok) throw new NewsCollectionError('http_error');
    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!contentType || !XML_CONTENT_TYPES.has(contentType)) {
      throw new NewsCollectionError('invalid_content_type');
    }
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
      throw new NewsCollectionError('response_too_large');
    }
    const xml = await readBoundedXml(response, maxResponseBytes, controller.signal);
    return parseOfficialFeed(xml, source);
  } catch (error) {
    if (error instanceof NewsCollectionError) throw error;
    if (controller.signal.aborted) throw new NewsCollectionError('timeout');
    throw new NewsCollectionError('network_error');
  } finally {
    clearTimeout(timeout);
  }
}
