import { createHash } from 'node:crypto';
import type { OfficialNewsItem } from './contracts';

const TRACKING_PARAMETERS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'yclid',
  '_hsenc',
  '_hsmi',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
};

export function cleanSourceText(value: string): string {
  const decoded = value
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (entity, raw: string) => {
      const hexadecimal = raw.toLowerCase().startsWith('x');
      const codePoint = Number.parseInt(hexadecimal ? raw.slice(1) : raw, hexadecimal ? 16 : 10);
      const valid = codePoint > 0 && codePoint <= 0x10ffff
        && !(codePoint >= 0xd800 && codePoint <= 0xdfff);
      return valid ? String.fromCodePoint(codePoint) : '';
    })
    .replace(/&([A-Za-z][A-Za-z0-9]+);/g, (entity, name: string) => (
      NAMED_ENTITIES[name] ?? entity
    ));
  const withoutBlocks = decoded
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');

  return withoutBlocks
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deriveSummary(sourceText: string, maxLength = 280): string {
  const text = cleanSourceText(sourceText);
  if (text.length <= maxLength) return text;
  const prefix = text.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = prefix.lastIndexOf(' ');
  const clipped = lastSpace >= Math.floor(prefix.length * 0.6)
    ? prefix.slice(0, lastSpace).trim()
    : prefix.trim();
  return `${clipped}…`;
}

export function canonicalizeNewsUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_') || TRACKING_PARAMETERS.has(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizeLanguage(value: string | undefined, fallback = 'en'): string {
  const candidate = value?.trim().replace(/_/g, '-') || fallback;
  const parts = candidate.split('-');
  if (!/^[A-Za-z]{2,3}$/.test(parts[0] ?? '')) return fallback;
  if (parts.slice(1).some((part) => !/^[A-Za-z0-9]{2,8}$/.test(part))) return fallback;
  return parts.map((part, index) => {
    if (index === 0) return part.toLowerCase();
    if (/^\d+$/.test(part)) return part;
    if (part.length === 2) return part.toUpperCase();
    if (part.length === 4) return `${part[0].toUpperCase()}${part.slice(1).toLowerCase()}`;
    return part.toLowerCase();
  }).join('-');
}

export function isRelevantNews(title: string, summary: string): boolean {
  const text = `${title} ${summary}`;
  return /\b(?:bots?|agents?|agentic|ai|artificial intelligence|automation|automate|automated|automating|llms?|large language models?|copilots?|workflows?|model context protocol|mcp|tool calling|computer use|grok)\b/i.test(text);
}

export function createNewsId(canonicalUrl: string): string {
  const normalized = canonicalizeNewsUrl(canonicalUrl) ?? canonicalUrl;
  return `news_${createHash('sha256').update(normalized).digest('hex').slice(0, 32)}`;
}

function collapseForCompare(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * 摘要去重（审核建议 P1）：Google News 等 RSS 的 <description> 去除
 * HTML 后往往就是标题本身。判定规则：与标题完全一致，或摘要以标题
 * 开头且长度接近（差值 ≤ 20 字符）。
 */
export function isDuplicateSummary(title: string, summary: string): boolean {
  const normalizedTitle = collapseForCompare(title);
  const normalizedSummary = collapseForCompare(summary);
  if (!normalizedTitle || !normalizedSummary) return false;
  if (normalizedTitle === normalizedSummary) return true;
  return normalizedSummary.includes(normalizedTitle)
    && normalizedSummary.length <= normalizedTitle.length + 20;
}

/** 噪声条目过滤（审核建议 P1）：测验、软文、推广类标题直接丢弃。 */
const NOISE_TITLE_PATTERN = /\b(?:quiz|quizzes|sponsored|promoted|advertorial)\b/i;

export function isNoiseNewsTitle(title: string): boolean {
  return NOISE_TITLE_PATTERN.test(title);
}

function normalizedTitle(title: string): string {
  return cleanSourceText(title)
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function dedupeNewsItems(items: readonly OfficialNewsItem[]): OfficialNewsItem[] {
  const canonicalUrls = new Set<string>();
  const sourceTitles = new Set<string>();
  const deduped: OfficialNewsItem[] = [];
  for (const item of items) {
    const titleKey = `${item.sourceUrl}\0${normalizedTitle(item.title)}`;
    if (canonicalUrls.has(item.canonicalUrl) || sourceTitles.has(titleKey)) continue;
    canonicalUrls.add(item.canonicalUrl);
    sourceTitles.add(titleKey);
    deduped.push(item);
  }
  return deduped;
}

export function sortNewsItems(items: readonly OfficialNewsItem[]): OfficialNewsItem[] {
  return [...items].sort((left, right) => {
    const timeDifference = Date.parse(right.publishedAt) - Date.parse(left.publishedAt);
    return timeDifference || left.canonicalUrl.localeCompare(right.canonicalUrl);
  });
}

export function mergeNewsItems(
  existing: readonly OfficialNewsItem[],
  incoming: readonly OfficialNewsItem[],
): OfficialNewsItem[] {
  return sortNewsItems(dedupeNewsItems([...incoming, ...existing])).slice(0, 100);
}
