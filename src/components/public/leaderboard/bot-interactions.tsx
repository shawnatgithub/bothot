'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import type { Locale, VoteRequestDTO } from '@/types/api-contract';
import {
  bookmarkBot,
  getBotDetailClient,
  voteForBot,
} from '@/lib/public-api/client';
import { useLoginDialog } from '../login-dialog-provider';
import {
  BotInteractionController,
  type BotInteractionSessionStatus,
} from './bot-interaction-controller';

export interface BotInteractionsProps {
  botId: string;
  slug: string;
  locale: Locale;
  initialUpvoted: boolean;
  initialBookmarked: boolean;
  initialRawUpvotes: number;
  navSource: NonNullable<VoteRequestDTO['navSource']>;
  personalize?: boolean;
}

const buttonClassName = 'rounded-md border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50';

export function BotInteractions(props: BotInteractionsProps) {
  const { data: session, status } = useSession();
  const userId = status === 'authenticated' ? session?.user.id ?? null : null;
  const identityKey = status === 'authenticated' ? `user:${userId ?? 'unknown'}` : status;

  return <BotInteractionState key={identityKey} {...props} sessionStatus={status} />;
}

function BotInteractionState({
  botId,
  slug,
  locale,
  initialUpvoted,
  initialBookmarked,
  initialRawUpvotes,
  navSource,
  personalize = false,
  sessionStatus,
}: BotInteractionsProps & { sessionStatus: BotInteractionSessionStatus }) {
  const t = useTranslations('board');
  const { openLogin } = useLoginDialog();
  const login = useCallback(() => {
    openLogin(window.location.pathname);
  }, [openLogin]);
  const [controller] = useState(() => new BotInteractionController({
    botId,
    slug,
    locale,
    initialUpvoted,
    initialBookmarked,
    initialRawUpvotes,
    navSource,
    sessionStatus,
    getDetail: personalize ? getBotDetailClient : undefined,
    vote: voteForBot,
    bookmark: bookmarkBot,
    login,
  }));
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  useEffect(() => {
    controller.activate();
    if (personalize && sessionStatus === 'authenticated') void controller.refreshPersonalization();
    return () => controller.dispose();
  }, [controller, personalize, sessionStatus]);

  useEffect(() => {
    controller.syncPublicInteraction({
      upvoted: initialUpvoted,
      bookmarked: initialBookmarked,
      rawUpvotes: initialRawUpvotes,
    });
  }, [controller, initialUpvoted, initialBookmarked, initialRawUpvotes]);

  useEffect(() => {
    if (!personalize || sessionStatus !== 'authenticated') return;
    const refresh = () => void controller.refreshPersonalization();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [controller, personalize, sessionStatus]);

  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
  const disabled = snapshot.interactionPending !== null
    || sessionStatus === 'loading'
    || (personalize && (!snapshot.personalized || snapshot.personalizationError !== null));

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={snapshot.interactionPending !== null}>
      <button
        type="button"
        onClick={() => void controller.vote()}
        disabled={disabled}
        aria-pressed={snapshot.upvoted}
        className={buttonClassName}
      >
        {t(snapshot.upvoted ? 'removeVote' : 'vote')}
        <span className="ml-1 tabular-nums">{number.format(snapshot.rawUpvotes)}</span>
      </button>
      <button
        type="button"
        onClick={() => void controller.bookmark()}
        disabled={disabled}
        aria-pressed={snapshot.bookmarked}
        className={buttonClassName}
      >
        {t(snapshot.bookmarked ? 'removeBookmark' : 'bookmark')}
      </button>
      {snapshot.interactionError && (
        <p role="alert" className="w-full text-sm text-red-700">{t('interactionError')}</p>
      )}
      {snapshot.personalizationError && (
        <div role="alert" className="flex w-full flex-wrap items-center gap-2 text-sm text-red-700">
          <p>{t('personalizationError')}</p>
          <button
            type="button"
            onClick={() => void controller.refreshPersonalization()}
            className="rounded-md border border-current px-2 py-1 font-semibold"
          >
            {t('retry')}
          </button>
        </div>
      )}
    </div>
  );
}
