import { describe, expect, it, beforeEach, vi } from 'vitest';
import { NEWS_NOW } from '../../fixtures/news';

const boundary = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  prisma: {
    newsArticle: { findMany: boundary.findMany },
  },
}));

import { getOfficialNews, NEWS_STALE_AFTER_MS } from '@/lib/news/store';

function articleRow(overrides: Record<string, unknown> = {}) {
  return {
    canonicalKey: 'https://openai.com/news/agent-automation/',
    url: 'https://openai.com/news/agent-automation/',
    title: 'New agent automation tools',
    summary: 'OpenAI describes new tools for agent automation.',
    imageUrl: null,
    author: null,
    publishedAt: new Date('2026-11-23T10:00:00.000Z'),
    fetchedAt: new Date('2026-11-24T12:00:00.000Z'),
    language: 'en',
    source: { name: 'OpenAI', siteUrl: 'https://openai.com/' },
    ...overrides,
  };
}

beforeEach(() => {
  boundary.findMany.mockReset();
});

describe('getOfficialNews (database-backed)', () => {
  it('returns an explicit empty state when no approved articles exist', async () => {
    boundary.findMany.mockResolvedValueOnce([]);

    await expect(getOfficialNews({ now: () => NEWS_NOW })).resolves.toEqual({
      status: 'empty',
      items: [],
      refreshedAt: null,
      stale: false,
    });
    expect(boundary.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'approved' }, take: 6 }),
    );
  });

  it('maps database rows to the public DTO with deterministic ids', async () => {
    boundary.findMany.mockResolvedValueOnce([
      articleRow({
        imageUrl: 'https://cdn.openai.com/cover.png',
        author: 'OpenAI team',
      }),
      articleRow({
        canonicalKey: 'https://github.blog/changelog/copilot-agent/',
        url: 'https://github.blog/changelog/copilot-agent/',
        title: 'Copilot agent update',
        summary: null,
        source: { name: 'GitHub Changelog', siteUrl: null },
      }),
    ]);

    const view = await getOfficialNews({ now: () => NEWS_NOW });

    expect(view.status).toBe('ready');
    expect(view.refreshedAt).toBe('2026-11-24T12:00:00.000Z');
    expect(view.stale).toBe(false);
    expect(view.items).toHaveLength(2);
    expect(view.items[0]).toMatchObject({
      title: 'New agent automation tools',
      sourceName: 'OpenAI',
      sourceUrl: 'https://openai.com/',
      articleUrl: 'https://openai.com/news/agent-automation/',
      imageUrl: 'https://cdn.openai.com/cover.png',
      author: 'OpenAI team',
    });
    expect(view.items[1]).toMatchObject({
      sourceUrl: 'https://github.blog',
      summary: '',
    });
    expect(view.items[1].imageUrl).toBeUndefined();
    for (const item of view.items) {
      expect(item.id).toMatch(/^news_[A-Za-z0-9_-]{16,64}$/);
    }
  });

  it('marks the view stale when the last fetch is older than the stale window', async () => {
    boundary.findMany.mockResolvedValueOnce([
      articleRow({ fetchedAt: new Date(NEWS_NOW.getTime() - NEWS_STALE_AFTER_MS - 1000) }),
    ]);

    const view = await getOfficialNews({ now: () => NEWS_NOW });
    expect(view.stale).toBe(true);
  });

  it('clamps the requested limit into the 1..20 contract range', async () => {
    boundary.findMany.mockResolvedValueOnce([]);
    await getOfficialNews({ limit: 99 });
    expect(boundary.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 6 }));

    boundary.findMany.mockClear();
    boundary.findMany.mockResolvedValueOnce([]);
    await getOfficialNews({ limit: 12 });
    expect(boundary.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 12 }));
  });

  it('degrades to unavailable when the database read fails', async () => {
    boundary.findMany.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(getOfficialNews()).resolves.toEqual({
      status: 'unavailable',
      items: [],
      refreshedAt: null,
      stale: false,
    });
  });
});
