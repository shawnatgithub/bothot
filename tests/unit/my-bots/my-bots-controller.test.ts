import { describe, expect, it, vi } from 'vitest';
import type {
  BookmarkResponseDTO,
  DeveloperFollowResponseDTO,
  MyBotsBotItemDTO,
  MyBotsDeveloperListResponseDTO,
  MyBotsResponseDTO,
} from '@/types/api-contract';
import { PublicApiClientError } from '@/lib/public-api/client';
import {
  MyBotsController,
  type MyBotsControllerDependencies,
} from '@/components/public/my-bots/my-bots-controller';
import type { InstallationActionEvent } from '@/components/public/installation-controller';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function bot(source: MyBotsBotItemDTO['source'], botId = 'bot-1'): MyBotsBotItemDTO {
  return {
    source, botId, slug: botId, name: `Bot ${botId}`, officialUrl: `https://x.ai/bot/${botId}`,
    summary: 'Real summary', isSummaryMachineTranslated: false, safetyLevel: 'green',
    rank: 4, userInstalled: source === 'installed',
  };
}

function botResponse(source: MyBotsBotItemDTO['source'] = 'installed', count = 1, total = count): MyBotsResponseDTO {
  return {
    items: Array.from({ length: count }, (_, index) => bot(source, `bot-${index + 1}`)),
    total,
    hasMore: total > count,
  };
}

const developerResponse: MyBotsDeveloperListResponseDTO = {
  items: [{ provider: 'github', handle: 'octo_author', followedAt: '2026-11-01T00:00:00.000Z', botCount: 5 }],
  total: 1,
  hasMore: false,
};

function setup(initialQuery: { view: 'created' | 'installed' | 'bookmarked' | 'developers'; page: number } = { view: 'installed', page: 1 }) {
  const fetchMyBots = vi.fn<MyBotsControllerDependencies['fetchMyBots']>();
  const bookmarkBot = vi.fn<MyBotsControllerDependencies['bookmarkBot']>();
  const setDeveloperFollow = vi.fn<MyBotsControllerDependencies['setDeveloperFollow']>();
  const login = vi.fn();
  const dependencies: MyBotsControllerDependencies = {
    locale: 'en', query: initialQuery, fetchMyBots, bookmarkBot, setDeveloperFollow, login,
  };
  return { controller: new MyBotsController(dependencies), fetchMyBots, bookmarkBot, setDeveloperFollow, login };
}

async function authenticate(controller: MyBotsController, userId = 'user-1') {
  controller.configureSession('authenticated', userId);
  await vi.waitFor(() => expect(controller.getSnapshot().pending).toBe(false));
}

