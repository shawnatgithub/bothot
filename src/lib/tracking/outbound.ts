import { prisma } from '@/lib/db';
import { lockActiveUser } from '@/lib/public-api/user-lock';
import {
  classifyEntry,
  hasInternalCookie,
  isBotUserAgent,
  isHeadlessBrowser,
  isTeamRole,
  normalizeSessionId,
  sanitizeReferrer,
} from './classify';
import { loadTrackingConfig } from './config';
import {
  hashDailyIp,
  hashDedup,
  hashRateLimitIp,
  requireTrackingHashSecret,
} from './privacy';
import { checkRateLimit, claimDedup, releaseDedup, type DedupResult } from './redis';
import type {
  ExclusionReason,
  OutboundTrackInput,
  OutboundTrackingResult,
} from './types';

export class BotNotActiveError extends Error {}

export async function trackOutbound(
  input: OutboundTrackInput,
): Promise<OutboundTrackingResult> {
  const { payload, context } = input;
  const now = context.now ?? new Date();
  const secret = requireTrackingHashSecret();
  const config = await loadTrackingConfig();
  const sessionId = normalizeSessionId(payload.sessionId);
  const rateDecision = await checkRateLimit(
    hashRateLimitIp(context.ip, secret),
    config.rateLimitPerMinute,
  );
  const bot = await prisma.bot.findUnique({
    where: { id: payload.botId },
    select: { id: true, status: true },
  });
  if (!bot || bot.status !== 'active') throw new BotNotActiveError();

  let excludeReason: ExclusionReason | null = null;
  let isDuplicate = false;
  let dedupResult: DedupResult | null = null;
  const dedupDigest = hashDedup(context.ip, sessionId, secret);
  if (rateDecision === 'limited') excludeReason = 'rate_limited';
  else if (rateDecision === 'unavailable') excludeReason = 'redis_unavailable';
  else if (isHeadlessBrowser(payload.isWebdriver, context.userAgent)) {
    excludeReason = 'headless_browser';
  } else if (isBotUserAgent(context.userAgent)) excludeReason = 'bot_user_agent';
  else if (hasInternalCookie(context.cookieHeader)) excludeReason = 'internal_cookie';
  else if (isTeamRole(context.userRole)) excludeReason = 'team_user';
  else if (config.internalIps.includes(context.ip)) excludeReason = 'internal_ip';

  if (!excludeReason) {
    dedupResult = await claimDedup(payload.botId, dedupDigest);
    if (dedupResult.status === 'unavailable') excludeReason = 'redis_unavailable';
    else if (dedupResult.status === 'duplicate') isDuplicate = true;
  }

  const entryType = classifyEntry(payload);
  const isExcluded = excludeReason !== null;
  let transactionCallbackCompleted = false;
  try {
    await prisma.$transaction(async (client) => {
      if (context.userId) {
        await lockActiveUser(client, context.userId);
      }
      await client.outboundClickEvent.create({
        data: {
          botId: payload.botId,
          userId: context.userId,
          sessionId,
          ipHash: hashDailyIp(context.ip, now, secret),
          entryType,
          sourcePage: payload.sourcePage,
          boardType: payload.boardType ?? null,
          rankPosition: payload.rankPosition ?? null,
          locale: payload.locale,
          referrer: sanitizeReferrer(payload.referrer),
          isDuplicate,
          isExcluded,
          excludeReason,
        },
      });
      if (isExcluded || isDuplicate) {
        transactionCallbackCompleted = true;
        return;
      }

      const date = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      await client.inSiteMetricsDaily.upsert({
        where: { botId_date: { botId: payload.botId, date } },
        create: {
          botId: payload.botId,
          date,
          organicOutboundClicks: entryType === 'organic' ? 1 : 0,
          directOutboundClicks: entryType === 'direct' ? 1 : 0,
        },
        update:
          entryType === 'organic'
            ? { organicOutboundClicks: { increment: 1 } }
            : { directOutboundClicks: { increment: 1 } },
      });
      transactionCallbackCompleted = true;
    });
  } catch (error) {
    if (!transactionCallbackCompleted && dedupResult?.status === 'claimed') {
      await releaseDedup(payload.botId, dedupDigest, dedupResult.token);
    }
    throw error;
  }

  return { recorded: true, entryType, isDuplicate, isExcluded, excludeReason };
}
