import type { UserRole } from '@/generated/prisma/enums';
import type { OutboundTrackPayload } from '@/types/api-contract';

export type EntryType = 'organic' | 'direct';

export type ExclusionReason =
  | 'rate_limited'
  | 'redis_unavailable'
  | 'headless_browser'
  | 'bot_user_agent'
  | 'internal_cookie'
  | 'team_user'
  | 'internal_ip';

export interface TrackingConfig {
  rateLimitPerMinute: number;
  internalIps: string[];
}

export interface OutboundRequestContext {
  ip: string;
  userAgent: string | null;
  cookieHeader: string | null;
  userId: string | null;
  userRole: UserRole | null;
  now?: Date;
}

export interface OutboundTrackingResult {
  recorded: boolean;
  entryType: EntryType;
  isDuplicate: boolean;
  isExcluded: boolean;
  excludeReason: ExclusionReason | null;
}

export interface RawCleanupSummary {
  scanned: number;
  deleted: number;
  skipped: number;
  failed: number;
}

export interface EventCleanupSummary {
  scanned: number;
  deleted: number;
}

export interface OutboundTrackInput {
  payload: OutboundTrackPayload;
  context: OutboundRequestContext;
}
