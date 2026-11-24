import { describe, expect, it } from 'vitest';
import { getRawStorage, rawStorageKey } from '../../src/lib/storage';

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
});
