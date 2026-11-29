import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendOutboundBeacon } from '@/components/public/leaderboard/outbound';
import type { LeaderboardItemDTO } from '@/types/api-contract';

const item: LeaderboardItemDTO = {
  botId: 'bot-1', slug: 'bot-1', name: 'Bot', officialUrl: 'https://x.ai/bot/bot-1',
  summary: 'Summary', isSummaryMachineTranslated: false, rank: 4, rankDelta7d: null,
  isNew: false, displayScore: 80, safetyLevel: 'green', subTags: [], connectors: [],
  githubCitations: 0, xCitations: 0, rawUpvotes: 1, userUpvoted: false, userBookmarked: false,
};

afterEach(() => vi.unstubAllGlobals());

describe('sendOutboundBeacon', () => {
  it('sends the existing board payload without awaiting or adding PII', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });

    expect(sendOutboundBeacon(item, {
      locale: 'zh', boardType: 'new', navSource: 'filter',
    })).toBe(true);

    const [url, blob] = sendBeacon.mock.calls[0];
    expect(url).toBe('/api/v1/track/outbound');
    expect(blob.type).toBe('application/json');
    await expect(blob.text()).resolves.toBe(JSON.stringify({
      botId: 'bot-1',
      sourcePage: 'board',
      boardType: 'new',
      rankPosition: 4,
      navSource: 'filter',
      locale: 'zh',
    }));
  });

  it('accepts only the bot id and rank shape needed by private list links', () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });
    expect(sendOutboundBeacon({ botId: 'private-list-bot', rank: null }, {
      locale: 'en', boardType: 'all_time', navSource: 'board',
    })).toBe(true);
    expect(sendBeacon).toHaveBeenCalledOnce();
  });

  it('returns false when beacon is unavailable or rejects', () => {
    vi.stubGlobal('navigator', {});
    expect(sendOutboundBeacon(item, {
      locale: 'en', boardType: 'all_time', navSource: 'board',
    })).toBe(false);

    vi.stubGlobal('navigator', { sendBeacon: () => { throw new Error('blocked'); } });
    expect(sendOutboundBeacon(item, {
      locale: 'en', boardType: 'all_time', navSource: 'board',
    })).toBe(false);
  });
});
