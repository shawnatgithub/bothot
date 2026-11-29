import type { CitationSource } from './types';

export type ProviderEnvironment = Readonly<Record<string, string | undefined>>;

export interface ResolvedCitationProvider {
  id: string;
  token: string;
  endpoint?: string;
}

export class CitationConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CitationConfigurationError';
  }
}

function backupProvider(
  provider: 'backup-a' | 'backup-b',
  env: ProviderEnvironment,
): ResolvedCitationProvider {
  const suffix = provider === 'backup-a' ? 'A' : 'B';
  const endpoint = env[`CITATION_BACKUP_${suffix}_URL`];
  const token = env[`CITATION_BACKUP_${suffix}_TOKEN`];

  if (!endpoint || !token?.trim()) {
    throw new CitationConfigurationError(`${provider} endpoint and token must be set`);
  }

  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
  } catch {
    throw new CitationConfigurationError(
      'Backup citation providers require an HTTPS endpoint without credentials',
    );
  }

  return { id: provider, endpoint, token };
}

export function resolveCitationProvider(
  source: CitationSource,
  env: ProviderEnvironment = process.env,
): ResolvedCitationProvider {
  const configured = env[
    source === 'github' ? 'CITATION_GITHUB_PROVIDER' : 'CITATION_X_PROVIDER'
  ];
  const provider = (configured || source).trim().toLowerCase();

  if (provider === 'backup-a' || provider === 'backup-b') {
    return backupProvider(provider, env);
  }

  if (provider !== source) {
    throw new CitationConfigurationError(`Unsupported ${source} citation provider: ${provider}`);
  }

  const token = source === 'github' ? env.GITHUB_CITATION_TOKEN : env.X_DATA_BEARER_TOKEN;
  if (!token?.trim()) {
    throw new CitationConfigurationError(`${source} citation token is not set`);
  }

  return { id: source, token };
}
