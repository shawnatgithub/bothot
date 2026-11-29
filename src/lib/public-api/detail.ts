import { unstable_cache } from 'next/cache';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import { publicCacheOptions } from './cache';
import { PublicApiError } from './errors';
import {
  addUtcDays,
  selectRuleEvidence,
  selectSummary,
  utcDateKey,
} from './localization';
import { getInteractionState } from './personalization';

const botDetailSelect = {
  id: true,
  slug: true,
  name: true,
  officialUrl: true,
  status: true,
  archivedAt: true,
  authorHandle: true,
  summaryEn: true,
  summaryZh: true,
  summaryZhProofread: true,
  categories: {
    select: {
      category: { select: { key: true, nameEn: true, nameZh: true } },
    },
    orderBy: { category: { key: 'asc' } },
  },
  connectors: {
    select: {
      scope: true,
      connector: { select: { key: true, name: true } },
    },
    orderBy: { connector: { key: 'asc' } },
  },
  reports: {
    where: { status: 'published', isCurrent: true },
    select: {
      botVersionId: true,
      safetyLevel: true,
      subTags: true,
      ruleHits: true,
      auditMode: true,
      scannedAt: true,
      zhProofread: true,
      status: true,
      isCurrent: true,
    },
    take: 1,
  },
  appeals: {
    where: { status: { in: ['upheld', 'revised'] } },
    select: {
      id: true,
      status: true,
      resolutionEn: true,
      resolutionZh: true,
      resolvedAt: true,
    },
    orderBy: [{ resolvedAt: 'desc' }, { id: 'desc' }],
  },
  _count: {
    select: { votes: { where: { revokedAt: null } } },
  },
} satisfies Prisma.BotSelect;

type BotDetailRow = Prisma.BotGetPayload<{ select: typeof botDetailSelect }>;
type PublicAppealRow = BotDetailRow['appeals'][number];

interface CachedPublicBotDetail {
  detail: BotDetailDTO;
  botVersionId: string;
  ruleIds: string[];
}

interface StoredRuleHit {
  ruleId: string;
  evidenceEn: string;
  evidenceZh: string | null;
}

function stringSubTags(value: Prisma.JsonValue): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function storedRuleHits(value: Prisma.JsonValue): StoredRuleHit[] {
  if (!Array.isArray(value)) return [];

  const hits: StoredRuleHit[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const ruleId = entry.rule_id ?? entry.ruleId;
    const evidenceEn = entry.evidence_en ?? entry.evidenceEn;
    const evidenceZh = entry.evidence_zh ?? entry.evidenceZh;
    if (typeof ruleId !== 'string' || typeof evidenceEn !== 'string') continue;
    hits.push({
      ruleId,
      evidenceEn,
      evidenceZh: typeof evidenceZh === 'string' ? evidenceZh : null,
    });
  }
  return hits;
}

function currentRanks(
  rows: readonly { boardType: string; rank: number | null }[],
): Pick<BotDetailDTO['rankings'], 'allTime' | 'new' | 'trending'> {
  const trending = rows.find((row) => row.boardType === 'trending')
    ?? rows.find((row) => row.boardType === 'trending_simple');
  return {
    allTime: rows.find((row) => row.boardType === 'all_time')?.rank ?? null,
    new: rows.find((row) => row.boardType === 'new')?.rank ?? null,
    trending: trending?.rank ?? null,
  };
}

function localizedResolution(
  resolutionEn: string | null,
  resolutionZh: string | null,
  locale: Locale,
): string {
  if (locale === 'zh' && resolutionZh && resolutionZh.trim().length > 0) {
    return resolutionZh;
  }
  return resolutionEn ?? '';
}

function publicAppealHistory(rows: readonly PublicAppealRow[], locale: Locale): BotDetailDTO['appeals']['publicHistory'] {
  return rows
    .filter((appeal): appeal is PublicAppealRow & { status: 'upheld' | 'revised'; resolvedAt: Date } => (
      (appeal.status === 'upheld' || appeal.status === 'revised') && appeal.resolvedAt !== null
    ))
    .sort((a, b) => b.resolvedAt.getTime() - a.resolvedAt.getTime() || b.id.localeCompare(a.id))
    .map((appeal) => ({
      id: appeal.id,
      status: appeal.status,
      resolution: localizedResolution(appeal.resolutionEn, appeal.resolutionZh, locale),
      resolvedAt: appeal.resolvedAt.toISOString(),
    }));
}

