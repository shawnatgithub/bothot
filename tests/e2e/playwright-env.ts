import { validateConnectionString } from './database-url';

export const LOCAL_ORIGIN = 'http://127.0.0.1:3000';

// Defaults to 3000; E2E_PORT only lets a local run avoid a port another
// worktree already holds. CI always uses the default.
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3000);

export const e2eOrigin = (port: number = E2E_PORT) => `http://127.0.0.1:${port}`;

export type PlaywrightMode = 'development' | 'production';

const SAFE_INHERITED_KEYS = new Set([
  'ALLUSERSPROFILE',
  'APPDATA',
  'COMSPEC',
  'HOME',
  'HOMEDRIVE',
  'HOMEPATH',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LOCALAPPDATA',
  'NUMBER_OF_PROCESSORS',
  'OS',
  'PATH',
  'PATHEXT',
  'PROCESSOR_ARCHITECTURE',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PUBLIC',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'TZ',
  'USERPROFILE',
  'WINDIR',
]);

export function buildPlaywrightWebServerEnv(
  inherited: NodeJS.ProcessEnv,
  mode: PlaywrightMode = 'development',
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(inherited)) {
    env[key] = SAFE_INHERITED_KEYS.has(key.toUpperCase()) ? value ?? '' : '';
  }

  const databaseUrl = validateConnectionString(
    inherited.DATABASE_URL?.trim() || 'postgresql://postgres:test@127.0.0.1:1/bothot_e2e',
  );

  return {
    ...env,
    DATABASE_URL: databaseUrl,
    NEXT_PUBLIC_SITE_URL: e2eOrigin(),
    NEXT_PUBLIC_CONTACT_EMAIL: '',
    NODE_ENV: mode === 'production' ? 'production' : 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    AUTH_SECRET: 't10-e2e-only-synthetic-auth-secret-000000000000',
    TRACKING_HASH_SECRET: 't10-e2e-only-synthetic-tracking-secret-0000000',
    AUTH_GITHUB_ID: '',
    AUTH_GITHUB_SECRET: '',
    AUTH_X_CLIENT_ID: '',
    AUTH_X_CLIENT_SECRET: '',
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: '',
    CRON_SECRET: '',
    GITHUB_CITATION_TOKEN: '',
    X_DATA_BEARER_TOKEN: '',
    CITATION_BACKUP_A_URL: '',
    CITATION_BACKUP_A_TOKEN: '',
    CITATION_BACKUP_B_URL: '',
    CITATION_BACKUP_B_TOKEN: '',
    SENTRY_AUTH_TOKEN: '',
    SENTRY_DSN: '',
    NEXT_PUBLIC_SENTRY_DSN: '',
    RESEND_API_KEY: '',
    R2_ACCESS_KEY_ID: '',
    R2_SECRET_ACCESS_KEY: '',
    STORAGE_DRIVER: 'memory',
  };
}