describe('MyBotsController session and list identity', () => {
  it('sends no private request while loading or anonymous, then fetches only the authenticated view', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValue(botResponse());
    controller.configureSession('loading', null);
    controller.configureSession('unauthenticated', null);
    expect(fetchMyBots).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ sessionStatus: 'unauthenticated', data: null, pending: false });

    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    expect(fetchMyBots).toHaveBeenCalledWith({
      view: 'installed', locale: 'en', page: 1, pageSize: 20,
    }, expect.any(AbortSignal));
  });

  it('fails closed when an authenticated session has no user id', () => {
    const { controller, fetchMyBots } = setup();
    controller.configureSession('authenticated', null);
    expect(fetchMyBots).not.toHaveBeenCalled();
    expect(controller.getSnapshot().sessionStatus).toBe('loading');
  });

  it('aborts and ignores a superseded view response even if the fetch ignores AbortSignal', async () => {
    const { controller, fetchMyBots } = setup();
    const stale = deferred<MyBotsResponseDTO>();
    fetchMyBots.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(botResponse('created'));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(fetchMyBots).toHaveBeenCalledTimes(1));
    controller.setQuery({ view: 'created', page: 1 });
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    expect(controller.getSnapshot().data).toEqual(botResponse('created'));

    stale.resolve(botResponse('installed'));
    await stale.promise;
    await Promise.resolve();
    expect(controller.getSnapshot().data).toEqual(botResponse('created'));
    expect(controller.getSnapshot().query).toEqual({ view: 'created', page: 1 });
  });

  it('rejects superseded page and locale responses by request identity', async () => {
    const { controller, fetchMyBots } = setup();
    const page = deferred<MyBotsResponseDTO>();
    const locale = deferred<MyBotsResponseDTO>();
    fetchMyBots.mockReturnValueOnce(page.promise).mockReturnValueOnce(locale.promise).mockResolvedValueOnce(botResponse('installed', 1, 21));
    controller.configureSession('authenticated', 'user-1');
    controller.setQuery({ view: 'installed', page: 2 });
    controller.setLocale('zh');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    page.resolve(botResponse('installed', 1, 21));
    locale.resolve(botResponse('installed', 2, 40));
    await Promise.all([page.promise, locale.promise]);
    await Promise.resolve();
    expect(controller.getSnapshot().data).toEqual(botResponse('installed', 1, 21));
    expect(fetchMyBots).toHaveBeenLastCalledWith({
      view: 'installed', locale: 'zh', page: 2, pageSize: 20,
    }, expect.any(AbortSignal));
  });

  it('clears old account data, aborts work, and ignores the previous account response', async () => {
    const { controller, fetchMyBots } = setup();
    const first = deferred<MyBotsResponseDTO>();
    const second = deferred<MyBotsResponseDTO>();
    fetchMyBots.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    controller.configureSession('authenticated', 'user-1');
    const firstSignal = fetchMyBots.mock.calls[0][1];
    controller.configureSession('authenticated', 'user-2');
    expect(firstSignal?.aborted).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ data: null, identity: 'user:user-2', pending: true });
    second.resolve(botResponse('installed'));
    await vi.waitFor(() => expect(controller.getSnapshot().pending).toBe(false));
    first.resolve(botResponse('installed'));
    await first.promise;
    expect(controller.getSnapshot().identity).toBe('user:user-2');
    expect(controller.getSnapshot().data).toEqual(botResponse('installed'));
  });

  it('clears confirmed data on sign-out and does not fetch anonymously', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValue(botResponse());
    await authenticate(controller);
    expect(controller.getSnapshot().data).not.toBeNull();
    controller.configureSession('unauthenticated', null);
    expect(controller.getSnapshot()).toMatchObject({ data: null, identity: 'anonymous', pending: false });
    expect(fetchMyBots).toHaveBeenCalledTimes(1);
  });

  it('keeps list errors sanitized, shows no fabricated zero total, and retries', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockRejectedValueOnce(new Error('PRIVATE SERVICE DETAIL')).mockResolvedValueOnce(botResponse());
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().error).toBe('network'));
    expect(controller.getSnapshot().data).toBeNull();
    controller.retry();
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    expect(controller.getSnapshot().error).toBeNull();
  });

  it('opens login on a list 401 without inventing data', async () => {
    const { controller, fetchMyBots, login } = setup();
    fetchMyBots.mockRejectedValue(new PublicApiClientError('unauthenticated', 401));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().error).toBe('unauthenticated'));
    expect(login).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().data).toBeNull();
  });

  it('rejects a response whose item shape belongs to another view', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValue(developerResponse);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().error).toBe('internal_error'));
    expect(controller.getSnapshot().data).toBeNull();
  });
});

