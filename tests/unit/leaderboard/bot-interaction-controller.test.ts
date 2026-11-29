import { describe, expect, it, vi } from 'vitest';
import { botDetailFixture } from '../../fixtures/bot-detail';
import { PublicApiClientError } from '@/lib/public-api/client';
import {
  BotInteractionController,
  type BotInteractionDependencies,
} from '@/components/public/leaderboard/bot-interaction-controller';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<BotInteractionDependencies> = {}) {
  const detail = botDetailFixture({ rawUpvotes: 7 });
  const getDetail = vi.fn<BotInteractionDependencies['getDetail']>(async () => detail);
  const vote = vi.fn<BotInteractionDependencies['vote']>(async (_slug, payload) => ({
    botId: detail.id,
    active: payload.active,
    rawUpvotes: payload.active ? 8 : 6,
  }));
  const bookmark = vi.fn<BotInteractionDependencies['bookmark']>(async () => ({
    botId: detail.id,
    active: true,
  }));
  const login = vi.fn();
  const dependencies: BotInteractionDependencies = {
    botId: detail.id,
    slug: detail.slug,
    locale: 'en',
    initialUpvoted: false,
    initialBookmarked: false,
    initialRawUpvotes: 7,
    navSource: 'board',
    sessionStatus: 'authenticated',
    getDetail,
    vote,
    bookmark,
    login,
    ...overrides,
  };
  return {
    controller: new BotInteractionController(dependencies),
    detail,
    getDetail: dependencies.getDetail,
    vote: dependencies.vote,
    bookmark: dependencies.bookmark,
    login: dependencies.login,
  };
}