async function readPublicBotDetail(
  slug: string,
  locale: Locale,
  snapshotDateKey: string,
): Promise<CachedPublicBotDetail> {
  const bot = await prisma.bot.findUnique({
    where: { slug },
    select: botDetailSelect,
  });
  if (!bot || (bot.status !== 'active' && bot.status !== 'archived')) {
    throw new PublicApiError('not_found', 404);
  }

  const report = bot.reports.find((entry) => entry.status === 'published' && entry.isCurrent);
  if (!report) throw new PublicApiError('not_found', 404);

  const snapshotDate = new Date(`${snapshotDateKey}T00:00:00.000Z`);
  const citationWhere = {
    botId: bot.id,
    sourceType: { in: ['github', 'x'] },
    isSelfCitation: false,
    isTeamCitation: false,
  } satisfies Prisma.CitationSignalWhereInput;
  const [revision, citationGroups, citationRows, cutoff, historical] = await Promise.all([
    prisma.snapshotRevision.findFirst({
      where: { snapshotDate },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    }),
    prisma.citationSignal.groupBy({
      by: ['sourceType'],
      where: citationWhere,
      _count: { _all: true },
    }),
    prisma.citationSignal.findMany({
      where: citationWhere,
      select: {
        sourceType: true,
        sourceUrl: true,
        citerHandle: true,
        citedAt: true,
        collectedVia: true,
      },
      orderBy: [{ citedAt: 'desc' }, { id: 'desc' }],
      take: 50,
    }),
    prisma.systemConfig.findUnique({
      where: { key: 'x_data_cutoff_date' },
      select: { value: true },
    }),
    prisma.rankingsSnapshot.aggregate({
      where: {
        botId: bot.id,
        boardType: 'all_time',
        categoryKey: '_all',
        rank: { not: null },
      },
      _min: { rank: true },
    }),
  ]);
  const todayRows = revision
    ? await prisma.rankingsSnapshot.findMany({
        where: {
          botId: bot.id,
          snapshotDate,
          revision: revision.revision,
          boardType: { in: ['all_time', 'new', 'trending', 'trending_simple'] },
          categoryKey: '_all',
        },
        select: { boardType: true, rank: true },
      })
    : [];

  const ruleHits = storedRuleHits(report.ruleHits);
  const detail: BotDetailDTO = {
    id: bot.id,
    slug: bot.slug,
    name: bot.name,
    officialUrl: bot.officialUrl,
    status: bot.status,
    archivedAt: bot.archivedAt?.toISOString() ?? null,
    authorHandle: bot.authorHandle,
    categories: bot.categories.map(({ category }) => ({
      key: category.key,
      name: locale === 'zh' ? category.nameZh : category.nameEn,
    })),
    rankings: {
      ...currentRanks(todayRows),
      bestHistoricalRank: historical._min.rank,
    },
    ...selectSummary(bot, locale),
    rawUpvotes: bot._count.votes,
    userUpvoted: false,
    userBookmarked: false,
    userInstalled: false,
    safetyCard: {
      safetyLevel: report.safetyLevel,
      subTags: stringSubTags(report.subTags),
      auditMode: report.auditMode,
      scannedAt: report.scannedAt.toISOString(),
      zhProofread: report.zhProofread,
      fallbackToEnglish: locale === 'zh' && !report.zhProofread,
      ruleHits: ruleHits.map((hit) => ({
        ruleId: hit.ruleId,
        evidence: selectRuleEvidence(hit, locale, report.zhProofread),
      })),
      permissions: bot.connectors.map(({ scope, connector }) => ({
        connectorKey: connector.key,
        name: connector.name,
        scope,
      })),
    },
    citations: {
      githubCount: citationGroups.find((group) => group.sourceType === 'github')?._count._all ?? 0,
      xCount: citationGroups.find((group) => group.sourceType === 'x')?._count._all ?? 0,
      xDataCutoffDate: typeof cutoff?.value === 'string' ? cutoff.value : null,
      items: citationRows
        .filter((citation): citation is typeof citation & { sourceType: 'github' | 'x' } => (
          citation.sourceType === 'github' || citation.sourceType === 'x'
        ))
        .sort((a, b) => b.citedAt.getTime() - a.citedAt.getTime())
        .slice(0, 50)
        .map((citation) => ({
          sourceType: citation.sourceType,
          sourceUrl: citation.sourceUrl,
          citerHandle: citation.citerHandle,
          citedAt: citation.citedAt.toISOString(),
          isManual: citation.collectedVia === 'manual',
        })),
    },
    appeals: {
      authorVerification: 'unauthenticated',
      canAppeal: false,
      cooldownUntil: null,
      activeAppeal: null,
      publicHistory: publicAppealHistory(bot.appeals, locale),
    },
  };

  return {
    detail,
    botVersionId: report.botVersionId,
    ruleIds: [...new Set(ruleHits.map((hit) => hit.ruleId))],
  };
}

