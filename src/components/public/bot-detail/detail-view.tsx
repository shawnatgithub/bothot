'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from 'next-auth/react';
import { useLoginDialog } from '@/components/public/login-dialog-provider';
import {
  getBotDetailClient,
  setBotBookmarkClient,
  setBotVoteClient,
} from '@/lib/public-api/client';
import type { BotDetailDTO, Locale } from '@/types/api-contract';
import { DetailContent } from './detail-content';
import {
  DetailInteractionController,
  type DetailSessionStatus,
} from './detail-interaction-controller';

export interface DetailViewProps {
  initialDetail: BotDetailDTO;
  locale: Locale;
  slug: string;
}

export function DetailView(props: DetailViewProps) {
  return <DetailBotState key={`${props.slug}:${props.initialDetail.id}`} {...props} />;
}

function DetailBotState({ initialDetail, locale, slug }: DetailViewProps) {
  const [authoritativeRawUpvotes, setAuthoritativeRawUpvotes] = useState<number | null>(null);
  const publicDetail = authoritativeRawUpvotes === null
    ? initialDetail
    : { ...initialDetail, rawUpvotes: authoritativeRawUpvotes };
  const { data: session, status } = useSession();
  const identity = status === 'authenticated' ? `user:${session?.user?.id ?? 'unknown'}` : status;

  return (
    <DetailState
      key={identity}
      initialDetail={publicDetail}
      locale={locale}
      slug={slug}
      sessionStatus={status}
      onPublicVoteCount={setAuthoritativeRawUpvotes}
    />
  );
}

function DetailState({
  initialDetail,
  locale,
  slug,
  sessionStatus,
  onPublicVoteCount,
}: DetailViewProps & {
  sessionStatus: DetailSessionStatus;
  onPublicVoteCount: (rawUpvotes: number) => void;
}) {
  const { openLogin } = useLoginDialog();
  const login = useCallback(() => {
    openLogin(window.location.pathname);
  }, [openLogin]);
  const [controller] = useState(() => new DetailInteractionController({
    initialDetail,
    locale,
    slug,
    sessionStatus,
    getDetail: getBotDetailClient,
    vote: setBotVoteClient,
    bookmark: setBotBookmarkClient,
    login,
    onPublicVoteCount,
  }));
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  useEffect(() => {
    controller.activate();
    if (sessionStatus === 'authenticated') void controller.refreshPersonalization();
    return () => controller.dispose();
  }, [controller, sessionStatus]);

  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const refresh = () => void controller.refreshPersonalization();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [controller, sessionStatus]);

  return (
    <DetailContent
      detail={snapshot.detail}
      locale={locale}
      sessionStatus={sessionStatus}
      votePending={snapshot.votePending}
      bookmarkPending={snapshot.bookmarkPending}
      interactionPending={snapshot.votePending || snapshot.bookmarkPending}
      interactionError={snapshot.interactionError}
      personalizationError={snapshot.personalizationError}
      onVote={() => void controller.vote()}
      onBookmark={() => void controller.bookmark()}
      onRetryPersonalization={() => void controller.refreshPersonalization()}
      onLogin={login}
    />
  );
}