describe('BotInteractionController', () => {
  it('hydrates only personal fields and preserves the public vote count', async () => {
    const { controller, detail, getDetail } = setup();
    getDetail.mockResolvedValue({
      ...detail,
      name: 'Personalized name',
      rawUpvotes: 99,
      userUpvoted: true,
      userBookmarked: true,
    });

    await controller.refreshPersonalization();

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 7,
      personalizationPending: false,
      personalizationError: null,
    });
  });

  it('accepts later public interaction props before a local write', () => {
    const { controller } = setup({ getDetail: undefined });

    controller.syncPublicInteraction({ upvoted: true, bookmarked: true, rawUpvotes: 9 });

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 9,
    });
  });

  it('keeps an authoritative vote when stale public props arrive after success', async () => {
    const { controller, vote } = setup({ getDetail: undefined });
    await controller.vote();

    controller.syncPublicInteraction({ upvoted: false, bookmarked: true, rawUpvotes: 7 });

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 8,
    });
    expect(vote).toHaveBeenCalledTimes(1);
  });

  it('keeps an authoritative bookmark while later vote props hydrate', async () => {
    const { controller, bookmark } = setup({ getDetail: undefined });
    await controller.bookmark();

    controller.syncPublicInteraction({ upvoted: true, bookmarked: false, rawUpvotes: 9 });

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 9,
    });
    expect(bookmark).toHaveBeenCalledTimes(1);
  });

  it('applies public props queued during a vote without replacing the authoritative result', async () => {
    const response = deferred<Awaited<ReturnType<BotInteractionDependencies['vote']>>>();
    const { controller, vote } = setup({ getDetail: undefined });
    vote.mockReturnValue(response.promise);

    const pendingVote = controller.vote();
    controller.syncPublicInteraction({ upvoted: false, bookmarked: true, rawUpvotes: 6 });
    response.resolve({ botId: 'bot-1', active: true, rawUpvotes: 8 });
    await pendingVote;

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 8,
      interactionPending: null,
    });
  });

  it('keeps local interaction state when a later detail refresh is stale', async () => {
    const { controller, detail, getDetail } = setup();
    getDetail.mockResolvedValueOnce(detail);
    await controller.refreshPersonalization();
    await controller.vote();
    await controller.bookmark();
    getDetail.mockResolvedValueOnce({ ...detail, userUpvoted: false, userBookmarked: false });

    await controller.refreshPersonalization();

    expect(controller.getSnapshot()).toMatchObject({
      upvoted: true,
      bookmarked: true,
      rawUpvotes: 8,
    });
  });

  it('retains an authoritative vote through controller reactivation', async () => {
    const { controller } = setup({ getDetail: undefined });
    await controller.vote();

    controller.dispose();
    controller.activate();

    expect(controller.getSnapshot()).toMatchObject({ upvoted: true, rawUpvotes: 8 });
  });

  it('blocks the first write until personalized state resolves', async () => {
    const personalized = deferred<Awaited<ReturnType<NonNullable<BotInteractionDependencies['getDetail']>>>>();
    const { controller, detail, getDetail, vote } = setup();
    getDetail.mockReturnValue(personalized.promise);

    const hydration = controller.refreshPersonalization();
    await controller.vote();
    expect(vote).not.toHaveBeenCalled();

    personalized.resolve({ ...detail, userUpvoted: true, userBookmarked: true });
    await hydration;
    await controller.vote();

    expect(vote).toHaveBeenCalledWith(
      detail.slug,
      { active: false, navSource: 'board' },
      expect.any(AbortSignal),
    );
    expect(controller.getSnapshot()).toMatchObject({ upvoted: false, rawUpvotes: 6 });
  });

  it('keeps writes blocked after hydration failure and retries successfully', async () => {
    const { controller, detail, getDetail, vote } = setup();
    getDetail.mockRejectedValueOnce(new PublicApiClientError('service_unavailable', 503));
    getDetail.mockResolvedValueOnce({ ...detail, userUpvoted: true });

    await controller.refreshPersonalization();
    await controller.vote();
    expect(controller.getSnapshot().personalizationError).toBe('service_unavailable');
    expect(vote).not.toHaveBeenCalled();

    await controller.refreshPersonalization();
    expect(controller.getSnapshot().personalizationError).toBeNull();
    await controller.vote();
    expect(vote).toHaveBeenCalledTimes(1);
  });

  it('ignores a later hydration response after a successful write', async () => {
    const stale = deferred<Awaited<ReturnType<NonNullable<BotInteractionDependencies['getDetail']>>>>();
    const { controller, detail, getDetail } = setup();
    getDetail.mockResolvedValueOnce(detail);
    await controller.refreshPersonalization();
    getDetail.mockReturnValueOnce(stale.promise);

    const hydration = controller.refreshPersonalization();
    await controller.vote();
    stale.resolve({ ...detail, userUpvoted: false, rawUpvotes: 99 });
    await hydration;

    expect(controller.getSnapshot()).toMatchObject({ upvoted: true, rawUpvotes: 8 });
  });

  it('invalidates pending writes when the identity-scoped controller is disposed', async () => {
    const response = deferred<Awaited<ReturnType<BotInteractionDependencies['vote']>>>();
    const { controller, vote } = setup({ getDetail: undefined });
    vote.mockReturnValue(response.promise);
    const listener = vi.fn();
    controller.subscribe(listener);

    const pending = controller.vote();
    const beforeDispose = controller.getSnapshot();
    controller.dispose();
    const callsAtDispose = listener.mock.calls.length;
    response.resolve({ botId: 'bot-1', active: true, rawUpvotes: 42 });
    await pending;

    expect(listener).toHaveBeenCalledTimes(callsAtDispose);
    expect(controller.getSnapshot()).toBe(beforeDispose);
  });

  it('opens login for anonymous interactions without calling APIs', async () => {
    const { controller, vote, bookmark, login } = setup({
      sessionStatus: 'unauthenticated',
      getDetail: undefined,
    });

    await controller.vote();
    await controller.bookmark();

    expect(login).toHaveBeenCalledTimes(2);
    expect(vote).not.toHaveBeenCalled();
    expect(bookmark).not.toHaveBeenCalled();
  });

  it('rolls back a failed bookmark and exposes a retryable interaction error', async () => {
    const { controller, bookmark } = setup({ getDetail: undefined });
    bookmark.mockRejectedValueOnce(new PublicApiClientError('rate_limited', 429));

    await controller.bookmark();

    expect(controller.getSnapshot()).toMatchObject({
      bookmarked: false,
      bookmarkPending: false,
      interactionError: 'rate_limited',
    });
  });
});
