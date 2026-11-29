import type {
  BookmarkResponseDTO,
  BotDetailDTO,
  Locale,
  VoteRequestDTO,
  VoteResponseDTO,
} from '@/types/api-contract';
import {
  PublicApiClientError,
  type PublicClientErrorCode,
} from '@/lib/public-api/client';

export type BotInteractionSessionStatus = 'loading' | 'authenticated' | 'unauthenticated';
export type PendingBotInteraction = 'vote' | 'bookmark' | null;

export interface BotInteractionDependencies {
  botId: string;
  slug: string;
  locale: Locale;
  initialUpvoted: boolean;
  initialBookmarked: boolean;
  initialRawUpvotes: number;
  navSource: NonNullable<VoteRequestDTO['navSource']>;
  sessionStatus: BotInteractionSessionStatus;
  getDetail?: (slug: string, locale: Locale, signal?: AbortSignal) => Promise<BotDetailDTO>;
  vote: (slug: string, payload: VoteRequestDTO, signal?: AbortSignal) => Promise<VoteResponseDTO>;
  bookmark: (slug: string, payload: { active: boolean }, signal?: AbortSignal) => Promise<BookmarkResponseDTO>;
  login: () => void;
}

export interface BotInteractionSnapshot {
  upvoted: boolean;
  bookmarked: boolean;
  rawUpvotes: number;
  votePending: boolean;
  bookmarkPending: boolean;
  interactionPending: PendingBotInteraction;
  interactionError: PublicClientErrorCode | null;
  personalizationPending: boolean;
  personalizationError: PublicClientErrorCode | null;
  personalized: boolean;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AbortError';
}

function publicErrorCode(error: unknown): PublicClientErrorCode {
  return error instanceof PublicApiClientError ? error.code : 'network';
}

function isAuthenticationExpiry(error: unknown): boolean {
  return error instanceof PublicApiClientError && error.status === 401;
}

export class BotInteractionController {
  private snapshot: BotInteractionSnapshot;
  private publicInteraction: Pick<BotInteractionSnapshot, 'upvoted' | 'bookmarked' | 'rawUpvotes'>;
  private queuedPublicInteraction: Pick<BotInteractionSnapshot, 'upvoted' | 'bookmarked' | 'rawUpvotes'> | null = null;
  private voteLocallyControlled = false;
  private bookmarkLocallyControlled = false;
  private readonly listeners = new Set<() => void>();
  private personalizationRequestId = 0;
  private personalizationController: AbortController | null = null;
  private writeId = 0;
  private writeController: AbortController | null = null;
  private pending: PendingBotInteraction = null;
  private disposed = false;

