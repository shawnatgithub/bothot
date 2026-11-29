import {
  generateBoardMetadata,
  LeaderboardPage,
  type BoardPageProps,
} from '@/components/public/leaderboard/board-page';

export const revalidate = 300;

export async function generateMetadata(props: BoardPageProps) {
  return generateBoardMetadata({ ...props, board: 'all_time' });
}

export default async function LeaderboardRoute(props: BoardPageProps) {
  return LeaderboardPage({ ...props, board: 'all_time' });
}
