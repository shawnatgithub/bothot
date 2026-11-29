export class CitationProviderError extends Error {
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status?: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'CitationProviderError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
