import type {
  MyBotsBotItemDTO,
  MyBotsBotListResponseDTO,
  MyBotsDeveloperItemDTO,
  MyBotsDeveloperListResponseDTO,
  MyBotsResponseDTO,
  MyBotsView,
  SafetyLevel,
} from '@/types/api-contract';
import { MY_BOTS_PAGE_SIZE } from './my-bots-query';

export type MyBotsViewModel =
  | { kind: 'bots'; items: MyBotsBotItemDTO[]; total: number; hasMore: boolean }
  | { kind: 'developers'; items: MyBotsDeveloperItemDTO[]; total: number; hasMore: boolean };

const SAFETY_LEVELS: readonly SafetyLevel[] = ['green', 'yellow', 'gray', 'red'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBot(value: unknown): value is MyBotsBotItemDTO {
  if (!isRecord(value)) return false;
  return ['created', 'installed', 'bookmarked'].includes(String(value.source))
    && typeof value.botId === 'string' && value.botId.length > 0
    && typeof value.slug === 'string' && value.slug.length > 0
    && typeof value.name === 'string'
    && typeof value.officialUrl === 'string'
    && typeof value.summary === 'string'
    && typeof value.isSummaryMachineTranslated === 'boolean'
    && typeof value.safetyLevel === 'string' && SAFETY_LEVELS.includes(value.safetyLevel as SafetyLevel)
    && (value.rank === null || (Number.isInteger(value.rank) && Number(value.rank) >= 1))
    && typeof value.userInstalled === 'boolean';
}

function isDeveloper(value: unknown): value is MyBotsDeveloperItemDTO {
  if (!isRecord(value)) return false;
  return (value.provider === 'x' || value.provider === 'github')
    && typeof value.handle === 'string' && value.handle.length > 0
    && typeof value.followedAt === 'string' && !Number.isNaN(Date.parse(value.followedAt))
    && Number.isInteger(value.botCount) && Number(value.botCount) >= 0;
}

export function narrowMyBotsResponse(response: MyBotsResponseDTO, view: MyBotsView): MyBotsResponseDTO {
  if (!isRecord(response) || !Array.isArray(response.items)
    || !Number.isInteger(response.total) || Number(response.total) < 0
    || typeof response.hasMore !== 'boolean') {
    throw new Error('Malformed MyBots response');
  }
  if (response.items.length === 0) {
    if (response.total === 0 && response.hasMore) throw new Error('Inconsistent empty MyBots response');
    return response;
  }
  if (view === 'developers') {
    if (!response.items.every(isDeveloper)) throw new Error('Expected MyBots developer items');
    return response as MyBotsDeveloperListResponseDTO;
  }
  if (!response.items.every((item) => isBot(item) && item.source === view)) {
    throw new Error('Expected MyBots Bot items for the selected view');
  }
  return response as MyBotsBotListResponseDTO;
}

export function buildMyBotsViewModel(response: MyBotsResponseDTO, view: MyBotsView): MyBotsViewModel {
  narrowMyBotsResponse(response, view);
  return view === 'developers'
    ? { kind: 'developers', items: (response as MyBotsDeveloperListResponseDTO).items, total: response.total, hasMore: response.hasMore }
    : { kind: 'bots', items: (response as MyBotsBotListResponseDTO).items, total: response.total, hasMore: response.hasMore };
}

function nextHasMore(page: number, visibleItems: number, total: number): boolean {
  return (page - 1) * MY_BOTS_PAGE_SIZE + visibleItems < total;
}

export function removeBotFromPage(
  response: MyBotsBotListResponseDTO,
  botId: string,
  page: number,
): MyBotsBotListResponseDTO {
  if (!response.items.some((item) => item.botId === botId)) return response;
  const items = response.items.filter((item) => item.botId !== botId);
  const total = Math.max(0, response.total - 1);
  return { items, total, hasMore: nextHasMore(page, items.length, total) };
}

export function hideBotOnPage(
  response: MyBotsBotListResponseDTO,
  botId: string,
  page: number,
): MyBotsBotListResponseDTO {
  if (!response.items.some((item) => item.botId === botId)) return response;
  const total = Math.max(0, response.total - 1);
  const visibleItems = response.items.length - 1;
  return { items: response.items, total, hasMore: nextHasMore(page, visibleItems, total) };
}

export function removeDeveloperFromPage(
  response: MyBotsDeveloperListResponseDTO,
  provider: MyBotsDeveloperItemDTO['provider'],
  handle: string,
  page: number,
): MyBotsDeveloperListResponseDTO {
  if (!response.items.some((item) => item.provider === provider && item.handle === handle)) return response;
  const items = response.items.filter((item) => !(item.provider === provider && item.handle === handle));
  const total = Math.max(0, response.total - 1);
  return { items, total, hasMore: nextHasMore(page, items.length, total) };
}
