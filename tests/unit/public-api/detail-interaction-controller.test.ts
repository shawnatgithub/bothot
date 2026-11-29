import { describe, expect, it, vi } from 'vitest';
import { botDetailFixture } from '../../fixtures/bot-detail';
import { PublicApiClientError } from '@/lib/public-api/client';
import {
  DetailInteractionController,
  type DetailControllerDependencies,
} from '@/components/public/bot-detail/detail-interaction-controller';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<DetailControllerDependencies> = {}) {
  const initialDetail = botDetailFixture({ rawUpvotes: 7 });
  const getDetail = vi.fn<DetailControllerDependencies['getDetail']>(async () => initialDetail);
  const vote = vi.fn<DetailControllerDependencies['vote']>(async () => ({
    botId: initialDetail.id,
    active: true,
    rawUpvotes: 8,
  }));
  const bookmark = vi.fn<DetailControllerDependencies['bookmark']>(async () => ({
    botId: initialDetail.id,
    active: true,
  }));
  const login = vi.fn();
  const onPublicVoteCount = vi.fn();
  const dependencies: DetailControllerDependencies = {
    initialDetail,
    locale: 'en',
    slug: initialDetail.slug,
    sessionStatus: 'authenticated',
    getDetail,
    vote,
    bookmark,
    login,
    onPublicVoteCount,
    ...overrides,
  };
  return {
    controller: new DetailInteractionController(dependencies),
    initialDetail,
    getDetail: dependencies.getDetail,
    vote: dependencies.vote,
    bookmark: dependencies.bookmark,
    login: dependencies.login,
    onPublicVoteCount: dependencies.onPublicVoteCount,
  };
}

