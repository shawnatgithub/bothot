import type { Account, Profile } from 'next-auth';
import { describe, expect, it } from 'vitest';
import { extractOAuthIdentity } from '../../src/lib/auth/oauth-profile';
import { calculateAccountWeight, highestAccountWeight } from '../../src/lib/auth/weights';

const now = new Date('2026-11-24T00:00:00.000Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const daysAgoIso = (days: number) => daysAgo(days).toISOString();

function oauthAccount(provider: string, providerAccountId: string): Account {
  return {
    provider,
    providerAccountId,
    type: 'oauth',
  };
}

describe('calculateAccountWeight', () => {
  it.each([
    ['github', 29, true, 0.2],
    ['github', 30, false, 0.6],
    ['github', 180, true, 0.6],
    ['github', 181, true, 1.0],
    ['github', 181, false, 0.6],
    ['x', 29, false, 0.2],
    ['x', 30, false, 0.6],
    ['x', 365, false, 0.6],
    ['x', 366, false, 1.0],
  ] as const)('%s at %i days with activity=%s weighs %s', (provider, age, activity, expected) => {
    expect(
      calculateAccountWeight(
        {
          provider,
          accountCreatedAt: daysAgo(age),
          githubPublicActivity: activity,
        },
        now,
      ),
    ).toBe(expected);
  });

  it('uses the conservative weight for missing or future dates', () => {
    expect(
      calculateAccountWeight(
        { provider: 'github', accountCreatedAt: null, githubPublicActivity: true },
        now,
      ),
    ).toBe(0.2);
    expect(
      calculateAccountWeight(
        { provider: 'x', accountCreatedAt: daysAgo(-1), githubPublicActivity: false },
        now,
      ),
    ).toBe(0.2);
  });
});

describe('highestAccountWeight', () => {
  it('uses the highest identity weight and defaults to 0.2', () => {
    expect(highestAccountWeight([0.2, 0.6])).toBe(0.6);
    expect(highestAccountWeight([1.0, 0.2, 0.6])).toBe(1.0);
    expect(highestAccountWeight([])).toBe(0.2);
  });
});

describe('extractOAuthIdentity', () => {
  it('extracts a GitHub identity from stable account data and public profile fields', () => {
    const profile: Profile = {
      id: 999,
      login: 'octocat',
      created_at: daysAgoIso(400),
      public_repos: 2,
      public_gists: 0,
      two_factor_authentication: true,
    };

    expect(extractOAuthIdentity(oauthAccount('github', 'github-user-1'), profile, now)).toEqual({
      provider: 'github',
      providerUserId: 'github-user-1',
      handle: 'octocat',
      accountCreatedAt: daysAgo(400),
      accountWeight: 1.0,
      githubHasTwoFactor: true,
    });
  });

  it('maps the Auth.js twitter provider to the Prisma x provider', () => {
    const profile: Profile = {
      data: {
        id: 'x-user-1',
        username: 'x_user',
        created_at: daysAgoIso(200),
        profile_image_url: 'https://example.com/avatar.png',
      },
    };

    expect(extractOAuthIdentity(oauthAccount('twitter', 'x-user-1'), profile, now)).toEqual({
      provider: 'x',
      providerUserId: 'x-user-1',
      handle: 'x_user',
      accountCreatedAt: daysAgo(200),
      accountWeight: 0.6,
      githubHasTwoFactor: false,
    });
  });

  it('caps old GitHub accounts without confirmed public activity at 0.6', () => {
    const profile: Profile = {
      login: 'quiet-user',
      created_at: daysAgoIso(400),
      public_repos: 0,
      public_gists: 0,
      two_factor_authentication: false,
    };

    expect(extractOAuthIdentity(oauthAccount('github', 'github-user-2'), profile, now)).toMatchObject({
      accountWeight: 0.6,
      githubHasTwoFactor: false,
    });
  });

  it('keeps an identity with a conservative weight when its creation date is invalid', () => {
    const profile: Profile = {
      login: 'unknown-age',
      created_at: 'not-a-date',
      public_repos: 1,
    };

    expect(extractOAuthIdentity(oauthAccount('github', 'github-user-3'), profile, now)).toMatchObject({
      accountCreatedAt: null,
      accountWeight: 0.2,
    });
  });

  it.each([
    { username: 'x_user' },
    { id: '', username: 'x_user' },
    { id: 'different-x-user', username: 'x_user' },
  ])('rejects an X profile without the account stable ID: %j', (data) => {
    expect(
      extractOAuthIdentity(oauthAccount('twitter', 'x-user-2'), { data }, now),
    ).toBeNull();
  });

  it('rejects unsupported providers and profiles without a stable ID or handle', () => {
    expect(extractOAuthIdentity(oauthAccount('google', 'google-user-1'), { login: 'user' }, now)).toBeNull();
    expect(extractOAuthIdentity(oauthAccount('github', ''), { login: 'user' }, now)).toBeNull();
    expect(extractOAuthIdentity(oauthAccount('github', 'github-user-4'), { created_at: daysAgoIso(40) }, now)).toBeNull();
    expect(extractOAuthIdentity(oauthAccount('twitter', 'x-user-2'), { data: { id: 'x-profile-id' } }, now)).toBeNull();
  });
});
