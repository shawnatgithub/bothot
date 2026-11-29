import type {
  BotDetailDTO,
  Locale,
  OutboundTrackPayload,
} from '@/types/api-contract';

const DAY_MS = 86_400_000;

export function formatUtcDate(iso: string, locale: Locale): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(timestamp));
}

export function archivedUtcAgeDays(
  archivedAt: string | null,
  now: Date,
): number | null {
  if (!archivedAt || !Number.isFinite(now.getTime())) return null;
  const archivedTimestamp = Date.parse(archivedAt);
  if (!Number.isFinite(archivedTimestamp)) return null;

  const archivedDay = Date.parse(
    `${new Date(archivedTimestamp).toISOString().slice(0, 10)}T00:00:00.000Z`,
  );
  const currentDay = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  return (currentDay - archivedDay) / DAY_MS;
}

export function shouldNoIndexArchivedBot(
  detail: Pick<BotDetailDTO, 'status' | 'archivedAt'>,
  now: Date,
): boolean {
  if (detail.status !== 'archived') return false;
  const age = archivedUtcAgeDays(detail.archivedAt, now);
  return age !== null && age > 30;
}

export function mergePersonalDetail(
  publicDetail: BotDetailDTO,
  personalized: BotDetailDTO,
): BotDetailDTO {
  return {
    ...publicDetail,
    userUpvoted: personalized.userUpvoted,
    userBookmarked: personalized.userBookmarked,
    userInstalled: personalized.userInstalled,
    appeals: personalized.appeals,
  };
}

export function anonymousAppeals(
  appeals: BotDetailDTO['appeals'],
): BotDetailDTO['appeals'] {
  return {
    authorVerification: 'unauthenticated',
    canAppeal: false,
    cooldownUntil: null,
    activeAppeal: appeals.activeAppeal,
    publicHistory: appeals.publicHistory,
  };
}

export { isDirectXaiBotUrl } from '@/lib/direct-xai-url';

export function isExternalHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && Boolean(url.hostname)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}

export function buildDetailOutboundPayload(input: {
  botId: string;
  locale: Locale;
  rankPosition: number | null;
  sessionId?: string | null;
  isWebdriver?: boolean;
}): OutboundTrackPayload {
  const payload: OutboundTrackPayload = {
    botId: input.botId,
    sourcePage: 'detail',
    boardType: 'all_time',
    rankPosition: input.rankPosition,
    navSource: 'external',
    locale: input.locale,
  };
  if (input.sessionId !== undefined) {
    payload.sessionId = input.sessionId?.trim() || null;
  }
  if (input.isWebdriver !== undefined) {
    payload.isWebdriver = input.isWebdriver;
  }
  return payload;
}

export function queueOutboundBeacon(
  payload: OutboundTrackPayload,
  sendBeacon?: (url: string, data: Blob) => boolean,
): boolean {
  try {
    const sender = sendBeacon ?? (
      typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
        ? navigator.sendBeacon.bind(navigator)
        : undefined
    );
    if (!sender) return false;
    return Boolean(sender(
      '/api/v1/track/outbound',
      new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    ));
  } catch {
    return false;
  }
}

export interface ShareUrlInput {
  origin: string;
  locale: Locale;
  slug: string;
  title: string;
  text?: string;
  share?: (data: { title: string; text?: string; url: string }) => Promise<void>;
  writeText?: (text: string) => Promise<void>;
  copyFallback?: (text: string) => boolean;
}

function buildShareUrl(input: ShareUrlInput): string | null {
  try {
    const origin = new URL(input.origin);
    if (
      (origin.protocol !== 'http:' && origin.protocol !== 'https:')
      || !origin.hostname
      || origin.username
      || origin.password
    ) {
      return null;
    }
    const url = new URL(
      `/${input.locale}/bots/${encodeURIComponent(input.slug)}`,
      origin.origin,
    );
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError';
}

export async function shareUrl(
  input: ShareUrlInput,
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try {
    const url = buildShareUrl(input);
    if (!url) return 'failed';

    const share = input.share ?? (
      typeof navigator !== 'undefined' && typeof navigator.share === 'function'
        ? navigator.share.bind(navigator)
        : undefined
    );
    if (share) {
      try {
        await share({
          title: input.title,
          ...(input.text !== undefined ? { text: input.text } : {}),
          url,
        });
        return 'shared';
      } catch (error) {
        if (isAbortError(error)) return 'cancelled';
      }
    }

    const writeText = input.writeText ?? (
      typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function'
        ? navigator.clipboard.writeText.bind(navigator.clipboard)
        : undefined
    );
    if (writeText) {
      try {
        await writeText(url);
        return 'copied';
      } catch {
        // Clipboard permission can be unavailable; try the synchronous fallback.
      }
    }

    if (input.copyFallback) {
      try {
        return input.copyFallback(url) ? 'copied' : 'failed';
      } catch {
        return 'failed';
      }
    }
    return 'failed';
  } catch {
    return 'failed';
  }
}
