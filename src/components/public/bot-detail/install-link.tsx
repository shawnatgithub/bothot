'use client';

import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import type { Locale } from '@/types/api-contract';
import { buildDetailOutboundPayload, isDirectXaiBotUrl, queueOutboundBeacon } from './format';

export interface InstallLinkProps {
  botId: string;
  officialUrl: string;
  locale: Locale;
  rankPosition: number | null;
}

export function InstallLink({
  botId,
  officialUrl,
  locale,
  rankPosition,
}: InstallLinkProps) {
  const t = useTranslations('detail');
  const { data: session } = useSession();
  if (!isDirectXaiBotUrl(officialUrl)) return null;

  return (
    <a
      data-testid="install-link"
      href={officialUrl}
      target="_blank"
      rel="noopener"
      onClick={() => {
        queueOutboundBeacon(buildDetailOutboundPayload({
          botId,
          locale,
          rankPosition,
          sessionId: session?.user?.sessionId ?? null,
          isWebdriver: navigator.webdriver,
        }));
      }}
      className="inline-flex min-h-11 items-center rounded bg-brand-700 px-4 py-2 font-medium text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2"
      aria-label={t('actions.install')}
    >
      {t('actions.install')}
    </a>
  );
}
