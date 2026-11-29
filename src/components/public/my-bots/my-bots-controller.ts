import {
  PublicApiClientError,
  isAbortError,
  type PublicClientErrorCode,
} from '@/lib/public-api/client';
import type {
  MyBotsBotListResponseDTO,
  MyBotsDeveloperListResponseDTO,
  MyBotsResponseDTO,
} from '@/types/api-contract';
import type { InstallationActionEvent } from '@/components/public/installation-controller';
import { normalizeDeveloperHandle } from '@/lib/public-api/developer-handle';
import {
  parseMyBotsQuery,
  toMyBotsApiQuery,
  type MyBotsQuery,
} from './my-bots-query';
import {
  hideBotOnPage,
  narrowMyBotsResponse,
  removeBotFromPage,
  removeDeveloperFromPage,
} from './my-bots-model';

export type MyBotsSessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface MyBotsControllerDependencies {
  locale: import('@/types/api-contract').Locale;
  query: MyBotsQuery;
  fetchMyBots: typeof import('@/lib/public-api/client').fetchMyBots;
  bookmarkBot: typeof import('@/lib/public-api/client').bookmarkBot;
  setDeveloperFollow: typeof import('@/lib/public-api/client').setDeveloperFollow;
  login: () => void;
}

export interface MyBotsSnapshot {
  sessionStatus: MyBotsSessionStatus;
  identity: string;
  locale: MyBotsControllerDependencies['locale'];
  query: MyBotsQuery;
  data: MyBotsResponseDTO | null;
  pending: boolean;
  error: PublicClientErrorCode | null;
  actionPendingKey: string | null;
  actionError: PublicClientErrorCode | null;
  removingBotIds: string[];
}

interface ActionContext {
  key: string;
  data: MyBotsResponseDTO;
  dataKey: string;
}

function errorCode(error: unknown): PublicClientErrorCode {
  return error instanceof PublicApiClientError ? error.code : 'network';
}

function isUnauthenticated(error: unknown): boolean {
  return error instanceof PublicApiClientError && error.status === 401;
}

function queryIdentity(query: MyBotsQuery): string {
  return `${query.view}:${query.page}`;
}

export class MyBotsController {
  private snapshot: MyBotsSnapshot;
  private readonly listeners = new Set<() => void>();
  private listId = 0;
  private actionId = 0;
  private listController: AbortController | null = null;
  private actionController: AbortController | null = null;
  private action: ActionContext | null = null;
  private dataKey: string | null = null;
  private disposed = false;

