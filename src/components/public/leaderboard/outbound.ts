import type {
  BoardType,
  LeaderboardItemDTO,
  Locale,
  OutboundTrackPayload,
} from '@/types/api-contract';

export interface OutboundBoardContext {
  locale: Locale;
  boardType: BoardType;
  navSource: 'board' | 'search' | 'filter';
}

export function sendOutboundBeacon(
  item: Pick<LeaderboardItemDTO, 'botId' | 'rank'>,
  context: OutboundBoardContext,
): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;

  const payload: OutboundTrackPayload = {
    botId: item.botId,
    sourcePage: 'board',
    boardType: context.boardType,
    rankPosition: item.rank,
    navSource: context.navSource,
    locale: context.locale,
  };

  try {
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    return navigator.sendBeacon('/api/v1/track/outbound', blob);
  } catch {
    return false;
  }
}
