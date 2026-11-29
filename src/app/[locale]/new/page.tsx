import { generateBoardMetadata, LeaderboardPage, type BoardPageProps } from '@/components/public/leaderboard/board-page';

export const revalidate = 300;

export async function generateMetadata(props: BoardPageProps) {
  return generateBoardMetadata({ ...props, board: 'new' });
}

export default async function NewBoardPage(props: BoardPageProps) {
  return LeaderboardPage({ ...props, board: 'new' });
}
