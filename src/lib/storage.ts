import 'server-only';

/**
 * Private object storage for audit raw configuration snapshots
 * (PRD §4.5 / D41). Objects live under `raw/{bot_id}/{version_id}`,
 * the bucket is private, and deletion is driven by
 * `bot_versions.raw_expires_at` — never by public access.
 *
 * The concrete provider (Supabase Storage or Cloudflare R2) follows the
 * database choice (§12 / D41) and is selected via STORAGE_DRIVER once the
 * week-1 decision is made. The in-memory driver exists only for local
 * development and tests.
 */
export interface RawObjectStorage {
  put(key: string, content: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
}

class InMemoryRawStorage implements RawObjectStorage {
  private readonly objects = new Map<string, string>();

  async put(key: string, content: string): Promise<void> {
    this.objects.set(key, content);
  }

  async get(key: string): Promise<string | null> {
    return this.objects.get(key) ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

export function getRawStorage(): RawObjectStorage {
  // Provider adapters (r2.ts / supabase.ts) are wired here in a later task
  // once the storage backend decision (§17.3 #8) is made.
  return new InMemoryRawStorage();
}

export function rawStorageKey(botId: string, versionId: string): string {
  return `raw/${botId}/${versionId}`;
}
