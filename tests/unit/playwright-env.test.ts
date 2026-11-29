import { describe, expect, it } from 'vitest';
import { buildPlaywrightWebServerEnv } from '../e2e/playwright-env';

const TEST_DATABASE_URL = 'postgresql://postgres:test@127.0.0.1:5432/bothot_e2e';

describe('buildPlaywrightWebServerEnv', () => {
  it('preserves only an explicitly approved loopback test database', () => {
    const env = buildPlaywrightWebServerEnv({ DATABASE_URL: TEST_DATABASE_URL });

    expect(env.DATABASE_URL).toBe(TEST_DATABASE_URL);
  });

  it('uses an inert loopback test database when no database is supplied', () => {
    const env = buildPlaywrightWebServerEnv({});

    expect(env.DATABASE_URL).toBe('postgresql://postgres:test@127.0.0.1:1/bothot_e2e');
  });

  it.each([
    'postgresql://postgres:test@db.example/bothot_e2e',
    'postgresql://postgres:test@127.0.0.1:5432/bothot_production',
    'postgresql://postgres:test@127.0.0.1:5432/bothot_e2e?host=db.example',
    'https://127.0.0.1:5432/bothot_e2e',
  ])('rejects an unsafe inherited database before server startup: %s', (databaseUrl) => {
    expect(() => buildPlaywrightWebServerEnv({ DATABASE_URL: databaseUrl })).toThrow(
      /^T-10 E2E (?:requires|refuses)/,
    );
  });

  it('uses synthetic auth configuration and blanks inherited provider credentials', () => {
    const env = buildPlaywrightWebServerEnv({
      DATABASE_URL: TEST_DATABASE_URL,
      AUTH_SECRET: 'inherited-production-secret',
      AUTH_GITHUB_ID: 'inherited-github-id',
      AUTH_GITHUB_SECRET: 'inherited-github-secret',
      AUTH_X_CLIENT_ID: 'inherited-x-id',
      AUTH_X_CLIENT_SECRET: 'inherited-x-secret',
      UPSTASH_REDIS_REST_URL: 'https://redis.example',
      UPSTASH_REDIS_REST_TOKEN: 'inherited-redis-token',
      CRON_SECRET: 'inherited-cron-secret',
      GITHUB_CITATION_TOKEN: 'inherited-github-token',
      X_DATA_BEARER_TOKEN: 'inherited-x-token',
      CITATION_BACKUP_A_URL: 'https://adapter.example',
      CITATION_BACKUP_A_TOKEN: 'inherited-backup-token',
      RESEND_API_KEY: 'inherited-email-key',
      R2_ACCESS_KEY_ID: 'inherited-storage-id',
      R2_SECRET_ACCESS_KEY: 'inherited-storage-secret',
    });

    expect(env.AUTH_SECRET).toBe('t10-e2e-only-synthetic-auth-secret-000000000000');
    expect(env.TRACKING_HASH_SECRET).toBe('t10-e2e-only-synthetic-tracking-secret-0000000');
    expect(env).toMatchObject({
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
      RESEND_API_KEY: '',
      R2_ACCESS_KEY_ID: '',
      R2_SECRET_ACCESS_KEY: '',
      SENTRY_DSN: '',
      NEXT_PUBLIC_SENTRY_DSN: '',
      SENTRY_AUTH_TOKEN: '',
      STORAGE_DRIVER: 'memory',
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
    });
  });

  it('blanks unknown inherited credentials and unsafe Node injection settings', () => {
    const env = buildPlaywrightWebServerEnv({
      PATH: 'C:\\project-tools',
      SystemRoot: 'C:\\Windows',
      UNKNOWN_SERVICE_TOKEN: 'inherited-token',
      NODE_OPTIONS: '--require inherited-hook.js',
      NEXT_PUBLIC_SITE_URL: 'https://production.example',
    });

    expect(env.PATH).toBe('C:\\project-tools');
    expect(env.SystemRoot).toBe('C:\\Windows');
    expect(env.UNKNOWN_SERVICE_TOKEN).toBe('');
    expect(env.NODE_OPTIONS).toBe('');
    expect(env.NEXT_PUBLIC_SITE_URL).toBe('http://127.0.0.1:3000');
  });
});
