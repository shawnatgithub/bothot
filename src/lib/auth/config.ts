import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import type { DefaultSession, NextAuthConfig } from 'next-auth';
import type { AuthProvider, UserRole } from '@/generated/prisma/enums';
import {
  LINK_TICKET_COOKIE,
  type ResolvedLinkTicket,
  verifyLinkTicket,
} from './link-ticket';
import {
  DeletedUserError,
  IdentityAlreadyLinkedError,
  InvalidOAuthIdentityError,
  ProviderAlreadyLinkedError,
  resolveOAuthUser,
} from './identity';
import { buildAuthProviders } from './providers';

declare module 'next-auth' {
  interface User {
    role?: UserRole;
    identityLinked?: boolean;
    linkSessionId?: string;
    linkAuthProvider?: AuthProvider;
    linkGithub2fa?: boolean;
    linkGithub2faCheckedAt?: number | null;
  }

  interface Session {
    user: {
      id: string;
      sessionId: string;
      role: UserRole;
      authProvider: AuthProvider;
      github2fa: boolean;
      github2faCheckedAt: number | null;
    } & DefaultSession['user'];
  }
}

interface AuthToken {
  id?: string;
  sessionId?: string;
  role?: UserRole;
  authProvider?: AuthProvider;
  github2fa?: boolean;
  github2faCheckedAt?: number | null;
}

function isKnownRole(role: UserRole): boolean {
  return role === 'user' || role === 'ops' || role === 'reviewer' || role === 'admin';
}

function isKnownAuthProvider(provider: AuthProvider): boolean {
  return provider === 'github' || provider === 'x';
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function validCheckedAt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export const authConfig: NextAuthConfig = {
  providers: buildAuthProviders(process.env),
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: {
    strategy: 'jwt',
    maxAge: 60 * 60 * 24 * 7,
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || !profile) return false;

      const cookieStore = await cookies();
      const ticket = cookieStore.get(LINK_TICKET_COOKIE)?.value;
      let linkUserId: string | undefined;
      let verifiedLink: ResolvedLinkTicket | null = null;
      if (ticket !== undefined) {
        const { auth } = await import('@/lib/auth');
        const currentSession = await auth();
        if (
          !currentSession?.user.id ||
          !isSessionId(currentSession.user.sessionId)
        ) {
          return false;
        }

        verifiedLink = await verifyLinkTicket(
          ticket,
          account.provider,
          currentSession.user.sessionId,
        );
        if (
          !verifiedLink ||
          verifiedLink.userId !== currentSession.user.id ||
          verifiedLink.sessionId !== currentSession.user.sessionId
        ) {
          return false;
        }
        linkUserId = verifiedLink.userId;
      }

      let resolved: { id: string; role: UserRole };
      try {
        resolved = await resolveOAuthUser({
          account,
          profile,
          ...(linkUserId ? { linkUserId } : {}),
        });
      } catch (error) {
        if (
          error instanceof IdentityAlreadyLinkedError ||
          error instanceof ProviderAlreadyLinkedError ||
          error instanceof DeletedUserError ||
          error instanceof InvalidOAuthIdentityError
        ) {
          return false;
        }
        throw error;
      }

      if (!isKnownRole(resolved.role)) return false;
      if (!linkUserId) {
        if (resolved.role !== 'user' && account.provider !== 'github') return false;
        if (resolved.role === 'admin' && profile.two_factor_authentication !== true) return false;
      }

      user.id = resolved.id;
      user.role = resolved.role;
      user.identityLinked = linkUserId !== undefined;
      if (verifiedLink) {
        user.linkSessionId = verifiedLink.sessionId;
        user.linkAuthProvider = verifiedLink.authProvider;
        user.linkGithub2fa =
          verifiedLink.authProvider === 'github' && verifiedLink.github2faCheckedAt !== null;
        user.linkGithub2faCheckedAt = verifiedLink.github2faCheckedAt;
      }
      return true;
    },

    async jwt({ token, user, account, profile }) {
      const currentToken = token as typeof token & AuthToken;
      if (user && account) {
        if (user.identityLinked) {
          if (
            !user.linkAuthProvider ||
            !isKnownAuthProvider(user.linkAuthProvider) ||
            !isSessionId(user.linkSessionId)
          ) {
            return null;
          }

          const github2fa =
            user.linkAuthProvider === 'github' && user.linkGithub2fa === true;
          const github2faCheckedAt = github2fa ? user.linkGithub2faCheckedAt : null;
          if (github2fa && !validCheckedAt(github2faCheckedAt)) return null;

          return {
            sub: user.id,
            id: user.id,
            sessionId: user.linkSessionId,
            role: user.role,
            authProvider: user.linkAuthProvider,
            github2fa,
            github2faCheckedAt: github2fa ? github2faCheckedAt : null,
          };
        }

        const authProvider: AuthProvider =
          account.provider === 'twitter' ? 'x' : 'github';
        const github2fa =
          authProvider === 'github' && profile?.two_factor_authentication === true;

        return {
          sub: user.id,
          id: user.id,
          sessionId: randomUUID(),
          role: user.role,
          authProvider,
          github2fa,
          github2faCheckedAt: github2fa ? Date.now() : null,
        };
      }

      if (!isSessionId(currentToken.sessionId)) return null;

      return {
        sub: currentToken.sub,
        id: currentToken.id,
        sessionId: currentToken.sessionId,
        role: currentToken.role,
        authProvider: currentToken.authProvider,
        github2fa: currentToken.github2fa === true,
        github2faCheckedAt: validCheckedAt(currentToken.github2faCheckedAt)
          ? currentToken.github2faCheckedAt
          : null,
      };
    },

    async session({ session, token }) {
      const currentToken = token as typeof token & AuthToken;
      if (
        !currentToken.id ||
        !isSessionId(currentToken.sessionId) ||
        !currentToken.role ||
        !currentToken.authProvider
      ) {
        return { expires: session.expires };
      }

      const github2faCheckedAt = validCheckedAt(currentToken.github2faCheckedAt)
        ? currentToken.github2faCheckedAt
        : null;
      return {
        expires: session.expires,
        user: {
          id: currentToken.id,
          sessionId: currentToken.sessionId,
          role: currentToken.role,
          authProvider: currentToken.authProvider,
          github2fa: currentToken.github2fa === true && github2faCheckedAt !== null,
          github2faCheckedAt,
        },
      };
    },
  },
};
