import { describe, expect, it, vi } from 'vitest';
import { PublicApiClientError } from '@/lib/public-api/client';
import {
  InstallationController,
  type InstallationControllerDependencies,
  type InstallationSessionStatus,
} from '@/components/public/installation-controller';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<InstallationControllerDependencies> = {}) {
  const write = vi.fn<InstallationControllerDependencies['write']>(async (_slug, payload) => ({
    botId: 'bot-1',
    active: payload.active,
  }));
  const login = vi.fn();
  const dependencies: InstallationControllerDependencies = {
    slug: 'bot-1',
    botId: 'bot-1',
    initialInstalled: false,
    sessionStatus: 'authenticated',
    stateKnown: true,
    disabled: false,
    write,
    login,
    ...overrides,
  };
  return {
    controller: new InstallationController(dependencies),
    write,
    login,
  };
}

describe('InstallationController', () => {
  it('optimistically adds with the required payload and reconciles the server result', async () => {
    const response = deferred<{ botId: string; active: boolean }>();
    const { controller, write } = setup();
    write.mockReturnValue(response.promise);

    const pending = controller.toggle();
    expect(write).toHaveBeenCalledWith('bot-1', { active: true }, expect.any(AbortSignal));
    expect(controller.getSnapshot()).toMatchObject({ installed: true, pending: true, error: null });

    response.resolve({ botId: 'bot-1', active: true });
    await pending;
    expect(controller.getSnapshot()).toMatchObject({ installed: true, pending: false, error: null });
  });

  it('uses an authoritative Remove response even when it differs from the optimistic state', async () => {
    const { controller, write } = setup({ initialInstalled: true });
    write.mockResolvedValue({ botId: 'bot-1', active: true });

    await controller.toggle();

    expect(write).toHaveBeenCalledWith('bot-1', { active: false }, expect.any(AbortSignal));
    expect(controller.getSnapshot()).toMatchObject({ installed: true, pending: false });
  });

  it('prevents duplicate writes while the optimistic request is pending', async () => {
    const response = deferred<{ botId: string; active: boolean }>();
    const { controller, write } = setup();
    write.mockReturnValue(response.promise);

    const first = controller.toggle();
    await controller.toggle();

    expect(write).toHaveBeenCalledTimes(1);
    response.resolve({ botId: 'bot-1', active: true });
    await first;
  });

  it('rolls back and exposes a sanitized error code when the write fails', async () => {
    const { controller, write } = setup();
    write.mockRejectedValue(new PublicApiClientError('internal_error', 500));

    await controller.toggle();

    expect(controller.getSnapshot()).toMatchObject({
      installed: false,
      pending: false,
      error: 'internal_error',
    });
  });

  it.each(['unauthenticated', 'loading'] as InstallationSessionStatus[])(
    'does not write while session is %s',
    async (sessionStatus) => {
      const { controller, write, login } = setup({ sessionStatus });

      await controller.toggle();

      expect(write).not.toHaveBeenCalled();
      expect(login).toHaveBeenCalledTimes(sessionStatus === 'unauthenticated' ? 1 : 0);
    },
  );

  it('opens login and sends no installation request for anonymous Add', async () => {
    const { controller, write, login } = setup({ sessionStatus: 'unauthenticated' });

    await controller.toggle();

    expect(login).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
    expect(controller.getSnapshot().installed).toBe(false);
  });

  it('does not guess an authenticated state or write before personalization resolves', async () => {
    const { controller, write } = setup({ stateKnown: false });

    await controller.toggle();

    expect(write).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ stateKnown: false, pending: false });
  });

  it('honors an optional disabled state', async () => {
    const { controller, write } = setup({ disabled: true });

    await controller.toggle();

    expect(write).not.toHaveBeenCalled();
  });

  it('refreshes a known state from props but never lets stale props overwrite a newer mutation', async () => {
    const response = deferred<{ botId: string; active: boolean }>();
    const { controller, write } = setup();
    write.mockReturnValue(response.promise);

    controller.syncInstalled(true);
    expect(controller.getSnapshot().installed).toBe(true);

    controller.syncInstalled(false);
    const pending = controller.toggle();
    controller.syncInstalled(false);
    expect(controller.getSnapshot().installed).toBe(true);

    response.resolve({ botId: 'bot-1', active: true });
    await pending;
    controller.syncInstalled(false);
    expect(controller.getSnapshot().installed).toBe(true);
  });

  it('opens login on 401 and prevents another write until the identity refreshes', async () => {
    const { controller, write, login } = setup();
    write.mockRejectedValue(new PublicApiClientError('internal_error', 401));

    await controller.toggle();
    await controller.toggle();

    expect(login).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({ installed: false, pending: false });
  });

  it('treats a mismatched Bot identity response as a failure and rolls back', async () => {
    const { controller, write } = setup();
    write.mockResolvedValue({ botId: 'other-bot', active: true });

    await controller.toggle();

    expect(controller.getSnapshot()).toMatchObject({ installed: false, error: 'internal_error' });
  });

  it('reports optimistic, success, and failure lifecycle events without duplicating writes', async () => {
    const response = deferred<{ botId: string; active: boolean }>();
    const onAction = vi.fn();
    const { controller, write } = setup({ onAction });
    write.mockReturnValueOnce(response.promise).mockRejectedValueOnce(new PublicApiClientError('network', 0));

    const first = controller.toggle();
    await controller.toggle();
    expect(onAction).toHaveBeenLastCalledWith({ phase: 'optimistic', active: true });
    response.resolve({ botId: 'bot-1', active: true });
    await first;
    expect(onAction).toHaveBeenLastCalledWith({ phase: 'success', active: true });

    await controller.toggle();
    expect(onAction).toHaveBeenLastCalledWith({ phase: 'failure', active: true, error: 'network' });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('reports a 401 failure before opening login so the parent can restore confirmed state', async () => {
    const onAction = vi.fn();
    const { controller, write, login } = setup({ initialInstalled: true, onAction });
    write.mockRejectedValue(new PublicApiClientError('unauthenticated', 401));

    await controller.toggle();

    expect(onAction).toHaveBeenNthCalledWith(1, { phase: 'optimistic', active: false });
    expect(onAction).toHaveBeenNthCalledWith(2, { phase: 'failure', active: true, error: 'unauthenticated' });
    expect(login).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().installed).toBe(true);
  });

  it('does not report a disposed stale response to a newer owner', async () => {
    const stale = deferred<{ botId: string; active: boolean }>();
    const onAction = vi.fn();
    const { controller, write } = setup({ onAction });
    write.mockReturnValueOnce(stale.promise);
    const oldRequest = controller.toggle();
    controller.dispose();
    controller.activate();
    onAction.mockClear();
    write.mockResolvedValueOnce({ botId: 'bot-1', active: true });
    await controller.toggle();
    stale.resolve({ botId: 'bot-1', active: false });
    await oldRequest;
    expect(onAction.mock.calls.filter(([event]) => event.phase === 'success')).toEqual([
      [{ phase: 'success', active: true }],
    ]);
  });

  it('prevents a disposed older response from overwriting a newer request', async () => {
    const stale = deferred<{ botId: string; active: boolean }>();
    const { controller, write } = setup();
    write.mockReturnValueOnce(stale.promise);

    const oldRequest = controller.toggle();
    controller.dispose();
    controller.activate();
    expect(controller.getSnapshot()).toMatchObject({ installed: false, pending: false });

    write.mockResolvedValueOnce({ botId: 'bot-1', active: true });
    await controller.toggle();
    stale.resolve({ botId: 'bot-1', active: false });
    await oldRequest;

    expect(controller.getSnapshot()).toMatchObject({ installed: true, pending: false, error: null });
  });
});
