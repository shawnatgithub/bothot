import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ prisma: {} }));

import * as newsIndex from '@/lib/news';

describe('news barrel exports', () => {
  it('exposes the public news API surface', () => {
    expect(typeof newsIndex.getOfficialNews).toBe('function');
    expect(typeof newsIndex.refreshOfficialNews).toBe('function');
    expect(typeof newsIndex.classifyNewsTopic).toBe('function');
    expect(typeof newsIndex.resolveNewsTopic).toBe('function');
    expect(newsIndex.NEWS_STALE_AFTER_MS).toBe(6 * 60 * 60 * 1000);
    expect(new newsIndex.NewsCollectionError('invalid_xml').code).toBe('invalid_xml');
  });
});
