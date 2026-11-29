import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({
  inSiteVote: { findMany: vi.fn() },
  bookmark: { findMany: vi.fn() },
  userBotInstallation: { findMany: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { getInteractionState } from '@/lib/public-api/personalization';

beforeEach(() => {
  vi.resetAllMocks();
  database.inSiteVote.findMany.mockResolvedValue([]);
  database.bookmark.findMany.mockResolvedValue([]);
  database.userBotInstallation.findMany.mockResolvedValue([]);
});

describe('getInteractionState', () => {
  it('avoids all database reads for anonymous users', async () => {
    await expect(getInteractionState(null, ['bot-1'])).resolves.toEqual(new Map());
    expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
    expect(database.bookmark.findMany).not.toHaveBeenCalled();
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
  });

  it('avoids all database reads for an empty bot list', async () => {
    await expect(getInteractionState('user-1', [])).resolves.toEqual(new Map());
    expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
    expect(database.bookmark.findMany).not.toHaveBeenCalled();
    expect(database.userBotInstallation.findMany).not.toHaveBeenCalled();
  });

  it('populates every unique requested bot with vote, bookmark, and installation defaults', async () => {
    database.inSiteVote.findMany.mockResolvedValue([{ botId: 'bot-1' }]);
    database.bookmark.findMany.mockResolvedValue([{ botId: 'bot-2' }]);
    database.userBotInstallation.findMany.mockResolvedValue([{ botId: 'bot-3' }]);

    await expect(getInteractionState('user-1', ['bot-1', 'bot-2', 'bot-3', 'bot-4', 'bot-1']))
      .resolves.toEqual(new Map([
        ['bot-1', { userUpvoted: true, userBookmarked: false, userInstalled: false }],
        ['bot-2', { userUpvoted: false, userBookmarked: true, userInstalled: false }],
        ['bot-3', { userUpvoted: false, userBookmarked: false, userInstalled: true }],
        ['bot-4', { userUpvoted: false, userBookmarked: false, userInstalled: false }],
      ]));

    const botId = { in: ['bot-1', 'bot-2', 'bot-3', 'bot-4'] };
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId, revokedAt: null },
      select: { botId: true },
    });
    expect(database.bookmark.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId },
      select: { botId: true },
    });
    expect(database.userBotInstallation.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', botId },
      select: { botId: true },
    });
  });
});
