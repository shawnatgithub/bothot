import { prisma } from '@/lib/db';

export interface InteractionState {
  userUpvoted: boolean;
  userBookmarked: boolean;
  userInstalled: boolean;
}

export async function getInteractionState(
  userId: string | null,
  botIds: readonly string[],
): Promise<Map<string, InteractionState>> {
  const state = new Map<string, InteractionState>();
  if (!userId || botIds.length === 0) return state;

  const uniqueBotIds = [...new Set(botIds)];
  const [votes, bookmarks, installations] = await Promise.all([
    prisma.inSiteVote.findMany({
      where: { userId, botId: { in: uniqueBotIds }, revokedAt: null },
      select: { botId: true },
    }),
    prisma.bookmark.findMany({
      where: { userId, botId: { in: uniqueBotIds } },
      select: { botId: true },
    }),
    prisma.userBotInstallation.findMany({
      where: { userId, botId: { in: uniqueBotIds } },
      select: { botId: true },
    }),
  ]);

  for (const botId of uniqueBotIds) {
    state.set(botId, {
      userUpvoted: votes.some((vote) => vote.botId === botId),
      userBookmarked: bookmarks.some((bookmark) => bookmark.botId === botId),
      userInstalled: installations.some((installation) => installation.botId === botId),
    });
  }
  return state;
}
