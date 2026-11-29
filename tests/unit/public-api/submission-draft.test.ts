import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSubmissionDraft,
  getSubmissionDraftStorage,
  readSubmissionDraft,
  SUBMISSION_DRAFT_KEY,
  writeSubmissionDraft,
} from '@/components/public/submission-draft';

afterEach(() => vi.unstubAllGlobals());

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
}

const draft = {
  url: 'https://x.ai/bot/example',
  reason: 'Missing from the board',
  citationUrls: ['https://example.test/citation'],
};

describe('submission draft storage', () => {
  it('returns null when accessing window.sessionStorage itself throws', () => {
    vi.stubGlobal('window', {
      get sessionStorage() { throw new Error('storage blocked'); },
    });
    expect(getSubmissionDraftStorage()).toBeNull();
  });

  it('returns null when session storage is unavailable', () => {
    vi.stubGlobal('window', undefined);
    expect(getSubmissionDraftStorage()).toBeNull();
  });

  it('uses only the fixed session key and round-trips field values', () => {
    const storage = memoryStorage();
    expect(writeSubmissionDraft(storage, draft)).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(SUBMISSION_DRAFT_KEY, JSON.stringify(draft));
    expect(SUBMISSION_DRAFT_KEY).toBe('bothot:submission-draft:v1');
    expect(readSubmissionDraft(storage)).toEqual(draft);
  });

  it('strips unexpected authentication fields from stored JSON', () => {
    const storage = memoryStorage();
    storage.setItem(SUBMISSION_DRAFT_KEY, JSON.stringify({
      ...draft,
      session: { userId: 'private' },
      token: 'private',
      email: 'private@example.test',
    }));
    expect(readSubmissionDraft(storage)).toEqual(draft);
  });

  it('strips unexpected fields before writing', () => {
    const storage = memoryStorage();
    const withPrivateFields = {
      ...draft,
      token: 'private',
      session: { userId: 'private' },
    };
    expect(writeSubmissionDraft(storage, withPrivateFields)).toBe(true);
    expect(JSON.parse(storage.setItem.mock.calls[0][1])).toEqual(draft);
  });

  it.each([null, '{', 'null', '{"url":1}', '{"url":"x","reason":"x","citationUrls":[1]}'])(
    'ignores malformed stored draft %j',
    (raw) => {
      const storage = memoryStorage();
      storage.getItem.mockReturnValue(raw);
      expect(readSubmissionDraft(storage)).toBeNull();
    },
  );

  it('preserves an in-progress URL that is not valid yet', () => {
    const storage = memoryStorage();
    const partial = { url: 'https://x.ai/bot/', reason: '', citationUrls: [] };
    writeSubmissionDraft(storage, partial);
    expect(readSubmissionDraft(storage)).toEqual(partial);
  });

  it('rejects oversized drafts and citation lists', () => {
    const storage = memoryStorage();
    expect(writeSubmissionDraft(storage, { ...draft, reason: 'x'.repeat(201) })).toBe(false);
    expect(writeSubmissionDraft(storage, {
      ...draft,
      citationUrls: Array.from({ length: 6 }, (_, index) => `https://example.test/${index}`),
    })).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('survives storage quota failures', () => {
    const storage = memoryStorage();
    storage.setItem.mockImplementation(() => { throw new Error('quota'); });
    expect(writeSubmissionDraft(storage, draft)).toBe(false);
    expect(readSubmissionDraft(storage)).toBeNull();
  });

  it('survives storage read failures', () => {
    const storage = memoryStorage();
    storage.getItem.mockImplementation(() => { throw new Error('blocked'); });
    expect(readSubmissionDraft(storage)).toBeNull();
  });

  it('clears only the submission draft and survives removal failures', () => {
    const storage = memoryStorage();
    writeSubmissionDraft(storage, draft);
    clearSubmissionDraft(storage);
    expect(storage.removeItem).toHaveBeenCalledWith(SUBMISSION_DRAFT_KEY);
    expect(readSubmissionDraft(storage)).toBeNull();

    storage.removeItem.mockImplementation(() => { throw new Error('blocked'); });
    expect(() => clearSubmissionDraft(storage)).not.toThrow();
  });
});