describe('DetailInteractionController', () => {
  it('merges only personal fields during authenticated hydration', async () => {
    const { controller, initialDetail, getDetail } = setup();
    getDetail.mockResolvedValue({
      ...initialDetail,
      name: 'Private personalized name',
      summary: 'private personalized summary',
      rawUpvotes: 99,
      rankings: { allTime: 1, new: 1, trending: 1, bestHistoricalRank: 1 },
      userUpvoted: true,
      userBookmarked: true,
    });

    await controller.refreshPersonalization();

    expect(controller.getSnapshot().detail).toEqual({
      ...initialDetail,
      userUpvoted: true,
      userBookmarked: true,
    });
  });

  it('opens login for anonymous vote and bookmark without calling write APIs', async () => {
    const { controller, vote, bookmark, login } = setup({ sessionStatus: 'unauthenticated' });

    await controller.vote();
    await controller.bookmark();

    expect(login).toHaveBeenCalledTimes(2);
    expect(vote).not.toHaveBeenCalled();
    expect(bookmark).not.toHaveBeenCalled();
  });

  it('rolls back an optimistic vote after a localized rate-limit failure', async () => {
    const response = deferred<Awaited<ReturnType<DetailControllerDependencies['vote']>>>();
    const { controller, vote } = setup();
    vote.mockReturnValue(response.promise);

    const pending = controller.vote();
    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: true, rawUpvotes: 8 });
    expect(controller.getSnapshot().votePending).toBe(true);
    response.reject(new PublicApiClientError('rate_limited', 429));
    await pending;

    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: false, rawUpvotes: 7 });
    expect(controller.getSnapshot().interactionError).toBe('rate_limited');
    expect(controller.getSnapshot().votePending).toBe(false);
  });

  it('ignores personalization that started before a successful vote', async () => {
    const personalized = deferred<Awaited<ReturnType<DetailControllerDependencies['getDetail']>>>();
    const { controller, initialDetail, getDetail, vote } = setup();
    getDetail.mockReturnValue(personalized.promise);
    vote.mockResolvedValue({ botId: initialDetail.id, active: true, rawUpvotes: 42 });

    const hydration = controller.refreshPersonalization();
    await controller.vote();
    personalized.resolve({ ...initialDetail, userUpvoted: false, rawUpvotes: 99 });
    await hydration;

    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: true, rawUpvotes: 42 });
  });

  it('publishes the authoritative public count for a later identity remount', async () => {
    const { controller, initialDetail, vote, onPublicVoteCount } = setup();
    vote.mockResolvedValue({ botId: initialDetail.id, active: true, rawUpvotes: 42 });

    await controller.vote();
    expect(onPublicVoteCount).toHaveBeenCalledWith(42);

    const next = setup({
      initialDetail: { ...initialDetail, rawUpvotes: 42 },
      getDetail: vi.fn(async () => ({ ...initialDetail, rawUpvotes: 99, userUpvoted: true })),
    });
    await next.controller.refreshPersonalization();
    expect(next.controller.getSnapshot().detail.rawUpvotes).toBe(42);
    expect(next.getDetail).toHaveBeenCalledTimes(1);
  });

  it('treats any 401 response as authentication expiry', async () => {
    const { controller, vote, login } = setup();
    vote.mockRejectedValue(new PublicApiClientError('internal_error', 401));

    await controller.vote();

    expect(login).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: false, rawUpvotes: 7 });
  });

  it('preserves SSR data after personalization failure and retries successfully', async () => {
    const { controller, initialDetail, getDetail } = setup();
    getDetail.mockRejectedValueOnce(new PublicApiClientError('service_unavailable', 503));
    getDetail.mockResolvedValueOnce({ ...initialDetail, userUpvoted: true, userBookmarked: true });

    await controller.refreshPersonalization();
    expect(controller.getSnapshot().detail).toEqual(initialDetail);
    expect(controller.getSnapshot().personalizationError).toBe('service_unavailable');

    await controller.refreshPersonalization();
    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: true, userBookmarked: true });
    expect(controller.getSnapshot().personalizationError).toBeNull();
  });

  it('uses the authoritative bookmark response even when it differs from the target', async () => {
    const { controller, initialDetail, bookmark } = setup();
    bookmark.mockResolvedValue({ botId: initialDetail.id, active: false });

    await controller.bookmark();

    expect(controller.getSnapshot().detail.userBookmarked).toBe(false);
    expect(controller.getSnapshot().bookmarkPending).toBe(false);
  });

  it('blocks archived writes and hides no state by inventing a response', async () => {
    const { controller, vote, bookmark } = setup({
      initialDetail: botDetailFixture({ status: 'archived', archivedAt: '2026-11-20T00:00:00.000Z' }),
    });

    await controller.vote();
    await controller.bookmark();

    expect(vote).not.toHaveBeenCalled();
    expect(bookmark).not.toHaveBeenCalled();
    expect(controller.getSnapshot().interactionError).toBeNull();
  });

  it('invalidates a pending write when the identity-scoped controller is disposed', async () => {
    const response = deferred<Awaited<ReturnType<DetailControllerDependencies['vote']>>>();
    const { controller, initialDetail, vote, onPublicVoteCount } = setup();
    vote.mockReturnValue(response.promise);

    const pending = controller.vote();
    controller.dispose();
    response.resolve({ botId: initialDetail.id, active: true, rawUpvotes: 42 });
    await pending;

    expect(onPublicVoteCount).not.toHaveBeenCalled();
  });

  it('starts fresh hydration after React reactivates a disposed effect', async () => {
    const stale = deferred<Awaited<ReturnType<DetailControllerDependencies['getDetail']>>>();
    const { controller, initialDetail, getDetail } = setup();
    getDetail.mockReturnValueOnce(stale.promise);

    const staleHydration = controller.refreshPersonalization();
    controller.dispose();
    controller.activate();
    getDetail.mockResolvedValueOnce({ ...initialDetail, userUpvoted: true });
    await controller.refreshPersonalization();

    stale.resolve({ ...initialDetail, userUpvoted: false });
    await staleHydration;

    expect(controller.getSnapshot().detail).toMatchObject({ userUpvoted: true });
  });
});
