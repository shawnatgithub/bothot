'use client';

import type { LeaderboardItemDTO, Locale } from '@/types/api-contract';
import { BotCard } from '@/components/public/leaderboard/bot-card';

export function HomeBotPreview({ items, locale }: { items: LeaderboardItemDTO[]; locale: Locale }) {
  return items.map((item) => (
    <BotCard
      key={item.botId}
      item={item}
      locale={locale}
      boardType="all_time"
      navSource="board"
      interactionScope="home-top-bots"
      personalizeInteractions
    />
  ));
}
