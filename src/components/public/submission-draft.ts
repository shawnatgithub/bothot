import { z } from 'zod';

export const SUBMISSION_DRAFT_KEY = 'bothot:submission-draft:v1';

const SubmissionDraftSchema = z.object({
  url: z.string(),
  reason: z.string().max(200),
  citationUrls: z.array(z.string()).max(5),
});

export type SubmissionDraft = z.infer<typeof SubmissionDraftSchema>;

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function getSubmissionDraftStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function readSubmissionDraft(storage: DraftStorage): SubmissionDraft | null {
  try {
    const raw = storage.getItem(SUBMISSION_DRAFT_KEY);
    if (raw === null) return null;
    const parsed = SubmissionDraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeSubmissionDraft(storage: DraftStorage, draft: SubmissionDraft): boolean {
  const parsed = SubmissionDraftSchema.safeParse(draft);
  if (!parsed.success) return false;
  try {
    storage.setItem(SUBMISSION_DRAFT_KEY, JSON.stringify(parsed.data));
    return true;
  } catch {
    return false;
  }
}

export function clearSubmissionDraft(storage: DraftStorage): void {
  try {
    storage.removeItem(SUBMISSION_DRAFT_KEY);
  } catch {
    return;
  }
}
