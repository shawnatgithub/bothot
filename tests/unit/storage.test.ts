import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRawStorage, rawStorageKey } from '../../src/lib/storage';

afterEach(() => vi.unstubAllEnvs());

describe('raw storage', () => {
  it('builds the private raw object path', () => {
    expect(rawStorageKey('bot-1', 'version-2')).toBe('raw/bot-1/version-2');
  });

  it('stores, retrieves, and deletes raw content in local memory', async () => {
    const storage = getRawStorage();
    const key = rawStorageKey('bot-1', 'version-2');

    await storage.put(key, 'private configuration');

    expect(await storage.get(key)).toBe('private configuration');
    expect(await storage.get('raw/bot-1/missing')).toBeNull();

    await storage.delete(key);

    expect(await storage.get(key)).toBeNull();
  });

  it('reuses the same local storage instance across callers', async () => {
    const key = rawStorageKey('bot-1', 'stable-version');
    await getRawStorage().put(key, 'private configuration');

    expect(await getRawStorage().get(key)).toBe('private configuration');
  });

  it('fails closed for unsupported storage drivers', () => {
    vi.stubEnv('STORAGE_DRIVER', 'r2');

    expect(() => getRawStorage()).toThrow('Private raw storage is not configured');
  });

  it('fails closed when production selects the local memory driver', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('STORAGE_DRIVER', 'memory');

    expect(() => getRawStorage()).toThrow('Private raw storage is not configured');
  });
});
