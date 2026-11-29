import type { Metadata } from 'next';
import type { Locale } from '@/types/api-contract';
import { NO_INDEX_ROBOTS, publicMetadata } from '../seo-url';
import { shouldNoindexBoard, type BoardRoute } from './board-query';

export function buildBoardMetadata(input: {
  locale: Locale;
  board: BoardRoute;
  searchParams: URLSearchParams;
  title: string;
  description: string;
  imageAlt: string;
}): Metadata {
  const metadata = publicMetadata(
    input.locale,
    input.board === 'all_time' ? '/leaderboard' : `/${input.board}`,
    input.title,
    input.description,
    input.imageAlt,
  );
  return {
    ...metadata,
    robots: shouldNoindexBoard(input.searchParams, input.board)
      ? NO_INDEX_ROBOTS
      : metadata.robots,
  };
}
