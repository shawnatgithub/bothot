import { describe, expect, it, vi } from 'vitest';
import { acquireAdvisoryLock } from '@/lib/public-api/locks';

describe('acquireAdvisoryLock', () => {
  it('executes one transaction-scoped advisory lock query for the namespace', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const client = { $queryRaw: queryRaw } as never;

    await acquireAdvisoryLock(client, 'submission:user-1:2026-11-25');

    expect(queryRaw).toHaveBeenCalledTimes(1);
    const [strings, namespace] = queryRaw.mock.calls[0];
    expect(strings).toEqual([
      'SELECT pg_advisory_xact_lock(hashtextextended(',
      ', 0))',
    ]);
    expect(namespace).toBe('submission:user-1:2026-11-25');
  });

  it('propagates lock failures so the surrounding transaction can roll back', async () => {
    const failure = new Error('database unavailable');
    const client = { $queryRaw: vi.fn().mockRejectedValue(failure) } as never;

    await expect(acquireAdvisoryLock(client, 'appeal:bot-1')).rejects.toBe(failure);
  });
});
