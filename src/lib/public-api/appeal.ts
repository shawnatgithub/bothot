import type { Prisma } from '@/generated/prisma/client';
import type { AppealStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import type { z } from 'zod';
import type {
  AppealListItemDTO,
  AppealListResponseDTO,
  CreateAppealResponseDTO,
  CreateAppealSchema,
  Locale,
} from '@/types/api-contract';
import { PublicApiError } from './errors';
import { acquireAdvisoryLock } from './locks';
import { addUtcDays } from './localization';
import { lockActiveUser } from './user-lock';

type AppealPayload = z.infer<typeof CreateAppealSchema>;

interface CreateAppealInput {
  userId: string;
  payload: AppealPayload;
  now?: Date;
}

interface ListAppealsInput {
  userId: string;
  locale: Locale;
  page: number;
  pageSize: number;
}

interface AppealCooldownInput {
  appeals: readonly {
    status: AppealStatus;
    botVersionId: string;
    ruleIds: readonly string[];
    resolvedAt: Date | null;
  }[];
  botVersionId: string;
  ruleIds: readonly string[];
  now: Date;
}

const appealBotSelect = {
  id: true,
  slug: true,
  authorHandle: true,
  status: true,
  reports: {
    where: { status: 'published', isCurrent: true },
    select: {
      id: true,
      botVersionId: true,
      safetyLevel: true,
      ruleHits: true,
    },
    take: 1,
  },
} satisfies Prisma.BotSelect;

const appealListSelect = {
  id: true,
  botId: true,
  status: true,
  ruleIds: true,
  openedAt: true,
  dueAt: true,
  resolvedAt: true,
  resolutionEn: true,
  resolutionZh: true,
  bot: { select: { slug: true } },
} satisfies Prisma.AppealSelect;

type AppealListRow = Prisma.AppealGetPayload<{ select: typeof appealListSelect }>;

function storedRuleIds(value: unknown): Set<string> {
  const ruleIds = new Set<string>();
  if (!Array.isArray(value)) return ruleIds;

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const ruleId = 'rule_id' in entry ? entry.rule_id : entry.ruleId;
    if (typeof ruleId === 'string' && ruleId.length > 0) ruleIds.add(ruleId);
  }
  return ruleIds;
}

function localizedResolution(
  resolutionEn: string | null,
  resolutionZh: string | null,
  locale: Locale,
): string | null {
  if (locale === 'zh' && resolutionZh && resolutionZh.trim().length > 0) {
    return resolutionZh;
  }
  return resolutionEn;
}

export function evaluateAppealCooldown(input: AppealCooldownInput): string | null {
  const requestedRules = new Set(input.ruleIds);
  let latestCutoff: Date | null = null;

  for (const appeal of input.appeals) {
    if (
      appeal.status !== 'upheld' ||
      appeal.botVersionId !== input.botVersionId ||
      appeal.resolvedAt === null ||
      !appeal.ruleIds.some((ruleId) => requestedRules.has(ruleId))
    ) {
      continue;
    }

    const cutoff = addUtcDays(appeal.resolvedAt, 30);
    if (cutoff.getTime() > input.now.getTime() && (!latestCutoff || cutoff > latestCutoff)) {
      latestCutoff = cutoff;
    }
  }

  return latestCutoff?.toISOString() ?? null;
}

export async function createAppeal(input: CreateAppealInput): Promise<CreateAppealResponseDTO> {
  const now = input.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    await acquireAdvisoryLock(tx, `appeal:${input.payload.botId}`);

    const bot = await tx.bot.findUnique({
      where: { id: input.payload.botId },
      select: appealBotSelect,
    });
    if (!bot || (bot.status !== 'active' && bot.status !== 'archived')) {
      throw new PublicApiError('not_found', 404);
    }

    const report = bot.reports[0];
    if (!report) throw new PublicApiError('not_found', 404);
    if (report.safetyLevel === 'green') {
      throw new PublicApiError('not_appealable', 422);
    }

    const currentRuleIds = storedRuleIds(report.ruleHits);
    if (input.payload.ruleIds.some((ruleId) => !currentRuleIds.has(ruleId))) {
      throw new PublicApiError('invalid_rule', 422);
    }

    const identity = await tx.userIdentity.findFirst({
      where: { userId: input.userId, provider: 'x' },
      select: { handle: true },
    });
    if (
      !identity ||
      !bot.authorHandle ||
      identity.handle.toLowerCase() !== bot.authorHandle.toLowerCase()
    ) {
      throw new PublicApiError('manual_verification_required', 422);
    }

    const openAppeal = await tx.appeal.findFirst({
      where: { botId: bot.id, status: 'open' },
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (openAppeal) {
      throw new PublicApiError('conflict', 409, { appealId: openAppeal.id });
    }

    const upheldAppeals = await tx.appeal.findMany({
      where: {
        userId: input.userId,
        botVersionId: report.botVersionId,
        status: 'upheld',
        ruleIds: { hasSome: input.payload.ruleIds },
      },
      select: {
        status: true,
        botVersionId: true,
        ruleIds: true,
        resolvedAt: true,
      },
    });
    const cooldownUntil = evaluateAppealCooldown({
      appeals: upheldAppeals,
      botVersionId: report.botVersionId,
      ruleIds: input.payload.ruleIds,
      now,
    });
    if (cooldownUntil) {
      throw new PublicApiError('conflict', 409, { cooldownUntil });
    }

    const appeal = await tx.appeal.create({
      data: {
        botId: bot.id,
        reportId: report.id,
        botVersionId: report.botVersionId,
        userId: input.userId,
        xHandle: identity.handle,
        contactEmail: input.payload.contactEmail || null,
        ruleIds: input.payload.ruleIds,
        reason: input.payload.reason,
        attachments: input.payload.attachments ?? [],
        status: 'open',
        openedAt: now,
        dueAt: addUtcDays(now, 7),
      },
      select: { id: true, status: true, openedAt: true, dueAt: true },
    });

    return {
      id: appeal.id,
      status: 'open',
      openedAt: appeal.openedAt.toISOString(),
      dueAt: appeal.dueAt.toISOString(),
    };
  });
}

export async function listAppeals(input: ListAppealsInput): Promise<AppealListResponseDTO> {
  const where: Prisma.AppealWhereInput = { userId: input.userId };
  const start = (input.page - 1) * input.pageSize;
  const [rows, total] = await Promise.all([
    prisma.appeal.findMany({
      where,
      select: appealListSelect,
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      skip: start,
      take: input.pageSize,
    }),
    prisma.appeal.count({ where }),
  ]);

  const items: AppealListItemDTO[] = rows.map((row: AppealListRow) => ({
    id: row.id,
    botId: row.botId,
    botSlug: row.bot.slug,
    status: row.status,
    ruleIds: row.ruleIds,
    openedAt: row.openedAt.toISOString(),
    dueAt: row.dueAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolution: localizedResolution(row.resolutionEn, row.resolutionZh, input.locale),
  }));

  return {
    items,
    total,
    hasMore: start + rows.length < total,
  };
}