function getCachedPublicBotDetail(
  slug: string,
  locale: Locale,
  snapshotDateKey: string,
): Promise<CachedPublicBotDetail> {
  return unstable_cache(
    (dateKey: string) => readPublicBotDetail(slug, locale, dateKey),
    ['public-bot-detail', slug, locale],
    publicCacheOptions([`bot:${slug}`]),
  )(snapshotDateKey);
}

async function personalizedAppeals(input: {
  userId: string | null;
  detail: BotDetailDTO;
  botVersionId: string;
  ruleIds: string[];
  now: Date;
}): Promise<BotDetailDTO['appeals']> {
  const [activeAppeal, identity] = await Promise.all([
    prisma.appeal.findFirst({
      where: { botId: input.detail.id, status: 'open' },
      orderBy: { openedAt: 'desc' },
      select: { id: true, openedAt: true, dueAt: true },
    }),
    input.userId
      ? prisma.userIdentity.findFirst({
          where: { userId: input.userId, provider: 'x' },
          select: { handle: true },
        })
      : Promise.resolve(null),
  ]);

  let authorVerification: BotDetailDTO['appeals']['authorVerification'] = 'unauthenticated';
  if (input.userId) {
    if (!identity) {
      authorVerification = 'manual_required';
    } else if (
      input.detail.authorHandle
      && identity.handle.toLowerCase() === input.detail.authorHandle.toLowerCase()
    ) {
      authorVerification = 'verified';
    } else {
      authorVerification = 'not_author';
    }
  }

  let cooldownUntil: string | null = null;
  if (input.userId && input.ruleIds.length > 0) {
    const upheldAppeals = await prisma.appeal.findMany({
      where: {
        userId: input.userId,
        botVersionId: input.botVersionId,
        ruleIds: { hasSome: input.ruleIds },
        status: 'upheld',
      },
      select: { resolvedAt: true },
    });
    let latestCutoff: Date | null = null;
    for (const appeal of upheldAppeals) {
      if (!appeal.resolvedAt) continue;
      const cutoff = addUtcDays(appeal.resolvedAt, 30);
      if (cutoff > input.now && (!latestCutoff || cutoff > latestCutoff)) {
        latestCutoff = cutoff;
      }
    }
    cooldownUntil = latestCutoff?.toISOString() ?? null;
  }

  return {
    authorVerification,
    canAppeal: authorVerification === 'verified'
      && input.detail.safetyCard.safetyLevel !== 'green'
      && activeAppeal === null
      && cooldownUntil === null,
    cooldownUntil,
    activeAppeal: activeAppeal
      ? {
          id: activeAppeal.id,
          openedAt: activeAppeal.openedAt.toISOString(),
          dueAt: activeAppeal.dueAt.toISOString(),
        }
      : null,
    publicHistory: input.detail.appeals.publicHistory,
  };
}

export async function getBotDetail(input: {
  slug: string;
  locale: Locale;
  userId: string | null;
  now?: Date;
}): Promise<BotDetailDTO> {
  const now = input.now ?? new Date();
  const { detail, botVersionId, ruleIds } = await getCachedPublicBotDetail(
    input.slug,
    input.locale,
    utcDateKey(now),
  );
  const [interactionState, appeals] = await Promise.all([
    getInteractionState(input.userId, [detail.id]),
    personalizedAppeals({
      userId: input.userId,
      detail,
      botVersionId,
      ruleIds,
      now,
    }),
  ]);
  const interaction = interactionState.get(detail.id);

  return {
    ...detail,
    userUpvoted: interaction?.userUpvoted ?? false,
    userBookmarked: interaction?.userBookmarked ?? false,
    userInstalled: interaction?.userInstalled ?? false,
    appeals,
  };
}
