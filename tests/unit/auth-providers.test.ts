import { describe, expect, it } from 'vitest';
import { buildAuthProviders } from '../../src/lib/auth/providers';

function rawProvider(providers: ReturnType<typeof buildAuthProviders>, id: string) {
  const provider = providers.find(
    (candidate) => typeof candidate === 'object' && 'id' in candidate && candidate.id === id,
  );
  expect(provider).toBeDefined();
  return provider as {
    id: string;
    checks?: string[];
    options?: Record<string, unknown>;
  };
}

describe('buildAuthProviders', () => {
  it('configures GitHub with only the read:user scope', () => {
    const providers = buildAuthProviders({
      AUTH_GITHUB_ID: 'github-id',
      AUTH_GITHUB_SECRET: 'github-secret',
    });

    expect(rawProvider(providers, 'github').options).toMatchObject({
      clientId: 'github-id',
      clientSecret: 'github-secret',
      authorization: { params: { scope: 'read:user' } },
    });
  });

  it('configures X with only users.read and PKCE/state checks', () => {
    const providers = buildAuthProviders({
      AUTH_X_CLIENT_ID: 'x-id',
      AUTH_X_CLIENT_SECRET: 'x-secret',
    });
    const x = rawProvider(providers, 'twitter');

    expect(x.checks).toEqual(['pkce', 'state']);
    expect(x.options).toMatchObject({
      clientId: 'x-id',
      clientSecret: 'x-secret',
      authorization: {
        url: 'https://x.com/i/oauth2/authorize',
        params: { scope: 'users.read' },
      },
      userinfo: 'https://api.x.com/2/users/me?user.fields=created_at,profile_image_url',
    });
  });

  it('omits a provider unless both credentials are present', () => {
    expect(
      buildAuthProviders({ AUTH_GITHUB_ID: 'github-id', AUTH_GITHUB_SECRET: '' }).map(
        (provider) => (typeof provider === 'object' && 'id' in provider ? provider.id : null),
      ),
    ).not.toContain('github');
    expect(
      buildAuthProviders({ AUTH_X_CLIENT_ID: '', AUTH_X_CLIENT_SECRET: 'x-secret' }).map(
        (provider) => (typeof provider === 'object' && 'id' in provider ? provider.id : null),
      ),
    ).not.toContain('twitter');
    expect(buildAuthProviders({})).toEqual([]);
  });
});