  constructor(private readonly dependencies: MyBotsControllerDependencies) {
    this.snapshot = {
      sessionStatus: 'loading', identity: 'loading', locale: dependencies.locale,
      query: dependencies.query, data: null, pending: false, error: null,
      actionPendingKey: null, actionError: null, removingBotIds: [],
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): MyBotsSnapshot => this.snapshot;

  private update(patch: Partial<MyBotsSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private canLoad(): boolean {
    return this.snapshot.sessionStatus === 'authenticated'
      && this.snapshot.identity.startsWith('user:');
  }

  private invalidateList(): void {
    this.listId += 1;
    this.listController?.abort();
    this.listController = null;
  }

  private invalidateActions(): void {
    this.actionId += 1;
    this.actionController?.abort();
    this.actionController = null;
    this.action = null;
  }

  private clearPrivateState(): void {
    this.update({
      data: null, pending: false, error: null,
      actionPendingKey: null, actionError: null, removingBotIds: [],
    });
    this.dataKey = null;
  }

  private async load(): Promise<void> {
    if (!this.canLoad() || this.disposed) return;
    this.invalidateList();
    const id = this.listId;
    const controller = new AbortController();
    this.listController = controller;
    const locale = this.snapshot.locale;
    const query = this.snapshot.query;
    const identity = this.snapshot.identity;
    const key = `${identity}|${locale}|${queryIdentity(query)}`;
    this.update({ pending: true, error: null });

    try {
      const response = await this.dependencies.fetchMyBots(toMyBotsApiQuery(query, locale), controller.signal);
      if (this.disposed || id !== this.listId || this.snapshot.identity !== identity) return;
      let data: MyBotsResponseDTO;
      try {
        data = narrowMyBotsResponse(response, query.view);
      } catch {
        throw new PublicApiClientError('internal_error', 500);
      }
      if (id !== this.listId || this.snapshot.locale !== locale
        || queryIdentity(this.snapshot.query) !== queryIdentity(query)
        || this.snapshot.identity !== identity) return;
      this.dataKey = key;
      this.update({ data, pending: false, error: null });
    } catch (error) {
      if (this.disposed || id !== this.listId || this.snapshot.identity !== identity) return;
      if (isAbortError(error)) {
        this.update({ pending: false });
        return;
      }
      this.update({ pending: false, error: errorCode(error) });
      if (isUnauthenticated(error)) this.dependencies.login();
    } finally {
      if (!this.disposed && id === this.listId) this.listController = null;
    }
  }

  configureSession(status: MyBotsSessionStatus, userId: string | null): void {
    const nextStatus = status === 'authenticated' && !userId ? 'loading' : status;
    const identity = nextStatus === 'authenticated' && userId
      ? `user:${userId}`
      : nextStatus === 'unauthenticated' ? 'anonymous' : 'loading';
    if (this.snapshot.sessionStatus === nextStatus && this.snapshot.identity === identity) {
      if (nextStatus === 'authenticated' && !this.snapshot.data && !this.snapshot.pending && !this.snapshot.error) {
        void this.load();
      }
      return;
    }
    this.invalidateList();
    this.invalidateActions();
    this.clearPrivateState();
    this.update({ sessionStatus: nextStatus, identity });
    if (nextStatus === 'authenticated') void this.load();
  }

  setQuery(input: MyBotsQuery): void {
    const parsed = parseMyBotsQuery({ view: input.view, page: String(input.page) });
    if (queryIdentity(parsed.query) === queryIdentity(this.snapshot.query)) return;
    this.invalidateList();
    this.invalidateActions();
    this.clearPrivateState();
    this.update({ query: parsed.query });
    void this.load();
  }

  setLocale(locale: MyBotsControllerDependencies['locale']): void {
    if (locale === this.snapshot.locale) return;
    this.invalidateList();
    this.invalidateActions();
    this.clearPrivateState();
    this.update({ locale });
    void this.load();
  }

  retry(): void {
    if (this.disposed || !this.canLoad() || this.snapshot.actionPendingKey) return;
    void this.load();
  }

  private beginAction(key: string): ActionContext | null {
    if (this.snapshot.actionPendingKey || !this.snapshot.data || !this.dataKey) return null;
    const context = { key, data: this.snapshot.data, dataKey: this.dataKey };
    this.action = context;
    this.actionController = new AbortController();
    this.update({ actionPendingKey: key, actionError: null });
    return context;
  }

  private isCurrentAction(context: ActionContext): boolean {
    return !this.disposed && this.action === context && context.dataKey === this.dataKey;
  }

  private finishAction(context: ActionContext): void {
    if (!this.isCurrentAction(context)) return;
    this.actionId += 1;
    this.actionController = null;
    this.action = null;
    this.update({ actionPendingKey: null, removingBotIds: [] });
  }

  private failAction(context: ActionContext, error: unknown, installation = false): void {
    if (!this.isCurrentAction(context)) return;
    this.update({ data: context.data, removingBotIds: [], actionError: installation ? null : errorCode(error) });
    this.finishAction(context);
    if (isUnauthenticated(error)) this.dependencies.login();
  }

  async removeBookmark(botId: string): Promise<void> {
    const context = this.beginAction(`bookmark:${botId}`);
    if (!context || this.snapshot.query.view !== 'bookmarked') return;
    const data = context.data as MyBotsBotListResponseDTO;
    const item = data.items.find((entry) => entry.botId === botId);
    if (!item) return;
    this.update({ data: removeBotFromPage(data, botId, this.snapshot.query.page) });
    const id = ++this.actionId;
    try {
      const response = await this.dependencies.bookmarkBot(item.slug, { active: false });
      if (!this.isCurrentAction(context) || id !== this.actionId) return;
      if (response.botId !== botId || response.active !== false) throw new PublicApiClientError('internal_error', 500);
      this.finishAction(context);
    } catch (error) {
      if (id === this.actionId) this.failAction(context, error);
    }
  }

  async followDeveloper(
    provider: MyBotsDeveloperListResponseDTO['items'][number]['provider'],
    handle: string,
  ): Promise<boolean> {
    if (this.disposed || this.snapshot.query.view !== 'developers'
      || this.snapshot.pending || this.snapshot.actionPendingKey) return false;
    const normalizedHandle = normalizeDeveloperHandle(provider, handle);
    if (!normalizedHandle) {
      this.update({ actionError: 'invalid_request' });
      return false;
    }
    const context = this.beginAction(`developer:${provider}:${normalizedHandle}`);
    if (!context) return false;
    const id = ++this.actionId;
    const identity = this.snapshot.identity;
    try {
      const response = await this.dependencies.setDeveloperFollow(
        { provider, handle: normalizedHandle, active: true },
        this.actionController?.signal,
      );
      if (!this.isCurrentAction(context) || id !== this.actionId
        || this.snapshot.identity !== identity) return false;
      if (response.provider !== provider
        || response.handle !== normalizedHandle
        || response.active !== true) {
        throw new PublicApiClientError('internal_error', 500);
      }
      this.finishAction(context);
      if (this.snapshot.query.page > 1) {
        this.setQuery({ view: 'developers', page: 1 });
        return true;
      }
      await this.load();
      return this.snapshot.identity === identity;
    } catch (error) {
      if (id === this.actionId) this.failAction(context, error);
      return false;
    }
  }

  async unfollowDeveloper(
    provider: MyBotsDeveloperListResponseDTO['items'][number]['provider'],
    handle: string,
  ): Promise<void> {
    const context = this.beginAction(`developer:${provider}:${handle}`);
    if (!context || this.snapshot.query.view !== 'developers') return;
    const data = context.data as MyBotsDeveloperListResponseDTO;
    const item = data.items.find((entry) => entry.provider === provider && entry.handle === handle);
    if (!item) return;
    this.update({ data: removeDeveloperFromPage(data, provider, handle, this.snapshot.query.page) });
    const id = ++this.actionId;
    try {
      const response = await this.dependencies.setDeveloperFollow(
        { provider, handle, active: false },
        this.actionController?.signal,
      );
      if (!this.isCurrentAction(context) || id !== this.actionId) return;
      if (response.provider !== provider || response.handle !== handle || response.active !== false) {
        throw new PublicApiClientError('internal_error', 500);
      }
      this.finishAction(context);
    } catch (error) {
      if (id === this.actionId) this.failAction(context, error);
    }
  }

  handleInstallationAction(botId: string, event: InstallationActionEvent): void {
    if (this.snapshot.query.view === 'developers' || !this.snapshot.data) return;
    const data = this.snapshot.data as MyBotsBotListResponseDTO;
    const key = `installation:${botId}`;
    if (event.phase === 'optimistic') {
      if (this.snapshot.actionPendingKey || !data.items.some((item) => item.botId === botId)) return;
      const context = this.beginAction(key);
      if (!context) return;
      if (this.snapshot.query.view === 'installed' && !event.active) {
        this.update({
          data: hideBotOnPage(context.data as MyBotsBotListResponseDTO, botId, this.snapshot.query.page),
          removingBotIds: [botId],
        });
      }
      return;
    }
    const context = this.action;
    if (!context || context.key !== key) return;
    if (event.phase === 'failure') {
      this.failAction(context, new PublicApiClientError(event.error, 500), true);
      return;
    }
    if (!this.isCurrentAction(context)) return;
    const confirmedData = context.data as MyBotsBotListResponseDTO;
    if (this.snapshot.query.view === 'installed') {
      if (!event.active) {
        const nextData = removeBotFromPage(confirmedData, botId, this.snapshot.query.page);
        this.finishAction(context);
        if (nextData.items.length === 0 && this.snapshot.query.page > 1) {
          this.setQuery({ view: 'installed', page: this.snapshot.query.page - 1 });
        } else {
          this.update({ data: nextData });
        }
      } else {
        this.finishAction(context);
        this.update({ data: context.data });
      }
      return;
    }
    this.finishAction(context);
    this.update({
      data: {
        ...context.data,
        items: confirmedData.items.map((item) => item.botId === botId ? { ...item, userInstalled: event.active } : item),
      },
    });
  }

  activate(): void {
    if (!this.disposed) return;
    this.disposed = false;
    this.update({ pending: false, actionPendingKey: null, actionError: null, removingBotIds: [] });
    if (this.canLoad() && !this.snapshot.data && !this.snapshot.error) void this.load();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.invalidateList();
    this.invalidateActions();
    this.listeners.clear();
  }
}
