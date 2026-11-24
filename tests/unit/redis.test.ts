import { afterEach, describe, expect, it, vi } from 'vitest';

const globalForRedis = globalThis as typeof globalThis & {
  upstashRedis?: unknown;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  delete globalForRedis.upstashRedis;
});

describe('getRedis', () => {
  it.each([
    { url: '', token: '' },
    { url: 'https://example.upstash.io', token: '' },
    { url: '', token: 'test-token' },
  ])('returns null when REST credentials are incomplete', async ({ url, token }) => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', url);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', token);
    const { getRedis } = await import('../../src/lib/redis');

    expect(getRedis()).toBeNull();
  });

  it('creates and reuses a client when REST credentials are configured', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    const { getRedis } = await import('../../src/lib/redis');

    const client = getRedis();

    expect(client).not.toBeNull();
    expect(getRedis()).toBe(client);
  });
});
