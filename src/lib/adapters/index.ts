import { resolveCitationProvider, type ProviderEnvironment } from './config';
import { createGitHubCitationAdapter } from './github';
import { createGenericCitationAdapter } from './generic';
import type {
  CitationAdapter,
  CitationRecord,
  CitationRequest,
  CitationSource,
  FetchImplementation,
} from './types';
import { createXCitationAdapter } from './x';

export type {
  CitationAdapter,
  CitationRecord,
  CitationRequest,
  CitationSource,
} from './types';
export { CitationConfigurationError } from './config';
export { CitationProviderError } from './errors';

export interface CitationFetchOptions
  extends Omit<CitationRequest, 'query' | 'sinceTime'> {
  env?: ProviderEnvironment;
  fetchImpl?: FetchImplementation;
}

export function getCitationAdapter(
  source: CitationSource,
  options: { env?: ProviderEnvironment; fetchImpl?: FetchImplementation } = {},
): CitationAdapter {
  const provider = resolveCitationProvider(source, options.env);
  if (provider.id === 'backup-a' || provider.id === 'backup-b') {
    return createGenericCitationAdapter({
      id: provider.id,
      source,
      endpoint: provider.endpoint!,
      token: provider.token,
      fetchImpl: options.fetchImpl,
    });
  }

  return source === 'github'
    ? createGitHubCitationAdapter({ token: provider.token, fetchImpl: options.fetchImpl })
    : createXCitationAdapter({ token: provider.token, fetchImpl: options.fetchImpl });
}

export async function fetchGitHubCitations(
  query: string,
  sinceTime: Date,
  options: CitationFetchOptions = {},
): Promise<CitationRecord[]> {
  return getCitationAdapter('github', options).fetch({
    query,
    sinceTime,
    untilTime: options.untilTime,
    maxResults: options.maxResults,
  });
}

export async function fetchXCitations(
  query: string,
  sinceTime: Date,
  options: CitationFetchOptions = {},
): Promise<CitationRecord[]> {
  return getCitationAdapter('x', options).fetch({
    query,
    sinceTime,
    untilTime: options.untilTime,
    maxResults: options.maxResults,
  });
}
