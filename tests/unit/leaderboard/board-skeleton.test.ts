import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => `board:${key}` }));

import { BoardSkeleton } from '@/components/public/leaderboard/board-states';

describe('BoardSkeleton', () => {
  it('occupies the same box as a rendered bot card so the list does not shift', () => {
    const markup = renderToStaticMarkup(createElement(BoardSkeleton));

    // BotCard 的外框：rounded-xl + border-neutral-200 + bg-white p-4 shadow-sm。
    expect(markup).toContain('md:grid-cols-2');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('role="status"');
    const cells = markup.match(/<div aria-hidden="true" class="[^"]+"/g) ?? [];
    expect(cells.length).toBeGreaterThanOrEqual(6);
    for (const cell of cells) {
      expect(cell).toContain('min-h-48');
      expect(cell).toContain('bg-white');
      expect(cell).toContain('p-4');
      expect(cell).toContain('shadow-sm');
    }
  });
});
