import type { Account, Profile } from 'next-auth';
import { calculateAccountWeight, type IdentityProvider } from './weights';

export interface ExtractedOAuthIdentity {
  provider: IdentityProvider;
  providerUserId: string;
  handle: string;
  accountCreatedAt: Date | null;
  accountWeight: number;
  githubHasTwoFactor: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  if (typeof value !== 'string' && typeof value !== 'number') return null;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function readHandle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const handle = value.trim();
  return handle.length > 0 ? handle : null;
}

export function extractOAuthIdentity(
  account: Account,
  profile: Profile,
  now = new Date(),
): ExtractedOAuthIdentity | null {
  if (!account.providerAccountId) return null;

  if (account.provider === 'github') {
    const handle = readHandle(profile.login);
    if (!handle) return null;

    const accountCreatedAt = parseDate(profile.created_at);
    const githubPublicActivity =
      (typeof profile.public_repos === 'number' && profile.public_repos > 0) ||
      (typeof profile.public_gists === 'number' && profile.public_gists > 0);

    return {
      provider: 'github',
      providerUserId: account.providerAccountId,
      handle,
      accountCreatedAt,
      accountWeight: calculateAccountWeight(
        { provider: 'github', accountCreatedAt, githubPublicActivity },
        now,
      ),
      githubHasTwoFactor: profile.two_factor_authentication === true,
    };
  }

  if (account.provider === 'twitter' && isRecord(profile.data)) {
    if (
      typeof profile.data.id !== 'string' ||
      profile.data.id !== account.providerAccountId
    ) {
      return null;
    }
    const handle = readHandle(profile.data.username);
    if (!handle) return null;

    const accountCreatedAt = parseDate(profile.data.created_at);
    return {
      provider: 'x',
      providerUserId: account.providerAccountId,
      handle,
      accountCreatedAt,
      accountWeight: calculateAccountWeight(
        { provider: 'x', accountCreatedAt, githubPublicActivity: false },
        now,
      ),
      githubHasTwoFactor: false,
    };
  }

  return null;
}
