import type {
  BookmarkResponseDTO,
  BotDetailDTO,
  Locale,
  VoteResponseDTO,
} from '@/types/api-contract';
import {
  PublicApiClientError,
  type PublicClientErrorCode,
} from '@/lib/public-api/client';
import { mergePersonalDetail } from './format';

export type DetailSessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface DetailControllerDependencies {
  initialDetail: BotDetailDTO;
  locale: Locale;
  slug: string;
  sessionStatus: DetailSessionStatus;
  getDetail: (slug: string, locale: Locale, signal?: AbortSignal) => Promise<BotDetailDTO>;
  vote: (slug: string, active: boolean, signal?: AbortSignal) => Promise<VoteResponseDTO>;
  bookmark: (slug: string, active: boolean, signal?: AbortSignal) => Promise<BookmarkResponseDTO>;
  login: () => void;
  onPublicVoteCount?: (rawUpvotes: number) => void;
}

export interface DetailSnapshot {
  detail: BotDetailDTO;
  votePending: boolean;
  bookmarkPending: boolean;
  interactionError: PublicClientErrorCode | null;
  personalizationError: PublicClientErrorCode | null;
}

type PendingInteraction = 'vote' | 'bookmark';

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

export class DetailInteractionController {
  private snapshot: DetailSnapshot;
  private publicDetail: BotDetailDTO;
  private readonly listeners = new Set<() => void>();
  private personalizationRequestId = 0;
  private personalizationController: AbortController | null = null;
  private writeId = 0;
  private writeController: AbortController | null = null;
  private pending: PendingInteraction | null = null;
  private disposed = false;

  constructor(private readonly dependencies: DetailControllerDependencies) {
    this.publicDetail = dependencies.initialDetail;
    this.snapshot = {
      detail: dependencies.initialDetail,
      votePending: false,
      bookmarkPending: false,
      interactionError: null,
      personalizationError: null,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): DetailSnapshot => this.snapshot;

  private update(patch: Partial<DetailSnapshot>): void {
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

  async refreshPersonalization(signal?: AbortSignal): Promise<void> {
    if (
      this.disposed
      || this.dependencies.sessionStatus !== 'authenticated'
      || this.pending !== null
    ) return;

    this.personalizationController?.abort();
    const requestId = ++this.personalizationRequestId;
    const controller = new AbortController();
    this.personalizationController = controller;
    const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

    try {
      const personalized = await this.dependencies.getDetail(
        this.dependencies.slug,
        this.dependencies.locale,
        requestSignal,
      );
      if (
        this.disposed
        || requestId !== this.personalizationRequestId
        || this.pending !== null
      ) return;
      this.update({
        detail: mergePersonalDetail(this.publicDetail, personalized),
        personalizationError: null,
      });
    } catch (error) {
      if (
        isAbortError(error)
        || this.disposed
        || requestId !== this.personalizationRequestId
        || this.pending !== null
      ) return;
      this.update({ personalizationError: publicErrorCode(error) });
      if (isAuthenticationExpiry(error)) this.dependencies.login();
    } finally {
      if (requestId === this.personalizationRequestId && this.personalizationController === controller) {
        this.personalizationController = null;
      }
    }
  }

  async vote(): Promise<void> {
    if (this.disposed || this.pending !== null || this.dependencies.sessionStatus === 'loading') return;
    if (this.dependencies.sessionStatus !== 'authenticated') {
      this.dependencies.login();
      return;
    }
    if (this.publicDetail.status !== 'active') return;

    const previous = this.snapshot.detail;
    const active = !previous.userUpvoted;
    const { id, controller } = this.beginWrite();
    this.pending = 'vote';
    this.update({
      detail: {
        ...previous,
        userUpvoted: active,
        rawUpvotes: Math.max(0, previous.rawUpvotes + (active ? 1 : -1)),
      },
      votePending: true,
      bookmarkPending: false,
      interactionError: null,
    });

    try {
      const response = await this.dependencies.vote(this.dependencies.slug, active, controller.signal);
      if (this.disposed || id !== this.writeId) return;
      if (response.botId !== previous.id) throw new PublicApiClientError('internal_error', 500);
      this.publicDetail = { ...this.publicDetail, rawUpvotes: response.rawUpvotes };
      this.dependencies.onPublicVoteCount?.(response.rawUpvotes);
      this.update({
        detail: {
          ...this.snapshot.detail,
          userUpvoted: response.active,
          rawUpvotes: response.rawUpvotes,
        },
      });
    } catch (error) {
      if (this.disposed || id !== this.writeId) return;
      this.update({
        detail: {
          ...this.snapshot.detail,
          userUpvoted: previous.userUpvoted,
          rawUpvotes: previous.rawUpvotes,
        },
      });
      if (!isAbortError(error)) {
        this.update({ interactionError: publicErrorCode(error) });
        if (isAuthenticationExpiry(error)) this.dependencies.login();
      }
    } finally {
      if (!this.disposed && id === this.writeId) {
        this.pending = null;
        this.writeController = null;
        this.update({ votePending: false });
      }
    }
  }

  async bookmark(): Promise<void> {
    if (this.disposed || this.pending !== null || this.dependencies.sessionStatus === 'loading') return;
    if (this.dependencies.sessionStatus !== 'authenticated') {
      this.dependencies.login();
      return;
    }
    if (this.publicDetail.status !== 'active') return;

    const previous = this.snapshot.detail;
    const active = !previous.userBookmarked;
    const { id, controller } = this.beginWrite();
    this.pending = 'bookmark';
    this.update({
      detail: { ...previous, userBookmarked: active },
      votePending: false,
      bookmarkPending: true,
      interactionError: null,
    });

    try {
      const response = await this.dependencies.bookmark(this.dependencies.slug, active, controller.signal);
      if (this.disposed || id !== this.writeId) return;
      if (response.botId !== previous.id) throw new PublicApiClientError('internal_error', 500);
      this.update({ detail: { ...this.snapshot.detail, userBookmarked: response.active } });
    } catch (error) {
      if (this.disposed || id !== this.writeId) return;
      this.update({ detail: { ...this.snapshot.detail, userBookmarked: previous.userBookmarked } });
      if (!isAbortError(error)) {
        this.update({ interactionError: publicErrorCode(error) });
        if (isAuthenticationExpiry(error)) this.dependencies.login();
      }
    } finally {
      if (!this.disposed && id === this.writeId) {
        this.pending = null;
        this.writeController = null;
        this.update({ bookmarkPending: false });
      }
    }
  }

  activate(): void {
    if (!this.disposed) return;
    this.disposed = false;
    this.pending = null;
    this.snapshot = {
      ...this.snapshot,
      detail: this.publicDetail,
      votePending: false,
      bookmarkPending: false,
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
    this.listeners.clear();
  }
}
