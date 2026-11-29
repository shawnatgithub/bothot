import { useTranslations } from 'next-intl';
import type { BoardType, LeaderboardItemDTO, Locale } from '@/types/api-contract';
import { TrendingItemMeta, type TrendingMode } from '@/components/public/trending';
import { isDirectXaiBotUrl } from '@/lib/direct-xai-url';
import { sendOutboundBeacon, type OutboundBoardContext } from './outbound';
import { BotInteractions } from './bot-interactions';
import { RiskBadge } from './risk-badge';

export interface BotCardProps {
  item: LeaderboardItemDTO;
  locale: Locale;
  boardType: BoardType;
  trendingMode?: TrendingMode;
  navSource: OutboundBoardContext['navSource'];
  interactionScope: string;
  personalizeInteractions?: boolean;
}

export function BotCard({
  item,
  locale,
  boardType,
  trendingMode,
  navSource,
  interactionScope,
  personalizeInteractions = false,
}: BotCardProps) {
  const t = useTranslations('board');
  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');

  return (
    <article
      data-bot-id={item.botId}
      data-safety-level={item.safetyLevel}
      data-rank={item.rank ?? 'none'}
      className="min-w-0 max-w-full rounded-xl border border-neutral-200 bg-white p-4 shadow-sm [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-neutral-600">
          {item.rank === null ? t('notRanked') : t('rank', { rank: item.rank })}
        </span>
        {item.rank !== null && item.rankDelta7d !== null && item.rankDelta7d > 0 && (
          <span className="text-xs text-green-700">{t('rankUp', { count: item.rankDelta7d })}</span>
        )}
        {item.rank !== null && item.rankDelta7d !== null && item.rankDelta7d < 0 && (
          <span className="text-xs text-red-700">{t('rankDown', { count: Math.abs(item.rankDelta7d) })}</span>
        )}
        {item.rank !== null && item.rankDelta7d === 0 && (
          <span className="text-xs text-neutral-500">{t('rankSame')}</span>
        )}
        {item.isNew && <span className="text-xs font-bold text-blue-700">{t('new')}</span>}
        <RiskBadge level={item.safetyLevel} />
      </div>

      <h3 className="mt-3 min-w-0 max-w-full text-lg font-bold text-neutral-900 [overflow-wrap:anywhere]">{item.name}</h3>
      <p className="mt-1 min-w-0 max-w-full text-sm leading-6 text-neutral-700 [overflow-wrap:anywhere]">{item.summary}</p>
      {item.isSummaryMachineTranslated && (
        <span className="mt-1 inline-block text-xs text-neutral-500">{t('machineTranslated')}</span>
      )}

      <div className="mt-3 flex min-w-0 max-w-full flex-wrap gap-2 text-xs text-neutral-600">
        {item.connectors.map((connector) => (
          <span key={connector.key} className="min-w-0 max-w-full rounded bg-neutral-100 px-2 py-1 [overflow-wrap:anywhere]">{connector.name}</span>
        ))}
        {item.subTags.map((tag) => (
          <span key={tag} className="min-w-0 max-w-full rounded bg-neutral-100 px-2 py-1 [overflow-wrap:anywhere]">{t('ruleLabel', { ruleId: tag })}</span>
        ))}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-neutral-600 sm:grid-cols-3">
        <div><dt>{t('score')}</dt><dd className="font-semibold text-neutral-900">{item.displayScore.toFixed(1)}</dd></div>
        <div><dt>{t('githubCitations')}</dt><dd className="font-semibold text-neutral-900">{number.format(item.githubCitations)}</dd></div>
        <div><dt>{t('xCitations')}</dt><dd className="font-semibold text-neutral-900">{number.format(item.xCitations)}</dd></div>
      </dl>

      {boardType === 'trending' && trendingMode ? (
        <TrendingItemMeta item={item} mode={trendingMode} locale={locale} />
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <BotInteractions
          key={`${item.botId}:${interactionScope}`}
          botId={item.botId}
          slug={item.slug}
          locale={locale}
          initialUpvoted={item.userUpvoted}
          initialBookmarked={item.userBookmarked}
          initialRawUpvotes={item.rawUpvotes}
          navSource={navSource}
          personalize={personalizeInteractions}
        />
        {isDirectXaiBotUrl(item.officialUrl) ? (
          <a
            href={item.officialUrl}
            target="_blank"
            rel="noopener"
            onClick={() => sendOutboundBeacon(item, { locale, boardType, navSource })}
            className="ml-auto rounded-md bg-neutral-900 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {t('install')}
          </a>
        ) : null}
      </div>
    </article>
  );
}
