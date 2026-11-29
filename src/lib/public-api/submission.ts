import type { Prisma } from '@/generated/prisma/client';
import type { UserRole } from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import type { z } from 'zod';
import type {
  CreateSubmissionResponseDTO,
  CreateSubmissionSchema,
  SubmissionListItemDTO,
  SubmissionListResponseDTO,
} from '@/types/api-contract';
import { loadPublicApiConfig } from './config';
import { PublicApiError } from './errors';
import { acquireAdvisoryLock } from './locks';
import { addUtcDays, utcDateKey } from './localization';
import { lockActiveUser } from './user-lock';

type SubmissionPayload = z.infer<typeof CreateSubmissionSchema>;

interface CreateSubmissionInput {
  userId: string;
  role: UserRole;
  payload: SubmissionPayload;
  now?: Date;
}

interface ListSubmissionsInput {
  userId: string;
  page: number;
  pageSize: number;
}

const submissionListSelect = {
  id: true,
  submittedUrl: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  bot: { select: { slug: true } },
} satisfies Prisma.SubmissionSelect;

type SubmissionListRow = Prisma.SubmissionGetPayload<{ select: typeof submissionListSelect }>;

export function normalizeSubmissionUrl(input: string): {
  officialUrl: string;
  canonicalKey: string;
} {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new PublicApiError('invalid_request', 400);
  }

  const pathname = url.pathname.replace(/\/+$/, '');
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    (url.hostname !== 'x.ai' && url.hostname !== 'www.x.ai') ||
    url.username ||
    url.password ||
    url.port ||
    !/^\/bot\/[^/]+$/.test(pathname)
  ) {
    throw new PublicApiError('invalid_request', 400);
  }

  url.protocol = 'https:';
  url.hostname = 'x.ai';
  url.pathname = pathname;
  url.search = '';
  url.hash = '';

  return {
    officialUrl: url.toString(),
    canonicalKey: `x.ai${pathname}`,
  };
}

export async function createSubmission(input: CreateSubmissionInput): Promise<CreateSubmissionResponseDTO> {
  const now = input.now ?? new Date();
  const dateKey = utcDateKey(now);
  const { officialUrl, canonicalKey } = normalizeSubmissionUrl(input.payload.url);
  const config = await loadPublicApiConfig();

  return prisma.$transaction(async (tx) => {
    await lockActiveUser(tx, input.userId);
    await acquireAdvisoryLock(tx, `submission:${input.userId}:${dateKey}`);
    await acquireAdvisoryLock(tx, `submission-url:${canonicalKey}`);

    const existingBot = await tx.bot.findUnique({
      where: { canonicalKey },
      select: { slug: true },
    });
    if (existingBot) {
      return {
        result: 'duplicate',
        existingBotSlug: existingBot.slug,
        message: 'Bot is already listed.',
      };
    }

    const dayStart = new Date(`${dateKey}T00:00:00.000Z`);
    const nextDay = addUtcDays(dayStart, 1);
    const todayCount = await tx.submission.count({
      where: {
        submitterUserId: input.userId,
        createdAt: { gte: dayStart, lt: nextDay },
      },
    });
    if (todayCount >= config.submissionDailyLimit) {
      throw new PublicApiError('rate_limited', 429);
    }

    const submission = await tx.submission.create({
      data: {
        submittedUrl: officialUrl,
        canonicalKey,
        submitterUserId: input.userId,
        isTeamMember: input.role !== 'user',
        reason: input.payload.reason ?? null,
        citationUrls: input.payload.citationUrls ?? [],
        status: 'pending',
        createdAt: now,
      },
      select: { id: true },
    });

    return {
      result: 'accepted',
      submissionId: submission.id,
      message: 'Submission accepted for review.',
    };
  });
}

export async function listSubmissions(input: ListSubmissionsInput): Promise<SubmissionListResponseDTO> {
  const where: Prisma.SubmissionWhereInput = { submitterUserId: input.userId };
  const start = (input.page - 1) * input.pageSize;
  const [rows, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      select: submissionListSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: start,
      take: input.pageSize,
    }),
    prisma.submission.count({ where }),
  ]);

  const items: SubmissionListItemDTO[] = rows.map((row: SubmissionListRow) => ({
    id: row.id,
    submittedUrl: row.submittedUrl,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    botSlug: row.bot?.slug ?? null,
  }));

  return {
    items,
    total,
    hasMore: start + rows.length < total,
  };
}
