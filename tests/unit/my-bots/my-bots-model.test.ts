import { describe, expect, it } from 'vitest';
import type {
  MyBotsBotItemDTO,
  MyBotsBotListResponseDTO,
  MyBotsDeveloperItemDTO,
  MyBotsDeveloperListResponseDTO,
  MyBotsResponseDTO,
} from '@/types/api-contract';
import {
  buildMyBotsViewModel,
  hideBotOnPage,
  narrowMyBotsResponse,
  removeBotFromPage,
  removeDeveloperFromPage,
} from '@/components/public/my-bots/my-bots-model';

function bot(source: MyBotsBotItemDTO['source'], botId = 'bot-1'): MyBotsBotItemDTO {
  return {
    source, botId, slug: botId, name: `Bot ${botId}`, officialUrl: `https://x.ai/bot/${botId}`,
    summary: 'Real summary', isSummaryMachineTranslated: false, safetyLevel: 'green',
    rank: 4, userInstalled: source === 'installed',
  };
}

function developer(handle = 'author', provider: MyBotsDeveloperItemDTO['provider'] = 'x'): MyBotsDeveloperItemDTO {
  return { provider, handle, followedAt: '2026-11-01T00:00:00.000Z', botCount: 3 };
}

function bots(items: MyBotsBotItemDTO[], total = items.length, hasMore = false): MyBotsBotListResponseDTO {
  return { items, total, hasMore };
}

function developers(items: MyBotsDeveloperItemDTO[], total = items.length, hasMore = false): MyBotsDeveloperListResponseDTO {
  return { items, total, hasMore };
}

describe('MyBots response narrowing and view models', () => {
  it.each(['created', 'installed', 'bookmarked'] as const)('narrows %s by every item source, not array position', (view) => {
    const response = bots([bot(view, 'first'), bot(view, 'second')], 22, true);
    expect(narrowMyBotsResponse(response, view)).toBe(response);
    expect(buildMyBotsViewModel(response, view)).toEqual({
      kind: 'bots', items: response.items, total: 22, hasMore: true,
    });
  });

  it('narrows developers by provider shape and preserves the real fields', () => {
    const response = developers([developer(), developer('octo', 'github')], 2);
    expect(narrowMyBotsResponse(response, 'developers')).toBe(response);
    expect(buildMyBotsViewModel(response, 'developers')).toEqual({
      kind: 'developers', items: response.items, total: 2, hasMore: false,
    });
  });

  it('uses the requested view only to disambiguate a genuinely empty response', () => {
    const empty: MyBotsResponseDTO = { items: [], total: 0, hasMore: false };
    expect(buildMyBotsViewModel(empty, 'developers')).toMatchObject({ kind: 'developers', items: [], total: 0 });
    expect(buildMyBotsViewModel(empty, 'created')).toMatchObject({ kind: 'bots', items: [], total: 0 });
  });

  it('keeps an optimistic empty page with a positive remaining total renderable', () => {
    const response = developers([developer('octo_author', 'github')], 2);
    const updated = removeDeveloperFromPage(response, 'github', 'octo_author', 1);
    expect(updated).toEqual({ items: [], total: 1, hasMore: true });
    expect(buildMyBotsViewModel(updated, 'developers')).toEqual({
      kind: 'developers', items: [], total: 1, hasMore: true,
    });
  });

  it('rejects mixed shapes, another view, and malformed items instead of rendering them', () => {
    const mixed = { items: [bot('created'), developer()], total: 2, hasMore: false } as unknown as MyBotsResponseDTO;
    expect(() => narrowMyBotsResponse(mixed, 'created')).toThrow();
    expect(() => narrowMyBotsResponse(bots([bot('installed')]), 'created')).toThrow();
    expect(() => narrowMyBotsResponse(developers([developer()]), 'created')).toThrow();
    expect(() => narrowMyBotsResponse({ items: [{}], total: 1, hasMore: false } as unknown as MyBotsResponseDTO, 'installed')).toThrow();
  });
});

describe('MyBots optimistic page transformations', () => {
  it('removes a Bot, decrements total, and recomputes hasMore for the current offset', () => {
    const response = bots([bot('bookmarked', 'one'), bot('bookmarked', 'two')], 22, true);
    expect(removeBotFromPage(response, 'one', 2)).toEqual({
      items: [bot('bookmarked', 'two')], total: 21, hasMore: false,
    });
    expect(removeBotFromPage(response, 'missing', 2)).toBe(response);
  });

  it('keeps a removing installed card mounted for rollback while updating visible totals', () => {
    const response = bots([bot('installed', 'one'), bot('installed', 'two')], 21, true);
    expect(hideBotOnPage(response, 'one', 1)).toEqual({
      items: response.items, total: 20, hasMore: true,
    });
    expect(hideBotOnPage(response, 'one', 2)).toEqual({
      items: response.items, total: 20, hasMore: false,
    });
  });

  it('removes a developer without changing provider or handle identity', () => {
    const response = developers([developer('one'), developer('two', 'github')], 3, true);
    expect(removeDeveloperFromPage(response, 'x', 'one', 1)).toEqual({
      items: [developer('two', 'github')], total: 2, hasMore: true,
    });
    expect(removeDeveloperFromPage(response, 'github', 'one', 1)).toBe(response);
  });

  it('never produces a negative total', () => {
    expect(removeBotFromPage(bots([bot('created')], 0), 'bot-1', 1).total).toBe(0);
  });
});