describe('MyBotsController bookmark and developer actions', () => {
  it('optimistically removes a bookmark, sends active false once, and updates totals', async () => {
    const { controller, fetchMyBots, bookmarkBot } = setup({ view: 'bookmarked', page: 2 });
    const pending = deferred<BookmarkResponseDTO>();
    fetchMyBots.mockResolvedValue(botResponse('bookmarked', 1, 21));
    bookmarkBot.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    const action = controller.removeBookmark('bot-1');
    expect(bookmarkBot).toHaveBeenCalledWith('bot-1', { active: false });
    expect(controller.getSnapshot().data).toEqual({ items: [], total: 20, hasMore: false });
    expect(controller.getSnapshot().actionPendingKey).toBe('bookmark:bot-1');
    await controller.removeBookmark('bot-1');
    expect(bookmarkBot).toHaveBeenCalledTimes(1);

    pending.resolve({ botId: 'bot-1', active: false });
    await action;
    expect(controller.getSnapshot()).toMatchObject({ actionPendingKey: null, actionError: null });
  });

  it('restores the original bookmark position and totals after failure', async () => {
    const { controller, fetchMyBots, bookmarkBot } = setup({ view: 'bookmarked', page: 1 });
    const original = botResponse('bookmarked', 2, 22);
    fetchMyBots.mockResolvedValue(original);
    bookmarkBot.mockRejectedValue(new PublicApiClientError('internal_error', 500));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    await controller.removeBookmark('bot-1');
    expect(controller.getSnapshot().data).toEqual(original);
    expect(controller.getSnapshot().actionError).toBe('internal_error');
  });

  it('opens login on bookmark 401 and leaves confirmed data unchanged', async () => {
    const { controller, fetchMyBots, bookmarkBot, login } = setup({ view: 'bookmarked', page: 1 });
    const original = botResponse('bookmarked');
    fetchMyBots.mockResolvedValue(original);
    bookmarkBot.mockRejectedValue(new PublicApiClientError('unauthenticated', 401));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    await controller.removeBookmark('bot-1');
    expect(login).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().data).toEqual(original);
  });

  it('ignores a stale bookmark response after the view changes', async () => {
    const { controller, fetchMyBots, bookmarkBot } = setup({ view: 'bookmarked', page: 1 });
    const pending = deferred<BookmarkResponseDTO>();
    fetchMyBots.mockResolvedValueOnce(botResponse('bookmarked')).mockResolvedValueOnce(botResponse('created'));
    bookmarkBot.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    const action = controller.removeBookmark('bot-1');
    controller.setQuery({ view: 'created', page: 1 });
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    pending.resolve({ botId: 'bot-1', active: false });
    await action;
    expect(controller.getSnapshot().data).toEqual(botResponse('created'));
    expect(controller.getSnapshot().actionPendingKey).toBeNull();
  });

  it('unfollows with exact normalized provider/handle and optimistically updates totals', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    const pending = deferred<DeveloperFollowResponseDTO>();
    fetchMyBots.mockResolvedValue(developerResponse);
    setDeveloperFollow.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    const action = controller.unfollowDeveloper('github', 'octo_author');
    expect(setDeveloperFollow).toHaveBeenCalledWith({
      provider: 'github', handle: 'octo_author', active: false,
    }, expect.any(AbortSignal));
    expect(controller.getSnapshot().data).toEqual({ items: [], total: 0, hasMore: false });
    await controller.unfollowDeveloper('github', 'octo_author');
    expect(setDeveloperFollow).toHaveBeenCalledTimes(1);
    pending.resolve({ provider: 'github', handle: 'octo_author', active: false });
    await action;
  });

  it('follows a normalized public handle and reloads the confirmed developer list', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    const refreshed: MyBotsResponseDTO = {
      items: [
        { provider: 'github', handle: 'octo_author', followedAt: '2026-11-01T00:00:00.000Z', botCount: 5 },
        { provider: 'x', handle: 'new_dev', followedAt: '2026-11-02T00:00:00.000Z', botCount: 0 },
      ],
      total: 2,
      hasMore: false,
    };
    fetchMyBots.mockResolvedValueOnce(developerResponse).mockResolvedValueOnce(refreshed);
    setDeveloperFollow.mockResolvedValue({ provider: 'x', handle: 'new_dev', active: true });
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    await expect(controller.followDeveloper('x', ' @New_Dev ')).resolves.toBe(true);
    expect(setDeveloperFollow).toHaveBeenCalledWith({
      provider: 'x', handle: 'new_dev', active: true,
    }, expect.any(AbortSignal));
    expect(fetchMyBots).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({ data: refreshed, pending: false, actionPendingKey: null });
  });

  it('prevents duplicate follows while the first write is pending', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    const pending = deferred<DeveloperFollowResponseDTO>();
    fetchMyBots.mockResolvedValue(developerResponse);
    setDeveloperFollow.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    const action = controller.followDeveloper('github', 'new-dev');
    await expect(controller.followDeveloper('github', 'new-dev')).resolves.toBe(false);
    expect(setDeveloperFollow).toHaveBeenCalledTimes(1);
    pending.resolve({ provider: 'github', handle: 'new-dev', active: true });
    await expect(action).resolves.toBe(true);
  });

  it('rejects an invalid follow locally without changing confirmed data', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    fetchMyBots.mockResolvedValue(developerResponse);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    await expect(controller.followDeveloper('github', 'bad handle')).resolves.toBe(false);
    expect(setDeveloperFollow).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ data: developerResponse, actionError: 'invalid_request' });
  });

  it('preserves confirmed data on follow failure and opens login on 401', async () => {
    const { controller, fetchMyBots, setDeveloperFollow, login } = setup({ view: 'developers', page: 1 });
    fetchMyBots.mockResolvedValue(developerResponse);
    setDeveloperFollow
      .mockRejectedValueOnce(new PublicApiClientError('internal_error', 500))
      .mockRejectedValueOnce(new PublicApiClientError('unauthenticated', 401));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    await expect(controller.followDeveloper('github', 'new-dev')).resolves.toBe(false);
    expect(controller.getSnapshot()).toMatchObject({ data: developerResponse, actionError: 'internal_error' });
    await expect(controller.followDeveloper('github', 'new-dev')).resolves.toBe(false);
    expect(login).toHaveBeenCalledOnce();
    expect(controller.getSnapshot()).toMatchObject({ data: developerResponse, actionError: 'unauthenticated' });
  });

  it('ignores a stale follow success after the authenticated account changes', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    const pending = deferred<DeveloperFollowResponseDTO>();
    fetchMyBots.mockResolvedValue(developerResponse);
    setDeveloperFollow.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    const action = controller.followDeveloper('github', 'new-dev');

    controller.configureSession('authenticated', 'user-2');
    await vi.waitFor(() => expect(controller.getSnapshot().pending).toBe(false));
    pending.resolve({ provider: 'github', handle: 'new-dev', active: true });
    await action;
    expect(controller.getSnapshot().identity).toBe('user:user-2');
    expect(controller.getSnapshot().data).toEqual(developerResponse);
    expect(fetchMyBots).toHaveBeenCalledTimes(2);
  });

  it('returns to page one after following from a later developer page', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 2 });
    fetchMyBots.mockResolvedValueOnce({ ...developerResponse, total: 21, hasMore: true })
      .mockResolvedValueOnce({ ...developerResponse, total: 22, hasMore: true });
    setDeveloperFollow.mockResolvedValue({ provider: 'github', handle: 'new-dev', active: true });
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());

    await expect(controller.followDeveloper('github', 'new-dev')).resolves.toBe(true);
    expect(controller.getSnapshot().query).toEqual({ view: 'developers', page: 1 });
    expect(fetchMyBots).toHaveBeenLastCalledWith({
      view: 'developers', locale: 'en', page: 1, pageSize: 20,
    }, expect.any(AbortSignal));
  });

  it('rolls back an unfollow failure and ignores a stale account response', async () => {
    const { controller, fetchMyBots, setDeveloperFollow } = setup({ view: 'developers', page: 1 });
    const pending = deferred<DeveloperFollowResponseDTO>();
    fetchMyBots.mockResolvedValueOnce(developerResponse).mockResolvedValueOnce(developerResponse);
    setDeveloperFollow.mockReturnValue(pending.promise);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    const action = controller.unfollowDeveloper('github', 'octo_author');
    controller.configureSession('authenticated', 'user-2');
    await vi.waitFor(() => expect(controller.getSnapshot().pending).toBe(false));
    pending.resolve({ provider: 'github', handle: 'octo_author', active: false });
    await action;
    expect(controller.getSnapshot().data).toEqual(developerResponse);
    expect(controller.getSnapshot().identity).toBe('user:user-2');
  });
});

