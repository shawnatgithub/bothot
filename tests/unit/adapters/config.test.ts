import { describe, expect, it } from 'vitest';
import {
  CitationConfigurationError,
  resolveCitationProvider,
} from '../../../src/lib/adapters/config';

describe('resolveCitationProvider', () => {
  it('selects the official GitHub provider by default with its dedicated token', () => {
    expect(
      resolveCitationProvider('github', { GITHUB_CITATION_TOKEN: 'github-data-token' }),
    ).toEqual({ id: 'github', token: 'github-data-token' });
  });

  it('selects the official X provider by default with its dedicated data token', () => {
    expect(
      resolveCitationProvider('x', { X_DATA_BEARER_TOKEN: 'x-data-token' }),
    ).toEqual({ id: 'x', token: 'x-data-token' });
  });

  it.each(['github', 'x'] as const)('rejects an unknown %s provider', (source) => {
    expect(() =>
      resolveCitationProvider(source, {
        CITATION_GITHUB_PROVIDER: source === 'github' ? 'unknown' : undefined,
        CITATION_X_PROVIDER: source === 'x' ? 'unknown' : undefined,
      }),
    ).toThrow(CitationConfigurationError);
  });

  it.each(['github', 'x'] as const)(
    'requires a dedicated data token for the official %s provider',
    (source) => {
      expect(() =>
        resolveCitationProvider(source, {
          AUTH_GITHUB_ID: 'login-id',
          AUTH_GITHUB_SECRET: 'login-secret',
          AUTH_X_CLIENT_ID: 'login-id',
          AUTH_X_CLIENT_SECRET: 'login-secret',
        }),
      ).toThrow(/token is not set/i);
    },
  );

  it.each(['backup-a', 'backup-b'] as const)(
    'loads the configurable %s provider without code changes',
    (provider) => {
      const suffix = provider === 'backup-a' ? 'A' : 'B';
      expect(
        resolveCitationProvider('x', {
          CITATION_X_PROVIDER: provider,
          [`CITATION_BACKUP_${suffix}_URL`]: 'https://provider.example/citations',
          [`CITATION_BACKUP_${suffix}_TOKEN`]: 'provider-token',
        }),
      ).toEqual({
        id: provider,
        endpoint: 'https://provider.example/citations',
        token: 'provider-token',
      });
    },
  );

  it.each(['URL', 'TOKEN'] as const)('rejects a backup provider missing %s', (field) => {
    expect(() =>
      resolveCitationProvider('github', {
        CITATION_GITHUB_PROVIDER: 'backup-a',
        CITATION_BACKUP_A_URL: field === 'URL' ? undefined : 'https://provider.example/citations',
        CITATION_BACKUP_A_TOKEN: field === 'TOKEN' ? undefined : 'provider-token',
      }),
    ).toThrow(CitationConfigurationError);
  });

  it.each([
    'http://provider.example/citations',
    'https://user:password@provider.example/citations',
    'not-a-url',
  ])('rejects an unsafe backup endpoint %s', (endpoint) => {
    expect(() =>
      resolveCitationProvider('x', {
        CITATION_X_PROVIDER: 'backup-a',
        CITATION_BACKUP_A_URL: endpoint,
        CITATION_BACKUP_A_TOKEN: 'provider-token',
      }),
    ).toThrow(/HTTPS endpoint without credentials/);
  });
});
