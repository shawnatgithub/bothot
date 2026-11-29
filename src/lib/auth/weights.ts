export type IdentityProvider = 'github' | 'x';

export interface AccountWeightInput {
  provider: IdentityProvider;
  accountCreatedAt: Date | null;
  githubPublicActivity: boolean;
}

const DAY_MS = 86_400_000;

export function calculateAccountWeight(
  { provider, accountCreatedAt, githubPublicActivity }: AccountWeightInput,
  now = new Date(),
): number {
  if (!accountCreatedAt) return 0.2;

  const ageMs = now.getTime() - accountCreatedAt.getTime();
  if (!Number.isFinite(ageMs) || ageMs < 0) return 0.2;

  const ageDays = ageMs / DAY_MS;
  if (provider === 'github') {
    if (ageDays < 30) return 0.2;
    if (ageDays <= 180 || !githubPublicActivity) return 0.6;
    return 1.0;
  }

  if (ageDays < 30) return 0.2;
  if (ageDays <= 365) return 0.6;
  return 1.0;
}

export function highestAccountWeight(weights: readonly number[]): number {
  return weights.length > 0 ? Math.max(...weights) : 0.2;
}
