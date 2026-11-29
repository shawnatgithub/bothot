export type CitationSource = 'github' | 'x';

export interface CitationRecord {
  sourceType: CitationSource;
  sourceUrl: string;
  citerHandle: string;
  citedAt: Date;
  botUrl: string;
  rawMeta: Record<string, unknown>;
}

export interface CitationRequest {
  query: string;
  sinceTime: Date;
  untilTime?: Date;
  maxResults?: number;
}

export interface CitationAdapter {
  readonly id: string;
  fetch(request: CitationRequest): Promise<CitationRecord[]>;
}

export type FetchImplementation = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
