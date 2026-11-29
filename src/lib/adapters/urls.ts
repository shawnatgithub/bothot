import { createHash } from 'node:crypto';
import { normalizeBotUrl } from '@/lib/normalize';

const HTTP_URL_PATTERN = /https?:\/\/[^\s<>"'`\u3400-\u9fff]+/gi;
const TRAILING_PUNCTUATION = /[),.;!?，。；！？、]+$/;

export function extractHttpUrls(text: string): string[] {
  return [...text.matchAll(HTTP_URL_PATTERN)].map((match) =>
    match[0].replace(TRAILING_PUNCTUATION, ''),
  );
}

export function isSupportedBotUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname === 'x.ai' &&
      /^\/bot\/[^/]+\/?$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export function botCitationFragment(botUrl: string): string {
  const { officialUrl } = normalizeBotUrl(botUrl);
  return createHash('sha256').update(officialUrl).digest('hex').slice(0, 12);
}
