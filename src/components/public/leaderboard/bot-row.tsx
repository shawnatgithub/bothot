import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BoardType, LeaderboardItemDTO, Locale } from '@/types/api-contract';
import { TrendingItemMeta, type TrendingMode } from '@/components/public/trending';
import { isDirectXaiBotUrl } from '@/lib/direct-xai-url';
import { sendOutboundBeacon, type OutboundBoardContext } from './outbound';
import { BotInteractions } from './bot-interactions';
import { RiskBadge } from './risk-badge';

export interface BotRowProps {
  item: LeaderboardItemDTO;
  locale: Locale;
  boardType: BoardType;
  trendingMode?: TrendingMode;
  navSource: OutboundBoardContext['navSource'];
  interactionScope: string;
  tie?: boolean;
}

/**
 * T-13 审计工作台行：表格行渲染（`<tr>` 承载既有 data-* 测试契约）。
 * 行内“为什么是这个档位”只使用公开信息：命中副标签（若有）或方法论页的四档公开定义；
 * 不在榜单行展示具体规则证据（证据属于详情页安全卡）。
 */
export function BotRow({
  item,
  locale,
  boardType,
  trendingMode,
  navSource,
  interactionScope,
  tie = false,
}: BotRowProps) {
  const board = useTranslations('board');
  const methodology = useTranslations('methodology');
  const number = new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
  const delta = item.rankDelta7d;

  return (
    <tr
      data-bot-id={item.botId}
      data-safety-level={item.safetyLevel}
      data-rank={item.rank ?? 'none'}
      className="border-b border-app-border align-top transition-colors hover:bg-app-surface-subtle"
    >
      <td className="px-3 py-4 text-right text-sm font-bold tabular-nums text-app-muted">
        {item.rank === null ? (
          <span className="text-xs font-semibold">{board('notRanked')}</span>
        ) : (
          <span>
            {number.format(item.rank)}
            {tie && <sup aria-label={board('tieWithPrevious')} className="ml-0.5 text-[9px]">=</sup>}
          </span>
        )}
      </td>

      <td className="min-w-0 px-3 py-4">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 className="text-[15px] font-bold tracking-tight text-app-ink">
            <Link href={`/${locale}/bots/${item.slug}`} className="rounded transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">
              {item.name}
            </Link>
          </h3>
          {item.isNew && (
            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10.5px] font-bold tracking-wide text-brand-700">
              {board('new')}
            </span>
          )}
          {item.rank !== null && delta !== null && delta > 0 && (
            <span className="text-xs font-semibold text-green-700">▲{number.format(delta)}</span>
          )}
          {item.rank !== null && delta !== null && delta < 0 && (
            <span className="text-xs font-semibold text-red-700">▼{number.format(Math.abs(delta))}</span>
          )}
          {item.isSummaryMachineTranslated && (
            <span className="rounded border border-dashed border-app-border px-1.5 py-0.5 text-[11px] text-app-muted">
              {board('machineTranslated')}
            </span>
          )}
        </div>
        {item.authorHandle && (
          <p className="mt-1 text-[13px] text-app-muted">
            {board('by')} <b className="font-semibold text-app-ink">@{item.authorHandle}</b>
          </p>
        )}
        <p className="mt-1 max-w-xl text-[13px] leading-6 text-app-muted">{item.summary}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {item.category && (
            <span className="rounded bg-app-surface-subtle px-2 py-0.5 text-[11.5px] font-semibold text-app-muted">
              {item.category.name}
            </span>
          )}
          {item.subTags.map((tag) => (
            <span key={tag} className="rounded bg-app-surface-subtle px-2 py-0.5 text-[11.5px] font-semibold text-app-muted">
              {board('ruleLabel', { ruleId: tag })}
            </span>
          ))}
          {boardType === 'trending' && trendingMode ? (
            <TrendingItemMeta item={item} mode={trendingMode} locale={locale} />
          ) : null}
        </div>
        <div className="leaderboard-mobile-risk mt-2">
          <RiskBadge level={item.safetyLevel} />
        </div>
      </td>

      <td className="hidden w-44 px-3 py-4 md:table-cell">
        <RiskBadge level={item.safetyLevel} />
        <p className="mt-1.5 max-w-[190px] text-xs leading-5 text-app-muted">
          {methodology(`levels.${item.safetyLevel}`)}
        </p>
      </td>

      <td className="hidden w-24 whitespace-nowrap px-3 py-4 text-[13px] text-app-muted lg:table-cell">
        <div className="flex flex-col gap-0.5">
          <span>
            <span className="mr-1.5 text-[11px] text-app-muted">GitHub</span>
            <b className="font-bold tabular-nums text-app-ink">{number.format(item.githubCitations)}</b>
          </span>
          <span>
            <span className="mr-1.5 text-[11px] text-app-muted">X</span>
            <b className="font-bold tabular-nums text-app-ink">{number.format(item.xCitations)}</b>
          </span>
        </div>
      </td>

      <td className="hidden w-16 px-3 py-4 text-right lg:table-cell">
        <div className="text-base font-extrabold tabular-nums tracking-tight text-app-ink">
          {item.displayScore.toFixed(1)}
        </div>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-app-muted">{board('score')}</div>
      </td>

      <td className="w-40 whitespace-nowrap px-3 py-4 text-right">
        {isDirectXaiBotUrl(item.officialUrl) ? (
          <a
            href={item.officialUrl}
            target="_blank"
            rel="noopener"
            onClick={() => sendOutboundBeacon(item, { locale, boardType, navSource })}
            className="inline-flex h-8 items-center rounded-md bg-app-ink px-3 text-[12.5px] font-semibold text-app-surface transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {board('install')}
          </a>
        ) : null}
        <div className="mt-1.5">
          <Link
            href={`/${locale}/bots/${item.slug}`}
            className="rounded text-[12px] font-semibold text-brand-700 underline-offset-2 transition-colors hover:text-brand-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {board('viewReport')}
          </Link>
        </div>
        <div className="mt-2 flex justify-end [&_button]:h-7 [&_button]:px-2 [&_button]:text-xs">
          <BotInteractions
            key={`${item.botId}:${interactionScope}`}
            botId={item.botId}
            slug={item.slug}
            locale={locale}
            initialUpvoted={item.userUpvoted}
            initialBookmarked={item.userBookmarked}
            initialRawUpvotes={item.rawUpvotes}
            navSource={navSource}
          />
        </div>
      </td>
    </tr>
  );
}
