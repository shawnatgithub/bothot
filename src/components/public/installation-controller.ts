import type { InstallationResponseDTO } from '@/types/api-contract';
import {
  PublicApiClientError,
  isAbortError,
  type PublicClientErrorCode,
} from '@/lib/public-api/client';

export type InstallationSessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

export type InstallationActionEvent =
  | { phase: 'optimistic'; active: boolean }
  | { phase: 'success'; active: boolean }
  | { phase: 'failure'; active: boolean; error: PublicClientErrorCode };

export interface InstallationControllerDependencies {
  slug: string;
  botId?: string;
  initialInstalled: boolean;
  sessionStatus: InstallationSessionStatus;
  stateKnown: boolean;
  disabled: boolean;
  write: (
    slug: string,
    payload: { active: boolean },
    signal?: AbortSignal,
  ) => Promise<InstallationResponseDTO>;
  login: () => void;
  onAction?: (event: InstallationActionEvent) => void;
}

export interface InstallationSnapshot {
  installed: boolean;
  pending: boolean;
  error: PublicClientErrorCode | null;
  stateKnown: boolean;
  disabled: boolean;
  authenticationExpired: boolean;
}

function errorCode(error: unknown): PublicClientErrorCode {
  return error instanceof PublicApiClientError ? error.code : 'network';
}

function isAuthenticationExpiry(error: unknown): boolean {
  return error instanceof PublicApiClientError && error.status === 401;
}

export class InstallationController {
  private snapshot: InstallationSnapshot;
  private authoritativeInstalled: boolean;
  private mutated = false;
  private readonly listeners = new Set<() => void>();
  private writeId = 0;
  private writeController: AbortController | null = null;
  private actionHandler: InstallationControllerDependencies['onAction'];
  private disposed = false;

  constructor(private readonly dependencies: InstallationControllerDependencies) {
    this.actionHandler = dependencies.onAction;
    this.authoritativeInstalled = dependencies.initialInstalled;
    this.snapshot = {
      installed: dependencies.initialInstalled,
      pending: false,
      error: null,
      stateKnown: dependencies.stateKnown,
      disabled: dependencies.disabled,
      authenticationExpired: false,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): InstallationSnapshot => this.snapshot;

  private update(patch: Partial<InstallationSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  configureActionHandler(handler: InstallationControllerDependencies['onAction']): void {
    if (!this.disposed) this.actionHandler = handler;
  }

  configure(stateKnown: boolean, disabled: boolean): void {
    if (this.disposed) return;
    this.update({ stateKnown, disabled });
  }

  syncInstalled(installed: boolean): void {
    if (
      this.disposed
      || !this.snapshot.stateKnown
      || this.snapshot.pending
      || this.mutated
      || this.authoritativeInstalled === installed
    ) return;
    this.authoritativeInstalled = installed;
    this.update({ installed, error: null });
  }

  async toggle(): Promise<void> {
    if (this.disposed || this.snapshot.pending || this.dependencies.sessionStatus === 'loading') return;
    if (this.snapshot.authenticationExpired) return;
    if (this.dependencies.sessionStatus === 'unauthenticated') {
      this.dependencies.login();
      return;
    }
    if (!this.snapshot.stateKnown || this.snapshot.disabled) return;

    const previous = this.snapshot.installed;
    const active = !previous;
    this.writeController?.abort();
    const id = ++this.writeId;
    const controller = new AbortController();
    this.writeController = controller;
    this.mutated = true;
    this.update({ installed: active, pending: true, error: null });
    this.actionHandler?.({ phase: 'optimistic', active });

    try {
      const response = await this.dependencies.write(
        this.dependencies.slug,
        { active },
        controller.signal,
      );
      if (this.disposed || id !== this.writeId) return;
      if (
        typeof response.active !== 'boolean'
        || (this.dependencies.botId !== undefined && response.botId !== this.dependencies.botId)
      ) {
        throw new PublicApiClientError('internal_error', 500);
      }
      this.authoritativeInstalled = response.active;
      this.update({ installed: response.active });
      this.actionHandler?.({ phase: 'success', active: response.active });
    } catch (error) {
      if (this.disposed || id !== this.writeId) return;
      this.authoritativeInstalled = previous;
      this.mutated = false;
      this.update({ installed: previous });
      if (!isAbortError(error)) {
        this.actionHandler?.({ phase: 'failure', active: previous, error: errorCode(error) });
        this.update({ error: errorCode(error) });
        if (isAuthenticationExpiry(error)) {
          this.update({ authenticationExpired: true });
          this.dependencies.login();
        }
      }
    } finally {
      if (!this.disposed && id === this.writeId) {
        this.writeController = null;
        this.update({ pending: false });
      }
    }
  }

  activate(): void {
    if (!this.disposed) return;
    this.disposed = false;
    this.mutated = false;
    this.snapshot = {
      ...this.snapshot,
      installed: this.authoritativeInstalled,
      pending: false,
      error: null,
      authenticationExpired: false,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.writeController?.abort();
    this.writeController = null;
    this.writeId += 1;
    this.listeners.clear();
  }
}