  constructor(private readonly dependencies: BotInteractionDependencies) {
    this.publicInteraction = {
      upvoted: dependencies.initialUpvoted,
      bookmarked: dependencies.initialBookmarked,
      rawUpvotes: dependencies.initialRawUpvotes,
    };
    this.snapshot = {
      ...this.publicInteraction,
      votePending: false,
      bookmarkPending: false,
      interactionPending: null,
      interactionError: null,
      personalizationPending: false,
      personalizationError: null,
      personalized: !dependencies.getDetail || dependencies.sessionStatus !== 'authenticated',
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): BotInteractionSnapshot => this.snapshot;

  syncPublicInteraction = (interaction: Pick<BotInteractionSnapshot, 'upvoted' | 'bookmarked' | 'rawUpvotes'>): void => {
    if (this.disposed) return;
    if (this.pending !== null) {
      this.queuedPublicInteraction = interaction;
      return;
    }
    this.applyPublicInteraction(interaction);
  };

  private applyPublicInteraction(interaction: Pick<BotInteractionSnapshot, 'upvoted' | 'bookmarked' | 'rawUpvotes'>): void {
    const next = {
      upvoted: this.voteLocallyControlled ? this.snapshot.upvoted : interaction.upvoted,
      bookmarked: this.bookmarkLocallyControlled ? this.snapshot.bookmarked : interaction.bookmarked,
      rawUpvotes: this.voteLocallyControlled ? this.snapshot.rawUpvotes : interaction.rawUpvotes,
    };
    this.publicInteraction = next;
    if (
      next.upvoted !== this.snapshot.upvoted
      || next.bookmarked !== this.snapshot.bookmarked
      || next.rawUpvotes !== this.snapshot.rawUpvotes
    ) {
      this.update(next);
    }
  }

  private applyQueuedPublicInteraction(): void {
    if (this.disposed || this.pending !== null) return;
    const queued = this.queuedPublicInteraction;
    this.queuedPublicInteraction = null;
    if (queued) this.applyPublicInteraction(queued);
  }

  private update(patch: Partial<BotInteractionSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private cancelPersonalization(): void {
    this.personalizationRequestId += 1;
    this.personalizationController?.abort();
    this.personalizationController = null;
  }

  private beginWrite(): { id: number; controller: AbortController } {
    this.cancelPersonalization();
    this.writeController?.abort();
    this.writeId += 1;
    const controller = new AbortController();
    this.writeController = controller;
    return { id: this.writeId, controller };
  }

  private canWrite(): boolean {
    if (this.disposed || this.pending !== null || this.dependencies.sessionStatus === 'loading') return false;
    if (this.dependencies.sessionStatus === 'unauthenticated') {
      this.dependencies.login();
      return false;
    }
    return this.snapshot.personalized && this.snapshot.personalizationError === null;
  }

  async refreshPersonalization(): Promise<void> {
    if (
      this.disposed
      || this.dependencies.sessionStatus !== 'authenticated'
      || !this.dependencies.getDetail
      || this.pending !== null
    ) return;

    this.personalizationController?.abort();
    const requestId = ++this.personalizationRequestId;
    const controller = new AbortController();
    this.personalizationController = controller;
    this.update({ personalizationPending: true, personalizationError: null });

    try {
      const detail = await this.dependencies.getDetail(this.dependencies.slug, this.dependencies.locale, controller.signal);
      if (
        this.disposed
        || requestId !== this.personalizationRequestId
        || this.pending !== null
      ) return;
      if (detail.id !== this.dependencies.botId || detail.slug !== this.dependencies.slug) {
        throw new PublicApiClientError('internal_error', 500);
      }
      const upvoted = this.voteLocallyControlled ? this.snapshot.upvoted : detail.userUpvoted;
      const bookmarked = this.bookmarkLocallyControlled ? this.snapshot.bookmarked : detail.userBookmarked;
      this.publicInteraction = { ...this.publicInteraction, upvoted, bookmarked };
      this.update({
        upvoted,
        bookmarked,
        personalized: true,
        personalizationPending: false,
        personalizationError: null,
      });
    } catch (error) {
      if (
        isAbortError(error)
        || this.disposed
        || requestId !== this.personalizationRequestId
        || this.pending !== null
      ) return;
      this.update({
        personalizationPending: false,
        personalizationError: publicErrorCode(error),
      });
      if (isAuthenticationExpiry(error)) this.dependencies.login();
    } finally {
      if (requestId === this.personalizationRequestId && this.personalizationController === controller) {
        this.personalizationController = null;
      }
    }
  }

  async vote(): Promise<void> {
    if (!this.canWrite()) return;
    const previous = this.snapshot;
    const active = !previous.upvoted;
    const { id, controller } = this.beginWrite();
    this.pending = 'vote';
    this.update({
      upvoted: active,
      rawUpvotes: Math.max(0, previous.rawUpvotes + (active ? 1 : -1)),
      votePending: true,
      bookmarkPending: false,
      interactionPending: 'vote',
      interactionError: null,
      personalizationPending: false,
    });

    try {
      const response = await this.dependencies.vote(
        this.dependencies.slug,
        { active, navSource: this.dependencies.navSource },
        controller.signal,
      );
      if (this.disposed || id !== this.writeId) return;
      if (response.botId !== this.dependencies.botId) throw new PublicApiClientError('internal_error', 500);
      this.voteLocallyControlled = true;
      this.publicInteraction = {
        ...this.publicInteraction,
        upvoted: response.active,
        rawUpvotes: response.rawUpvotes,
      };
      this.update({ upvoted: response.active, rawUpvotes: response.rawUpvotes });
    } catch (error) {
      if (this.disposed || id !== this.writeId) return;
      this.update({
        upvoted: previous.upvoted,
        rawUpvotes: previous.rawUpvotes,
      });
      if (!isAbortError(error)) {
        this.update({ interactionError: publicErrorCode(error) });
        if (isAuthenticationExpiry(error)) this.dependencies.login();
      }
    } finally {
      if (!this.disposed && id === this.writeId) {
        this.pending = null;
        this.writeController = null;
        this.update({ votePending: false, interactionPending: null });
        this.applyQueuedPublicInteraction();
      }
    }
  }

  async bookmark(): Promise<void> {
    if (!this.canWrite()) return;
    const previous = this.snapshot;
    const active = !previous.bookmarked;
    const { id, controller } = this.beginWrite();
    this.pending = 'bookmark';
    this.update({
      bookmarked: active,
      votePending: false,
      bookmarkPending: true,
      interactionPending: 'bookmark',
      interactionError: null,
      personalizationPending: false,
    });

    try {
      const response = await this.dependencies.bookmark(
        this.dependencies.slug,
        { active },
        controller.signal,
      );
      if (this.disposed || id !== this.writeId) return;
      if (response.botId !== this.dependencies.botId) throw new PublicApiClientError('internal_error', 500);
      this.bookmarkLocallyControlled = true;
      this.publicInteraction = { ...this.publicInteraction, bookmarked: response.active };
      this.update({ bookmarked: response.active });
    } catch (error) {
      if (this.disposed || id !== this.writeId) return;
      this.update({ bookmarked: previous.bookmarked });
      if (!isAbortError(error)) {
        this.update({ interactionError: publicErrorCode(error) });
        if (isAuthenticationExpiry(error)) this.dependencies.login();
      }
    } finally {
      if (!this.disposed && id === this.writeId) {
        this.pending = null;
        this.writeController = null;
        this.update({ bookmarkPending: false, interactionPending: null });
        this.applyQueuedPublicInteraction();
      }
    }
  }

  activate(): void {
    if (!this.disposed) return;
    this.disposed = false;
    this.pending = null;
    this.snapshot = {
      ...this.publicInteraction,
      votePending: false,
      bookmarkPending: false,
      interactionPending: null,
      interactionError: null,
      personalizationPending: false,
      personalizationError: null,
      personalized: !this.dependencies.getDetail || this.dependencies.sessionStatus !== 'authenticated',
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPersonalization();
    this.writeController?.abort();
    this.writeController = null;
    this.writeId += 1;
    this.pending = null;
    this.queuedPublicInteraction = null;
    this.listeners.clear();
  }
}
