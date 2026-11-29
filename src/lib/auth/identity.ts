import type { Account, Profile } from 'next-auth';
import type { UserRole } from '@/generated/prisma/enums';
import { prisma } from '@/lib/db';
import { extractOAuthIdentity } from './oauth-profile';
import { highestAccountWeight } from './weights';

export class IdentityAlreadyLinkedError extends Error {
  constructor() {
    super('This provider account is already linked to another user');
    this.name = 'IdentityAlreadyLinkedError';
  }
}

export class ProviderAlreadyLinkedError extends Error {
  constructor() {
    super('This user already has a different identity for this provider');
    this.name = 'ProviderAlreadyLinkedError';
  }
}

export class DeletedUserError extends Error {
  constructor() {
    super('The user account is unavailable');
    this.name = 'DeletedUserError';
  }
}

export class InvalidOAuthIdentityError extends Error {
  constructor() {
    super('The OAuth profile does not contain a stable identity');
    this.name = 'InvalidOAuthIdentityError';
  }
}

interface ResolveOAuthUserInput {
  account: Account;
  profile: Profile;
  linkUserId?: string;
}

export async function resolveOAuthUser({
  account,
  profile,
  linkUserId,
}: ResolveOAuthUserInput): Promise<{ id: string; role: UserRole }> {
  const extracted = extractOAuthIdentity(account, profile);
  if (!extracted) throw new InvalidOAuthIdentityError();

  const { provider, providerUserId, handle, accountCreatedAt, accountWeight } = extracted;
  const identityWhere = {
    provider_providerUserId: { provider, providerUserId },
  } as const;

  return prisma.$transaction(async (tx) => {
    const existingIdentity = await tx.userIdentity.findUnique({ where: identityWhere });

    if (linkUserId) {
      if (existingIdentity && existingIdentity.userId !== linkUserId) {
        throw new IdentityAlreadyLinkedError();
      }

      await tx.$queryRaw`SELECT id FROM users WHERE id = ${linkUserId} FOR UPDATE`;
      const targetUser = await tx.user.findUnique({ where: { id: linkUserId } });
      if (!targetUser || targetUser.deletedAt) throw new DeletedUserError();

      const lockedIdentity = await tx.userIdentity.findUnique({ where: identityWhere });
      if (lockedIdentity && lockedIdentity.userId !== linkUserId) {
        throw new IdentityAlreadyLinkedError();
      }

      const providerIdentity = await tx.userIdentity.findFirst({
        where: { userId: linkUserId, provider },
        select: { providerUserId: true },
      });
      if (providerIdentity && providerIdentity.providerUserId !== providerUserId) {
        throw new ProviderAlreadyLinkedError();
      }

      if (lockedIdentity) {
        await tx.userIdentity.update({
          where: { id: lockedIdentity.id },
          data: { handle, accountCreatedAt, accountWeight },
        });
      } else {
        await tx.userIdentity.create({
          data: {
            userId: linkUserId,
            provider,
            providerUserId,
            handle,
            accountCreatedAt,
            accountWeight,
          },
        });
      }

      return { id: targetUser.id, role: targetUser.role };
    }

    if (!existingIdentity) {
      const user = await tx.user.create({
        data: {
          identities: {
            create: {
              provider,
              providerUserId,
              handle,
              accountCreatedAt,
              accountWeight,
            },
          },
        },
        include: { identities: true },
      });
      return { id: user.id, role: user.role };
    }

    const owner = await tx.user.findUnique({ where: { id: existingIdentity.userId } });
    if (!owner || owner.deletedAt) throw new DeletedUserError();

    await tx.userIdentity.update({
      where: { id: existingIdentity.id },
      data: { handle, accountCreatedAt, accountWeight },
    });

    return { id: owner.id, role: owner.role };
  });
}

export async function getUserAccountWeight(userId: string): Promise<number> {
  const result = await prisma.userIdentity.aggregate({
    where: { userId },
    _max: { accountWeight: true },
  });
  return highestAccountWeight(
    result._max.accountWeight === null ? [] : [result._max.accountWeight],
  );
}