describe('MyBotsController shared installation lifecycle', () => {
  it('hides an installed Remove optimistically, then commits removal and totals', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValue(botResponse('installed', 2, 3));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    expect(controller.getSnapshot().removingBotIds).toEqual(['bot-1']);
    expect(controller.getSnapshot().data).toMatchObject({ total: 2, hasMore: true });
    controller.handleInstallationAction('bot-1', { phase: 'success', active: false });
    expect(controller.getSnapshot().removingBotIds).toEqual([]);
    expect(controller.getSnapshot().data).toMatchObject({
      items: [bot('installed', 'bot-2')], total: 2, hasMore: true,
    });
  });

  it('restores the original installed position and state on failure or authoritative active true', async () => {
    const { controller, fetchMyBots } = setup();
    const original = botResponse('installed', 2, 2);
    fetchMyBots.mockResolvedValue(original);
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    controller.handleInstallationAction('bot-1', { phase: 'failure', active: false, error: 'network' });
    expect(controller.getSnapshot().data).toBe(original);
    expect(controller.getSnapshot().removingBotIds).toEqual([]);

    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    controller.handleInstallationAction('bot-1', { phase: 'success', active: true });
    expect(controller.getSnapshot().data).toBe(original);
  });

  it('moves to the previous page only after the last installed item is removed successfully', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValueOnce(botResponse('installed', 1, 21))
      .mockResolvedValueOnce(botResponse('installed', 1, 21))
      .mockResolvedValueOnce(botResponse('installed', 2, 20));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.setQuery({ view: 'installed', page: 2 });
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    expect(controller.getSnapshot().query.page).toBe(2);
    controller.handleInstallationAction('bot-1', { phase: 'success', active: false });
    expect(controller.getSnapshot().query.page).toBe(1);
    await vi.waitFor(() => expect(controller.getSnapshot().data).toEqual(botResponse('installed', 2, 20)));
  });

  it('does not retreat after failed removal of the last item', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValue(botResponse('installed', 1, 21));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.setQuery({ view: 'installed', page: 2 });
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    controller.handleInstallationAction('bot-1', { phase: 'failure', active: false, error: 'internal_error' });
    expect(controller.getSnapshot().query.page).toBe(2);
    expect(fetchMyBots).toHaveBeenCalledTimes(2);
  });

  it('updates created/bookmarked installation state in place and prevents duplicate lifecycle actions', async () => {
    const { controller, fetchMyBots } = setup({ view: 'created', page: 1 });
    fetchMyBots.mockResolvedValue(botResponse('created'));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: true });
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: true });
    expect(controller.getSnapshot().actionPendingKey).toBe('installation:bot-1');
    controller.handleInstallationAction('bot-1', { phase: 'success', active: true });
    expect(controller.getSnapshot().data).toMatchObject({ items: [{ ...bot('created'), userInstalled: true }] });
    expect(controller.getSnapshot().actionPendingKey).toBeNull();
  });

  it('ignores stale installation lifecycle callbacks after navigation', async () => {
    const { controller, fetchMyBots } = setup();
    fetchMyBots.mockResolvedValueOnce(botResponse('installed')).mockResolvedValueOnce(botResponse('created'));
    controller.configureSession('authenticated', 'user-1');
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    controller.handleInstallationAction('bot-1', { phase: 'optimistic', active: false });
    controller.setQuery({ view: 'created', page: 1 });
    await vi.waitFor(() => expect(controller.getSnapshot().data).not.toBeNull());
    const stale: InstallationActionEvent = { phase: 'success', active: false };
    controller.handleInstallationAction('bot-1', stale);
    expect(controller.getSnapshot().data).toEqual(botResponse('created'));
  });

  it('treats a malformed installation result as a no-op rather than removing another Bot', () => {
    const { controller } = setup();
    controller.handleInstallationAction('missing', { phase: 'success', active: false });
    expect(controller.getSnapshot().data).toBeNull();
    expect(controller.getSnapshot().actionPendingKey).toBeNull();
  });
});
