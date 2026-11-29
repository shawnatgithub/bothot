import GitHub from 'next-auth/providers/github';
import Twitter from 'next-auth/providers/twitter';
import type { Provider } from 'next-auth/providers';

export function buildAuthProviders(env: NodeJS.ProcessEnv): Provider[] {
  const providers: Provider[] = [];

  if (env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET) {
    providers.push(
      GitHub({
        clientId: env.AUTH_GITHUB_ID,
        clientSecret: env.AUTH_GITHUB_SECRET,
        authorization: { params: { scope: 'read:user' } },
      }),
    );
  }

  if (env.AUTH_X_CLIENT_ID && env.AUTH_X_CLIENT_SECRET) {
    providers.push(
      Twitter({
        clientId: env.AUTH_X_CLIENT_ID,
        clientSecret: env.AUTH_X_CLIENT_SECRET,
        name: 'X',
        authorization: {
          url: 'https://x.com/i/oauth2/authorize',
          params: { scope: 'users.read' },
        },
        userinfo: 'https://api.x.com/2/users/me?user.fields=created_at,profile_image_url',
      }),
    );
  }

  return providers;
}
