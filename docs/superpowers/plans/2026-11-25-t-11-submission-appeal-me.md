# T-11 Submission, Appeal, and Account Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver bilingual submission and author-appeal journeys plus a tabbed `/me` account center, including safe login return, tab-local drafts, personal data APIs, and transactional ordinary-user account deletion with PII scrubbing.

**Architecture:** Next.js server pages remain session-free and render `noindex` client islands inside T-08's shared Auth.js `SessionProvider` and `LoginDialogProvider`; browser code calls only same-origin `/api/v1/**` endpoints. Thin Route Handlers reuse `requirePermission`, exact-Origin checks, Zod contracts, and sanitized public errors, while `src/lib/public-api/account.ts` owns `/me` reads and the single soft-delete transaction. Existing submission, appeal, bookmark, detail, shared browser-client, risk-badge, and Auth.js account-link APIs are reused rather than reimplemented.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3.1, TypeScript 5.9.3 strict, Tailwind CSS 4.3.5, next-intl 4.16.0, Auth.js 5.0.0-beta.32, Prisma 7.10.1/PostgreSQL, Zod 4.6.7, Vitest 5.1.1, Playwright 1.65.1 Chromium.

**Spec:** `D:\Codex\BotHot\docs\superpowers\specs\2026-11-25-t-08-t-12-frontend-design.md`, especially §§1–4, 8, and 10–13.

## Global Constraints

- Implement only T-11, after T-08, T-09, and T-10. The user has explicitly authorized the additive changes to `src/types/api-contract.ts`, `src/lib/public-api/account.ts`, `src/lib/public-api/client.ts`, `src/lib/rbac.ts`, `src/app/api/v1/me/route.ts`, and `src/app/api/v1/me/account/route.ts`, plus the frontend files listed below.
- Consume T-08's `sanitizeCallbackPath`, `useLoginDialog`, shared dialog, `SessionProvider`, and shell-owned `<main id="main-content">`; consume T-09's `RiskBadge` and T-10's shared browser client and `botDetailFixture`. Preserve every existing shared-client export and do not create a second login dialog, callback sanitizer, session provider, Playwright configuration, or E2E script.
- Do not modify `prisma/schema.prisma`, `src/lib/auth/config.ts`, `src/lib/auth.ts`, any Auth.js session/token model, `src/app/[locale]/layout.tsx`, `playwright.config.ts`, `package.json`, `AGENTS.md`, `ARCHITECTURE.md`, or `STATE_MACHINES.md`.
- Reuse the current shared worktree. Do not create another worktree, read or print real `.env` files or credentials, call external services, install dependencies or browsers globally, alter Windows/network settings, deploy, push, or create a Git commit.
- Add no dependencies. Reuse the shared `test:e2e` script, T-10 Chromium configuration, installed browser, and existing project-local loopback PostgreSQL via `DATABASE_URL`. Test helpers may load the existing project environment at runtime without printing it, must reject non-loopback hosts, and use only uniquely named fixtures with guaranteed cleanup; never create a database/service or substitute production credentials.
- All `/api/v1/**` responses use `Cache-Control: no-store`. Browser requests use relative same-origin URLs, `credentials: 'same-origin'`, and `cache: 'no-store'`.
- Submission drafts use only `sessionStorage` under the exact key `bothot:submission-draft:v1`; never store Session data, tokens, email, or authentication material in the draft, URL, localStorage, or logs.
- Submission fields remain governed by `CreateSubmissionSchema`: official HTTPS `x.ai/bot/...` URL, optional reason at most 200 characters, and at most 5 citation URLs. The server remains authoritative.
- Appeal fields remain governed by `CreateAppealSchema`: `botId`, 1–20 unique rule IDs, reason 10–2000 characters, optional email, and at most 5 attachment URLs. No file upload is implemented.
- Existing appeal policy remains authoritative: matching X author identity, no second open appeal for the Bot, current-version/intersecting-rule upheld cooldown of 30 days, and a server-generated due date 7 days after opening.
- `/me` uses `MeQuerySchema` defaults `locale='en'`, `page=1`, `pageSize=50`, with `pageSize` capped at 50. It returns only the Session user's identity, profile, and paginated active vote records, including votes on archived but not taken-down Bots; bookmarks, submissions, and appeals continue to use their existing GET APIs.
- Account deletion requires exact same-origin, a valid Session, `requirePermission('account.delete')`, and `{ confirmation: 'DELETE', sessionId }`. The server rechecks that `sessionId` matches the current Session after authorization; a mismatch returns 409 without deleting or clearing cookies. Only a database role of exactly `user` may execute it; `ops`, `reviewer`, and `admin` receive 403.
- Account deletion is one soft-delete/PII-scrub transaction. Retain the User row, role, creation time, de-identified review references, statuses, timestamps, public appeal outcomes, and de-identified aggregates. Do not claim physical erasure of all pseudonymous records.
- Public DTOs and client logs must never contain `rawStorageKey`, `raw_storage_key`, `raw/`, prompts, `SKILL.md`, private configuration, appeal attachment URLs, contact email, or unredacted submission/appeal reasons.
- Keep shared server layouts free of `auth()` and user-specific data. `/submit`, `/appeal/[slug]`, and `/me` set `robots: { index: false, follow: false }`.
- Do not add guarantee wording. Risk labels, if referenced by shared components, always include both icon and text. Do not use Grok logos or official brand colors.
- Dates are emitted as ISO/UTC by services and formatted only with an explicit UTC `Intl.DateTimeFormat`; never depend on the browser's local time zone.
- Start every new Core/API behavior with a failing Vitest test and observe the named RED result. Keep all existing 90% line/function/statement/branch coverage thresholds; do not add jsdom or React Testing Library.
- Chromium E2E must mock every write, OAuth return, Session response, and personal read; block non-local browser requests and use only `127.0.0.1`. No real account or production data may be changed.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/types/api-contract.ts` | Add only `MeQuerySchema`, `MeDTO`, `DeleteAccountSchema`, and `DeleteAccountResponseDTO` |
| `src/lib/rbac.ts` | Add only the `account.delete` permission to the existing user permission set |
| `src/lib/public-api/account.ts` | Session-scoped `/me` DTO assembly and atomic account soft delete/scrub |
| `src/lib/public-api/client.ts` | Add `apiRequest`/`isAbortError` and harden the existing T-09/T-10 same-origin client without removing exports |
| `src/components/public/submission-draft.ts` | Pure draft validation plus guarded sessionStorage access/read/write/clear |
| `src/components/public/SubmissionForm.tsx` | Draft-preserving submission form and result/error states |
| `src/components/public/AppealForm.tsx` | Detail-driven appeal eligibility, cooldown/open states, and submission |
| `src/components/public/MeView.tsx` | Account header, four tabs, existing-API lists, identity linking, and deletion confirmation |
| `src/app/[locale]/submit/page.tsx` | Session-free `noindex` submission page |
| `src/app/[locale]/appeal/[slug]/page.tsx` | Session-free `noindex` appeal page |
| `src/app/[locale]/me/page.tsx` | Session-free `noindex` account page |
| `src/app/api/v1/me/route.ts` | Authenticated, user-scoped `GET /api/v1/me` |
| `src/app/api/v1/me/account/route.ts` | Same-origin authenticated `DELETE /api/v1/me/account` |
| `messages/en.json`, `messages/zh.json` | T-11 common, error, submission, appeal, and account copy; T-08 retains login copy |
| `tests/unit/public-api/contracts.test.ts` | Add contract boundary tests |
| `tests/unit/rbac.test.ts` | Add permission-matrix coverage |
| `tests/unit/public-api/client.test.ts` | Extend existing browser-client URL, error, abort, details, and no-store behavior |
| `tests/unit/public-api/submission-draft.test.ts` | Draft shape, malformed data, storage-access/quota failure, and clear behavior |
| `tests/unit/public-api/account.test.ts` | `/me` isolation/pagination/localization and deletion transaction/scrub |
| `tests/integration/public-api-me-routes.test.ts` | HTTP validation, RBAC, Origin, DTO, and sanitized-error boundaries |
| `tests/e2e/t11-fixtures.ts` | Local-only request guard and mocked Session helper |
| `tests/e2e/t11-submission.spec.ts` | Draft across mocked login, tab isolation, limits, duplicate/accepted writes |
| `tests/e2e/t11-appeal.spec.ts` | Author states, open appeal, cooldown, and 7-day result |
| `tests/e2e/me.spec.ts` | Existing-API tabs, stale data, typed deletion, staff refusal, server-side cookie invalidation |

### Prerequisite shared implementations consumed without replacement

- T-08: `src/components/public/callback-path.ts` (`sanitizeCallbackPath`), `src/components/public/login-dialog-provider.tsx` (`useLoginDialog`), the shared login dialog, locale layout, and shell-owned main landmark.
- T-09: `src/components/public/leaderboard/risk-badge.tsx` (`<RiskBadge level={level} />`) and the existing `PublicClientErrorCode` compatibility export.
- T-10: `src/lib/public-api/client.ts` (`PublicApiClientError`, `getBotDetailClient`, vote/bookmark helpers), `tests/fixtures/bot-detail.ts` (`botDetailFixture`), and the final shared Playwright configuration/script.
- T-08 callback tests remain the return-path security evidence; T-11 does not add a competing callback helper or test file.

### Existing APIs consumed without modification

- `POST/GET /api/v1/submissions` and `CreateSubmissionSchema`/submission DTOs.
- `POST/GET /api/v1/appeals` and `CreateAppealSchema`/appeal DTOs.
- `GET /api/v1/bookmarks` and `BookmarkListQuerySchema`/bookmark DTOs.
- `GET /api/v1/bots/[slug]?locale=en|zh` and `BotDetailDTO.appeals`/`safetyCard.ruleHits`.
- Auth.js browser `useSession`, T-08's provider dialog, and `POST /api/auth/link/github|twitter`.
- `assertSameOrigin`, `readJson`, `PublicApiError`, `handlePublicApiRouteError`, `selectSummary`, and `utcDateKey`.

---

### Task 1: Add the protected account contracts and RBAC permission

**Files:**
- Modify: `src/types/api-contract.ts` after the existing appeal DTO section
- Modify: `src/lib/rbac.ts:15-20`
- Test: `tests/unit/public-api/contracts.test.ts`
- Test: `tests/unit/rbac.test.ts:60-97`

**Interfaces:**
- Consumes: existing `LocaleSchema`, `SafetyLevelSchema`, `UserRole`, `ROLE_PERMISSIONS`, `hasPermission`.
- Produces: `MeQuerySchema`, `MeDTO`, `DeleteAccountSchema`, `DeleteAccountResponseDTO`, and permission literal `'account.delete'`.
- `MeDTO.upvotes.items` contains `botId`, `slug`, `name`, `summary`, `isSummaryMachineTranslated`, `safetyLevel`, `rank`, and `votedAt`; pagination contains `total` and `hasMore`.

- [ ] **Step 1: Add failing contract tests**

Extend the existing `@/types/api-contract` import list with `DeleteAccountSchema` and `MeQuerySchema`, then append these cases to `tests/unit/public-api/contracts.test.ts`:

```ts
describe('MeQuerySchema', () => {
  it('applies the exact personal-page defaults', () => {
    expect(MeQuerySchema.parse({})).toEqual({ locale: 'en', page: 1, pageSize: 50 });
  });

  it('coerces locale and bounded pagination', () => {
    expect(MeQuerySchema.parse({ locale: 'zh', page: '2', pageSize: '20' })).toEqual({
      locale: 'zh', page: 2, pageSize: 20,
    });
  });

  it.each([{ page: 0 }, { page: 1.5 }, { pageSize: 51 }, { locale: 'fr' }])(
    'rejects invalid personal-page query %j',
    (input) => expect(MeQuerySchema.safeParse(input).success).toBe(false),
  );
});

describe('DeleteAccountSchema', () => {
  const sessionId = '3a3e4e96-72f4-4a35-b5f5-e4bd0b5799f2';
  const validPayload = { confirmation: 'DELETE', sessionId };

  it('accepts only the exact typed confirmation and current Session identifier', () => {
    expect(DeleteAccountSchema.parse(validPayload)).toEqual(validPayload);
  });

  it('strips unrelated request keys and retains confirmation plus Session identifier', () => {
    expect(DeleteAccountSchema.parse({ ...validPayload, extra: 1 })).toEqual(validPayload);
  });

  it.each([
    {},
    { confirmation: 'DELETE' },
    { ...validPayload, confirmation: 'delete' },
    { ...validPayload, confirmation: true },
    { ...validPayload, sessionId: 'not-a-uuid' },
  ])(
    'rejects malformed deletion input %j',
    (input) => expect(DeleteAccountSchema.safeParse(input).success).toBe(false),
  );
});
```

Add `['account.delete', roles]` to the existing `cases` matrix in `tests/unit/rbac.test.ts`. Keep the existing test that admin has every declared permission exactly once; inherited staff permissions are expected, while Task 4 enforces ordinary-user-only execution in the locked service transaction.

- [ ] **Step 2: Run the focused tests and verify RED**

Run:

```bash
pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/rbac.test.ts
```

Expected: FAIL because `MeQuerySchema` and `DeleteAccountSchema` are not exported, and `hasPermission('user', 'account.delete')` is false.

- [ ] **Step 3: Add only the approved contract declarations**

Insert into `src/types/api-contract.ts`:

```ts
// ==================== 9. 个人中心 GET /api/v1/me ====================

export const MeQuerySchema = z.object({
  locale: LocaleSchema.default('en'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(50),
});

export interface MeDTO {
  user: {
    id: string;
    role: 'user' | 'ops' | 'reviewer' | 'admin';
    locale: string;
    createdAt: string;
  };
  identities: { provider: 'x' | 'github'; handle: string; linkedAt: string }[];
  upvotes: {
    items: {
      botId: string;
      slug: string;
      name: string;
      summary: string;
      isSummaryMachineTranslated: boolean;
      safetyLevel: SafetyLevel;
      rank: number | null;
      votedAt: string;
    }[];
    total: number;
    hasMore: boolean;
  };
}

// ==================== 10. 账户删除 DELETE /api/v1/me/account ====================

export const DeleteAccountSchema = z.object({
  confirmation: z.literal('DELETE'),
  sessionId: z.string().uuid(),
});

export interface DeleteAccountResponseDTO {
  deletedAt: string;
  signedOut: true;
}
```

Do not alter any existing schema or DTO.

- [ ] **Step 4: Add the single RBAC literal**

In `src/lib/rbac.ts`, append `'account.delete'` to `USER_PERMISSIONS`:

```ts
const USER_PERMISSIONS = [
  'vote',
  'bookmark',
  'submission.create',
  'appeal.create',
  'account.delete',
] as const;
```

This also makes `recordAdminAudit` accept action `account.delete` through its existing permission-derived allowlist. Do not change `requirePermission` or staff-role inheritance.

- [ ] **Step 5: Run the focused tests and verify GREEN**

Run:

```bash
pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/rbac.test.ts
```

Expected: PASS; defaults/bounds and exact confirmation are enforced, and the existing RBAC/audit tests remain green.

---

### Task 2: Extend shared browser transport and add draft primitives

**Files:**
- Modify: `src/lib/public-api/client.ts`
- Create: `src/components/public/submission-draft.ts`
- Test: `tests/unit/public-api/client.test.ts`
- Test: `tests/unit/public-api/submission-draft.test.ts`

**Interfaces:**
- Consumes: T-08 `sanitizeCallbackPath`/`useLoginDialog`, T-09/T-10 shared-client exports, `PublicApiErrorCodeSchema`, `PublicApiErrorResponse`, and `CreateSubmissionSchema` constraints.
- Produces:
  - `apiRequest<T>(path: string, init?: RequestInit): Promise<T>` and `isAbortError(error: unknown): boolean`.
  - One backward-compatible `PublicApiClientError` with readonly `code`, `status`, and optional safe `details`; preserve `PublicClientErrorCode` and every T-09/T-10 specialized fetch export.
  - `SubmissionDraft`, `SUBMISSION_DRAFT_KEY`, `getSubmissionDraftStorage`, `readSubmissionDraft`, `writeSubmissionDraft`, and `clearSubmissionDraft`.

- [ ] **Step 1: Write failing draft tests**

Create `tests/unit/public-api/submission-draft.test.ts`:

```ts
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
      ...draft, session: { userId: 'private' }, token: 'private', email: 'private@example.test',
    }));
    expect(readSubmissionDraft(storage)).toEqual(draft);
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

  it('rejects oversized drafts and survives storage quota failures', () => {
    const storage = memoryStorage();
    expect(writeSubmissionDraft(storage, { ...draft, reason: 'x'.repeat(201) })).toBe(false);
    storage.setItem.mockImplementation(() => { throw new Error('quota'); });
    expect(writeSubmissionDraft(storage, draft)).toBe(false);
    expect(readSubmissionDraft(storage)).toBeNull();
  });

  it('clears only the submission draft', () => {
    const storage = memoryStorage();
    writeSubmissionDraft(storage, draft);
    clearSubmissionDraft(storage);
    expect(storage.removeItem).toHaveBeenCalledWith(SUBMISSION_DRAFT_KEY);
    expect(readSubmissionDraft(storage)).toBeNull();
  });
});
```

- [ ] **Step 2: Extend the failing browser-client tests**

Extend the existing T-10 `tests/unit/public-api/client.test.ts`; keep its current imports and specialized-client tests, and add `apiRequest`/`isAbortError` to the import list. Do not replace the file or remove coverage for `getBotDetailClient`, vote, or bookmark helpers.

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, isAbortError, PublicApiClientError } from '@/lib/public-api/client';

afterEach(() => vi.unstubAllGlobals());

describe('apiRequest', () => {
  it('uses a validated relative same-origin no-store JSON request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ total: 0 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest<{ total: number }>('/api/v1/me', {
      method: 'DELETE', body: JSON.stringify({ confirmation: 'DELETE' }),
    })).resolves.toEqual({ total: 0 });

    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe('/api/v1/me');
    expect(init).toMatchObject({ method: 'DELETE', credentials: 'same-origin', cache: 'no-store' });
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it.each([
    'https://attacker.example/api/v1/me',
    'https://bot@bothot.test/api/v1/me',
    '//attacker.example/api/v1/me',
    '/api/v1/../api/auth/session',
    '/api/v1/%2e%2e/api/auth/session',
    '/api/v1/%2e/me',
    '/api/v1//me',
    '/api/v1/me%2f..%2fapi/auth/session',
    '/api/v1/%5cme',
    '/api/v1\\me',
    '/api/v1/me#token',
    '/api/auth/session',
  ])(
    'rejects non-public-API or normalizing path %s before fetch',
    async (path) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await expect(apiRequest(path)).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('keeps encoded separators inside query values while preserving the normalized request target', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ items: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await apiRequest('/api/v1/leaderboard?q=mail%2Fmerge');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/leaderboard?q=mail%2Fmerge');
  });

  it('projects only documented safe conflict details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      error: {
        code: 'conflict',
        message: 'raw server text',
        details: { cooldownUntil: '2026-12-20T00:00:00.000Z', secret: 'do-not-expose' },
      },
    }, { status: 409 })));

    const error = await apiRequest('/api/v1/appeals', { method: 'POST' }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(PublicApiClientError);
    expect(error).toMatchObject({
      code: 'conflict', status: 409, details: { cooldownUntil: '2026-12-20T00:00:00.000Z' },
    });
    expect(JSON.stringify(error)).not.toMatch(/raw server text|do-not-expose/);
  });

  it.each([
    [400, 'invalid_request'],
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [422, 'invalid_rule'],
    [429, 'rate_limited'],
    [500, 'service_unavailable'],
  ] as const)('maps malformed %s responses to %s', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('blocked', { status })));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code, status });
  });

  it('maps network and malformed-success failures without leaking raw errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('DATABASE_URL=private')));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'service_unavailable', status: 503 });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not-json', { status: 200 })));
    await expect(apiRequest('/api/v1/me')).rejects.toMatchObject({ code: 'internal_error' });
  });

  it('preserves DOMException and ordinary Error AbortError values for effect cleanup', async () => {
    const aborts = [
      new DOMException('cancelled', 'AbortError'),
      Object.assign(new Error('cancelled'), { name: 'AbortError' }),
    ];
    for (const abort of aborts) {
      expect(isAbortError(abort)).toBe(true);
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
      await expect(apiRequest('/api/v1/me')).rejects.toBe(abort);
    }
  });
});
```

- [ ] **Step 3: Run the two suites and verify RED**

Run:

```bash
pnpm vitest run tests/unit/public-api/submission-draft.test.ts tests/unit/public-api/client.test.ts
```

Expected: FAIL because the draft module/accessor and `apiRequest`/`isAbortError` exports do not exist; existing T-09/T-10 client tests remain present.

- [ ] **Step 4: Implement the draft helper**

Create `src/components/public/submission-draft.ts`:

```ts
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
    return window.sessionStorage;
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
    // Storage can be unavailable in restrictive browser modes; UI state still clears.
  }
}
```

- [ ] **Step 5: Harden the existing shared browser client**

Modify `src/lib/public-api/client.ts` in place. Keep one `PublicApiClientError` class and every existing T-09/T-10 export. Preserve `PublicClientErrorCode = PublicApiErrorCode | 'network'` for the T-09 board-state types, but use T-10's current runtime mapping of network failures to `service_unavailable`/503. Replace the existing private fetch helper with the exported core below, then make `fetchLeaderboard`, `fetchPublicFilters`, `getBotDetailClient`, `setBotVoteClient`, and `setBotBookmarkClient` delegate to `apiRequest` without changing their signatures.

```ts
import type { z } from 'zod';
import {
  PublicApiErrorCodeSchema,
  type PublicApiErrorResponse,
} from '@/types/api-contract';

type PublicApiErrorCode = z.infer<typeof PublicApiErrorCodeSchema>;
export type PublicClientErrorCode = PublicApiErrorCode | 'network';

export class PublicApiClientError extends Error {
  readonly code: PublicClientErrorCode;
  readonly status: number;
  readonly details?: PublicApiErrorResponse['error']['details'];

  constructor(
    code: PublicClientErrorCode,
    status: number,
    details?: PublicApiClientError['details'],
  ) {
    super(code);
    this.name = 'PublicApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

function invalidPath(): PublicApiClientError {
  return new PublicApiClientError('invalid_request', 400);
}

function normalizeApiPath(path: string): string {
  if (
    typeof path !== 'string' ||
    path.length === 0 ||
    path.includes('\\') ||
    path.includes('#') ||
    /[\u0000-\u001f\u007f]/.test(path)
  ) {
    throw invalidPath();
  }

  const rawPath = path.split('?', 1)[0] ?? '';
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    throw invalidPath();
  }
  if (
    !decodedPath.startsWith('/api/v1/') ||
    decodedPath.includes('//') ||
    decodedPath.split('/').some((segment) => segment === '.' || segment === '..') ||
    /%(?:2f|5c)/i.test(rawPath)
  ) {
    throw invalidPath();
  }

  try {
    const target = new URL(path, 'https://bothot.invalid');
    if (
      target.origin !== 'https://bothot.invalid' ||
      target.username ||
      target.password ||
      target.pathname !== rawPath ||
      !target.pathname.startsWith('/api/v1/')
    ) {
      throw invalidPath();
    }
    return `${target.pathname}${target.search}`;
  } catch {
    throw invalidPath();
  }
}

function projectError(status: number, payload: unknown): PublicApiClientError {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const error = payload.error;
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const code = PublicApiErrorCodeSchema.safeParse(error.code);
      if (code.success) {
        const details: NonNullable<PublicApiErrorResponse['error']['details']> = {};
        if ('details' in error && typeof error.details === 'object' && error.details !== null) {
          if ('cooldownUntil' in error.details && typeof error.details.cooldownUntil === 'string') {
            details.cooldownUntil = error.details.cooldownUntil;
          }
          if ('appealId' in error.details && typeof error.details.appealId === 'string') {
            details.appealId = error.details.appealId;
          }
        }
        return new PublicApiClientError(
          code.data,
          status,
          Object.keys(details).length > 0 ? details : undefined,
        );
      }
    }
  }

  const fallback: PublicApiErrorCode = status === 401 ? 'unauthenticated'
    : status === 403 ? 'forbidden'
      : status === 404 ? 'not_found'
        : status === 409 ? 'conflict'
          : status === 422 ? 'invalid_rule'
            : status === 429 ? 'rate_limited'
              : status >= 500 ? 'service_unavailable'
                : 'invalid_request';
  return new PublicApiClientError(fallback, status);
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const targetPath = normalizeApiPath(path);
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(targetPath, {
      ...init,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new PublicApiClientError('service_unavailable', 503);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw projectError(response.status, payload);
  if (payload === null) throw new PublicApiClientError('internal_error', response.status);
  return payload as T;
}
```

Do not paste a second error class or leave the old helper active. Existing specialized helpers retain their URL construction and pass their `signal` through `init.signal`.

- [ ] **Step 6: Run the two suites and verify GREEN**

Run:

```bash
pnpm vitest run tests/unit/public-api/submission-draft.test.ts tests/unit/public-api/client.test.ts
```

Expected: PASS. Existing T-09/T-10 client tests remain green, hostile paths never reach `fetch`, only safe details survive, and storage access failures do not crash the form.

---

### Task 3: Implement the user-scoped `GET /api/v1/me` service

**Files:**
- Create: `src/lib/public-api/account.ts`
- Test: `tests/unit/public-api/account.test.ts`

**Interfaces:**
- Consumes: `MeDTO`, `MeQuerySchema`, `Locale`, `Prisma`, `prisma`, `selectSummary`, `utcDateKey`, `PublicApiError`.
- Produces: `getMe(input: { userId: string; query: z.infer<typeof MeQuerySchema> }): Promise<MeDTO>`.
- Later Tasks 4 and 5 add `deleteAccount` to the same module; do not create a second account service.

- [x] **Step 1: Write the failing `/me` service tests**

Create `tests/unit/public-api/account.test.ts` with mocked Prisma delegates and this first test:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@/generated/prisma/client';

const database = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  userIdentity: { findMany: vi.fn() },
  inSiteVote: { findMany: vi.fn(), count: vi.fn() },
  snapshotRevision: { findFirst: vi.fn() },
  rankingsSnapshot: { findMany: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ prisma: database }));

import { getMe } from '@/lib/public-api/account';

const now = new Date('2026-11-25T12:00:00.000Z');

function bot(id: string) {
  return {
    id, slug: `bot-${id}`, name: `Bot ${id}`,
    summaryEn: `English ${id}`, summaryZh: `中文 ${id}`, summaryZhProofread: false,
    reports: [{ safetyLevel: id === 'bot-red' ? 'red' : 'yellow' }],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  database.user.findUnique.mockResolvedValue({
    id: 'user-1', role: 'user', locale: 'zh', createdAt: new Date('2026-01-01T00:00:00Z'), deletedAt: null,
  });
  database.userIdentity.findMany.mockResolvedValue([
    { provider: 'github', handle: 'octocat', linkedAt: new Date('2026-02-01T00:00:00Z') },
    { provider: 'x', handle: 'author', linkedAt: new Date('2026-03-01T00:00:00Z') },
  ]);
  database.inSiteVote.findMany.mockResolvedValue([
    { createdAt: new Date('2026-11-25T10:00:00Z'), bot: bot('bot-red') },
    { createdAt: new Date('2026-11-24T10:00:00Z'), bot: bot('bot-two') },
  ]);
  database.inSiteVote.count.mockResolvedValue(3);
  database.snapshotRevision.findFirst.mockResolvedValue({ revision: 4 });
  database.rankingsSnapshot.findMany.mockResolvedValue([
    { botId: 'bot-red', rank: null },
    { botId: 'bot-two', rank: 7 },
  ]);
});

afterEach(() => vi.useRealTimers());

describe('getMe', () => {
  it('returns only the current user, linked identities, and localized paginated active upvotes', async () => {
    database.inSiteVote.findMany.mockResolvedValue([
      { createdAt: new Date('2026-11-25T10:00:00Z'), bot: bot('bot-red') },
    ]);
    const result = await getMe({ userId: 'user-1', query: { locale: 'zh', page: 2, pageSize: 1 } });

    expect(result.user).toEqual({
      id: 'user-1', role: 'user', locale: 'zh', createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(result.identities).toEqual([
      { provider: 'github', handle: 'octocat', linkedAt: '2026-02-01T00:00:00.000Z' },
      { provider: 'x', handle: 'author', linkedAt: '2026-03-01T00:00:00.000Z' },
    ]);
    expect(result.upvotes).toMatchObject({ total: 3, hasMore: true });
    expect(database.inSiteVote.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 'user-1', revokedAt: null,
        bot: {
          status: { in: ['active', 'archived'] },
          reports: { some: { status: 'published', isCurrent: true } },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip: 1,
      take: 1,
    }));
    expect(database.inSiteVote.count).toHaveBeenCalledWith({ where: {
      userId: 'user-1', revokedAt: null,
      bot: {
        status: { in: ['active', 'archived'] },
        reports: { some: { status: 'published', isCurrent: true } },
      },
    } });
    expect(database.rankingsSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        snapshotDate: new Date('2026-11-25T00:00:00.000Z'), revision: 4,
        boardType: 'all_time', categoryKey: '_all', botId: { in: ['bot-red'] },
      },
      select: { botId: true, rank: true },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /rawStorageKey|raw_storage_key|raw\/|privateConfig|providerUserId|accountWeight|deletedAt/,
    );
  });

  it('maps proofread status independently from locale and preserves null red rank', async () => {
    database.inSiteVote.findMany.mockResolvedValue([
      { createdAt: now, bot: bot('bot-red') },
    ]);
    database.inSiteVote.count.mockResolvedValue(1);

    const zh = await getMe({ userId: 'user-1', query: { locale: 'zh', page: 1, pageSize: 50 } });
    expect(zh.upvotes.items[0]).toMatchObject({
      summary: '中文 bot-red', isSummaryMachineTranslated: true, safetyLevel: 'red', rank: null,
      votedAt: '2026-11-25T12:00:00.000Z',
    });

    const en = await getMe({ userId: 'user-1', query: { locale: 'en', page: 1, pageSize: 50 } });
    expect(en.upvotes.items[0]).toMatchObject({
      summary: 'English bot-red', isSummaryMachineTranslated: false,
    });
  });

  it('returns null ranks and does not query snapshot rows when today has no revision', async () => {
    database.snapshotRevision.findFirst.mockResolvedValue(null);
    const result = await getMe({ userId: 'user-1', query: { locale: 'en', page: 1, pageSize: 50 } });
    expect(result.upvotes.items.every((item) => item.rank === null)).toBe(true);
    expect(database.rankingsSnapshot.findMany).not.toHaveBeenCalled();
  });

  it('selects the snapshot day in UTC rather than the runtime local day', async () => {
    vi.setSystemTime(new Date('2026-11-25T23:30:00.000-02:00'));
    await getMe({ userId: 'user-1', query: { locale: 'en', page: 1, pageSize: 50 } });
    expect(database.snapshotRevision.findFirst).toHaveBeenCalledWith({
      where: { snapshotDate: new Date('2026-11-26T00:00:00.000Z') },
      orderBy: { revision: 'desc' },
      select: { revision: true },
    });
  });

  it('returns an empty page without snapshot work for a user with no visible votes', async () => {
    database.inSiteVote.findMany.mockResolvedValue([]);
    database.inSiteVote.count.mockResolvedValue(0);
    const result = await getMe({ userId: 'user-1', query: { locale: 'en', page: 1, pageSize: 50 } });
    expect(result.upvotes).toEqual({ items: [], total: 0, hasMore: false });
    expect(database.snapshotRevision.findFirst).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'user-1', role: 'user', deletedAt: now }])(
    'rejects a missing or deleted user before personal reads',
    async (user) => {
      database.user.findUnique.mockResolvedValue(user);
      await expect(getMe({ userId: 'user-1', query: { locale: 'en', page: 1, pageSize: 50 } }))
        .rejects.toMatchObject({ code: 'forbidden', status: 403 });
      expect(database.inSiteVote.findMany).not.toHaveBeenCalled();
    },
  );
});
```

The service maps exactly the rows Prisma supplies and derives `hasMore` from `skip + rows.length < total`; tests cover both UTC-day conversion and the no-revision fallback.

- [x] **Step 2: Run the service suite and verify RED**

Run:

```bash
pnpm vitest run tests/unit/public-api/account.test.ts
```

Expected: FAIL because `src/lib/public-api/account.ts` and `getMe` do not exist.

- [x] **Step 3: Implement `getMe`**

Create `src/lib/public-api/account.ts`:

```ts
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import type { z } from 'zod';
import type { Locale, MeDTO, MeQuerySchema } from '@/types/api-contract';
import { PublicApiError } from './errors';
import { selectSummary, utcDateKey } from './localization';

export interface GetMeInput {
  userId: string;
  query: z.infer<typeof MeQuerySchema>;
}

const upvoteWhere = (userId: string) => ({
  userId,
  revokedAt: null,
  bot: {
    status: { in: ['active', 'archived'] },
    reports: { some: { status: 'published', isCurrent: true } },
  },
}) satisfies Prisma.InSiteVoteWhereInput;

const upvoteSelect = {
  createdAt: true,
  bot: {
    select: {
      id: true,
      slug: true,
      name: true,
      summaryEn: true,
      summaryZh: true,
      summaryZhProofread: true,
      reports: {
        where: { status: 'published', isCurrent: true },
        select: { safetyLevel: true },
        take: 1,
      },
    },
  },
} satisfies Prisma.InSiteVoteSelect;

type UpvoteRow = Prisma.InSiteVoteGetPayload<{ select: typeof upvoteSelect }>;

async function currentRanks(rows: readonly UpvoteRow[], now: Date): Promise<Map<string, number | null>> {
  const ranks = new Map<string, number | null>();
  if (rows.length === 0) return ranks;

  const snapshotDate = new Date(`${utcDateKey(now)}T00:00:00.000Z`);
  const revision = await prisma.snapshotRevision.findFirst({
    where: { snapshotDate },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  if (!revision) return ranks;

  const rankingRows = await prisma.rankingsSnapshot.findMany({
    where: {
      snapshotDate,
      revision: revision.revision,
      boardType: 'all_time',
      categoryKey: '_all',
      botId: { in: rows.map((row) => row.bot.id) },
    },
    select: { botId: true, rank: true },
  });
  for (const row of rankingRows) ranks.set(row.botId, row.rank);
  return ranks;
}

export async function getMe(input: GetMeInput): Promise<MeDTO> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, locale: true, createdAt: true, deletedAt: true },
  });
  if (!user || user.deletedAt) throw new PublicApiError('forbidden', 403);

  const where = upvoteWhere(input.userId);
  const skip = (input.query.page - 1) * input.query.pageSize;
  const [identities, rows, total] = await Promise.all([
    prisma.userIdentity.findMany({
      where: { userId: input.userId },
      select: { provider: true, handle: true, linkedAt: true },
      orderBy: [{ provider: 'asc' }, { linkedAt: 'asc' }],
    }),
    prisma.inSiteVote.findMany({
      where,
      select: upvoteSelect,
      orderBy: [{ createdAt: 'desc' }, { botId: 'desc' }],
      skip,
      take: input.query.pageSize,
    }),
    prisma.inSiteVote.count({ where }),
  ]);

  const ranks = await currentRanks(rows, new Date());
  const locale: Locale = input.query.locale;
  const items: MeDTO['upvotes']['items'] = rows.map((row) => {
    const report = row.bot.reports[0];
    if (!report) throw new Error('Current published report missing from upvote query');
    return {
      botId: row.bot.id,
      slug: row.bot.slug,
      name: row.bot.name,
      ...selectSummary(row.bot, locale),
      safetyLevel: report.safetyLevel,
      rank: ranks.get(row.bot.id) ?? null,
      votedAt: row.createdAt.toISOString(),
    };
  });

  return {
    user: {
      id: user.id,
      role: user.role,
      locale: user.locale,
      createdAt: user.createdAt.toISOString(),
    },
    identities: identities.map((identity) => ({
      provider: identity.provider,
      handle: identity.handle,
      linkedAt: identity.linkedAt.toISOString(),
    })),
    upvotes: { items, total, hasMore: skip + rows.length < total },
  };
}
```

- [x] **Step 4: Run the service suite and verify GREEN**

Run:

```bash
pnpm vitest run tests/unit/public-api/account.test.ts
```

Expected: PASS, including user isolation, active-vote filtering, UTC latest-revision rank lookup, independent summary localization, and no private columns.

---

### Task 4: Implement the exact soft-delete and PII-scrub transaction

**Files:**
- Create: `src/lib/public-api/user-lock.ts`
- Modify: `src/lib/public-api/account.ts`
- Modify: `src/lib/public-api/vote.ts`
- Modify: `src/lib/public-api/bookmark.ts`
- Modify: `src/lib/public-api/submission.ts`
- Modify: `src/lib/public-api/appeal.ts`
- Modify: `src/lib/tracking/outbound.ts`
- Test: `tests/unit/public-api/user-lock.test.ts`
- Test: `tests/unit/public-api/account.test.ts`
- Test: `tests/unit/public-api/vote.test.ts`
- Test: `tests/unit/public-api/bookmark.test.ts`
- Test: `tests/unit/public-api/submission.test.ts`
- Test: `tests/unit/public-api/appeal.test.ts`
- Test: `tests/unit/tracking/outbound.test.ts`

**Interfaces:**
- Consumes: Task 1 `DeleteAccountResponseDTO` and `account.delete` audit action; Task 3 account module.
- Produces: `lockUser(tx, userId)` and `lockActiveUser(tx, userId)` in `src/lib/public-api/user-lock.ts`.
- Produces: `deleteAccount(input: { userId: string; now?: Date }): Promise<DeleteAccountResponseDTO>`.
- The service, not only RBAC, rejects every role other than `user` after locking the database row.
- Every public transaction that can write a `userId` relation locks the same User row before its existing business lock or write: submission, appeal, vote, bookmark, and authenticated outbound tracking. Anonymous outbound tracking does not lock a User.

**Schema constraint that must be honored:** `Submission.submittedUrl`, `Submission.canonicalKey`, `Appeal.xHandle`, `Appeal.reason`, and `OutboundClickEvent.ipHash` are non-nullable. Without a schema change, replace them with non-PII sentinels: `https://deleted.invalid/submissions/{id}`, `deleted.invalid/submissions/{id}`, `deleted:appeal:{id}`, an empty string, and 64 zero characters respectively. Nullable scalar PII becomes SQL `null`; the required JSONB columns `Submission.citationUrls` and `Appeal.attachments` become `[]`, not `Prisma.DbNull`. The indexed `canonicalKey` receives a distinct sentinel per submission so no original canonical URL remains. These values contain no original URL, handle, reason, email, attachment, IP hash, or Session identifier. Write the audit row directly on `tx` so its `createdAt` can be the exact deletion timestamp; `before` may use `Prisma.DbNull` because that column is nullable, `after` contains only the retained role, and no cleaned PII is copied into the audit payload.

- [x] **Step 1: Add failing transaction tests**

Extend the hoisted database mock in `tests/unit/public-api/account.test.ts` with the transaction shape below, then add the tests. Every mutating delegate used by the service must be asserted on `tx`, not on the global Prisma object.

```ts
const transaction = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn() },
  userIdentity: { deleteMany: vi.fn() },
  inSiteVote: { deleteMany: vi.fn() },
  bookmark: { deleteMany: vi.fn() },
  outboundClickEvent: { updateMany: vi.fn() },
  citationSignal: { updateMany: vi.fn() },
  submission: { findMany: vi.fn(), updateMany: vi.fn() },
  appeal: { findMany: vi.fn(), updateMany: vi.fn() },
  adminAuditLog: { create: vi.fn() },
}));
```

Add `database.$transaction = vi.fn()` to the original hoisted object and configure it in `beforeEach`:

```ts
database.$transaction.mockImplementation(async (operation: (tx: typeof transaction) => Promise<unknown>) => operation(transaction));
transaction.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
transaction.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
transaction.submission.findMany.mockResolvedValue([{ id: 'submission-1' }, { id: 'submission-2' }]);
transaction.appeal.findMany.mockResolvedValue([{ id: 'appeal-1' }]);
```

Add these exact assertions:

```ts
describe('deleteAccount', () => {
  it('locks, checks the ordinary role, scrubs PII, soft-deletes, and audits in one transaction', async () => {
    const { deleteAccount } = await import('@/lib/public-api/account');

    await expect(deleteAccount({ userId: 'user-1', now })).resolves.toEqual({
      deletedAt: now.toISOString(), signedOut: true,
    });

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    expect(transaction.$queryRaw.mock.calls[0][1]).toBe('user-1');
    expect(transaction.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' }, select: { id: true, role: true, deletedAt: true },
    });
    expect(transaction.userIdentity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(transaction.inSiteVote.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(transaction.bookmark.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(transaction.outboundClickEvent.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { userId: null, ipHash: '0'.repeat(64), sessionId: null, referrer: null },
    });
    expect(transaction.citationSignal.updateMany).toHaveBeenCalledWith({
      where: { collectedById: 'user-1' }, data: { collectedById: null },
    });

    for (const id of ['submission-1', 'submission-2']) {
      expect(transaction.submission.updateMany).toHaveBeenCalledWith({
        where: { id, submitterUserId: 'user-1' },
        data: {
          submittedUrl: `https://deleted.invalid/submissions/${id}`,
          canonicalKey: `deleted.invalid/submissions/${id}`,
          reason: null,
          citationUrls: [],
        },
      });
    }
    expect(transaction.appeal.updateMany).toHaveBeenCalledWith({
      where: { id: 'appeal-1', userId: 'user-1' },
      data: {
        xHandle: 'deleted:appeal:appeal-1', contactEmail: null, reason: '',
        attachments: [],
      },
    });
    expect(transaction.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' }, data: { deletedAt: now },
    });
    expect(transaction.adminAuditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: 'user-1', action: 'account.delete', entityType: 'user', entityId: 'user-1',
        before: Prisma.DbNull, after: { role: 'user' }, createdAt: now,
      },
    });
    expect(JSON.stringify(transaction.adminAuditLog.create.mock.calls)).not.toMatch(
      /private@example|xHandle|contactEmail|attachments|citationUrls|ipHash|reason/,
    );
  });

  it.each(['ops', 'reviewer', 'admin'] as const)('rejects %s before any PII mutation', async (role) => {
    transaction.user.findUnique.mockResolvedValue({ id: 'user-1', role, deletedAt: null });
    const { deleteAccount } = await import('@/lib/public-api/account');
    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toMatchObject({
      code: 'forbidden', status: 403,
    });
    expect(transaction.userIdentity.deleteMany).not.toHaveBeenCalled();
    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    { locked: [] },
    { locked: [{ id: 'user-1', role: 'user', deletedAt: now }] },
    { locked: null },
  ])('rejects absent, already deleted, or concurrently missing users', async ({ locked }) => {
    transaction.$queryRaw.mockResolvedValue(locked);
    transaction.user.findUnique.mockResolvedValue(locked?.[0] ?? null);
    const { deleteAccount } = await import('@/lib/public-api/account');
    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toMatchObject({
      code: 'forbidden', status: 403,
    });
    expect(transaction.outboundClickEvent.updateMany).not.toHaveBeenCalled();
  });

  it('rejects the whole operation when the final audit write fails', async () => {
    transaction.adminAuditLog.create.mockRejectedValue(new Error('audit unavailable'));
    const { deleteAccount } = await import('@/lib/public-api/account');
    await expect(deleteAccount({ userId: 'user-1', now })).rejects.toThrow('audit unavailable');
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('uses zeroed IP hashes and unique sentinels rather than original PII', async () => {
    transaction.submission.findMany.mockResolvedValue([{ id: 'submission-1' }, { id: 'submission-2' }]);
    const { deleteAccount } = await import('@/lib/public-api/account');
    await deleteAccount({ userId: 'user-1', now });
    const submissions = transaction.submission.updateMany.mock.calls.map(([args]) => args.data.canonicalKey);
    expect(new Set(submissions).size).toBe(2);
    expect(submissions).toEqual([
      'deleted.invalid/submissions/submission-1',
      'deleted.invalid/submissions/submission-2',
    ]);
  });
});
```

Use `[]` for the required JSONB columns `Submission.citationUrls` and `Appeal.attachments`. Use `Prisma.DbNull` only for the nullable `AdminAuditLog.before` column; nullable scalar PII fields use ordinary `null`.

- [x] **Step 2: Run the account suite and verify RED**

Run:

```bash
pnpm vitest run tests/unit/public-api/account.test.ts
```

Expected: FAIL because `deleteAccount` is not exported.

- [x] **Step 3: Implement the single transaction**

At the top of `account.ts`, replace `import type { Prisma }` with `import { Prisma }`, add `DeleteAccountResponseDTO` to the type-only contract import, and import `lockUser` from `./user-lock`. Do not import `recordAdminAudit`: its existing helper cannot set an explicit audit timestamp, while the specification requires the deletion time. Append these declarations after `getMe`:

```ts
export interface DeleteAccountInput {
  userId: string;
  now?: Date;
}

export async function deleteAccount(input: DeleteAccountInput): Promise<DeleteAccountResponseDTO> {
  const now = input.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    const user = await lockUser(tx, input.userId);
    if (user.deletedAt || user.role !== 'user') {
      throw new PublicApiError('forbidden', 403);
    }

    await tx.userIdentity.deleteMany({ where: { userId: input.userId } });
    await tx.inSiteVote.deleteMany({ where: { userId: input.userId } });
    await tx.bookmark.deleteMany({ where: { userId: input.userId } });

    await tx.outboundClickEvent.updateMany({
      where: { userId: input.userId },
      data: {
        userId: null,
        ipHash: '0'.repeat(64),
        sessionId: null,
        referrer: null,
      },
    });

    await tx.citationSignal.updateMany({
      where: { collectedById: input.userId },
      data: { collectedById: null },
    });

    const submissions = await tx.submission.findMany({
      where: { submitterUserId: input.userId },
      select: { id: true },
    });
    for (const submission of submissions) {
      await tx.submission.updateMany({
        where: { id: submission.id, submitterUserId: input.userId },
        data: {
          submittedUrl: `https://deleted.invalid/submissions/${submission.id}`,
          canonicalKey: `deleted.invalid/submissions/${submission.id}`,
          reason: null,
          citationUrls: [],
        },
      });
    }

    const appeals = await tx.appeal.findMany({
      where: { userId: input.userId },
      select: { id: true },
    });
    for (const appeal of appeals) {
      await tx.appeal.updateMany({
        where: { id: appeal.id, userId: input.userId },
        data: {
          xHandle: `deleted:appeal:${appeal.id}`,
          contactEmail: null,
          reason: '',
          attachments: [],
        },
      });
    }

    await tx.user.update({
      where: { id: input.userId },
      data: { deletedAt: now },
    });

    await tx.adminAuditLog.create({
      data: {
        actorId: input.userId,
        action: 'account.delete',
        entityType: 'user',
        entityId: input.userId,
        before: Prisma.DbNull,
        after: { role: user.role },
        createdAt: now,
      },
    });

    return { deletedAt: now.toISOString(), signedOut: true as const };
  });
}
```

Also add `DeleteAccountResponseDTO` to the existing type-only contract import. Keep `submission.submitterUserId`, `appeal.userId`, User role/createdAt, review statuses/times, appeal rule IDs/status/times/resolution, and all aggregate tables untouched.

- [x] **Step 4: Run the account suite and verify GREEN**

Run:

```bash
pnpm vitest run tests/unit/public-api/account.test.ts
```

Expected: PASS. Missing/deleted/staff users cause no mutation; all successful mutations and the audit entry use the same transaction client; audit failure rejects the operation so Prisma rolls it back.

- [x] **Step 5: Run focused Core coverage**

Run:

```bash
pnpm vitest run tests/unit/public-api/account.test.ts --coverage --coverage.include=src/lib/public-api/account.ts
```

Expected: PASS with at least 90% lines, functions, statements, and branches for `account.ts`. Add literal tests for empty submission/appeal lists, an audit payload containing only user ID/role/deletion time, and database rejection propagation if coverage is below threshold.

- [x] **Step 6: Add the shared User-row lock with TDD**

Create `tests/unit/public-api/user-lock.test.ts` first. Assert the parameterized `SELECT id FROM users WHERE id = ... FOR UPDATE`, the exact `{ id, role, deletedAt }` selection, `forbidden/403` for absent users, and that `lockActiveUser` alone rejects `deletedAt`. Run it and verify RED because the module does not exist. Then create `src/lib/public-api/user-lock.ts`:

```ts
import type { Prisma } from '@/generated/prisma/client';
import { PublicApiError } from './errors';

type LockedUser = Prisma.UserGetPayload<{
  select: { id: true; role: true; deletedAt: true };
}>;

export async function lockUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<LockedUser> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, deletedAt: true },
  });
  if (!user) throw new PublicApiError('forbidden', 403);
  return user;
}

export async function lockActiveUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await lockUser(tx, userId);
  if (user.deletedAt) throw new PublicApiError('forbidden', 403);
}
```

Use `lockUser` in `deleteAccount`; keep the ordinary-role check in `deleteAccount` so staff roles can still use other public interactions.

- [x] **Step 7: Serialize every user-associated public write with deletion**

Add failing tests in the five existing service suites. Vote and bookmark cover both `active=true` and `active=false`; submission and appeal assert no Bot/business lock, identity read, or association write after a deleted-user rejection; authenticated outbound tracking asserts `forbidden/403`, no event/metric write, and release of an owned Redis dedup claim. The anonymous outbound test asserts no User-row lock.

Run:

```bash
pnpm vitest run tests/unit/public-api/vote.test.ts tests/unit/public-api/bookmark.test.ts tests/unit/public-api/submission.test.ts tests/unit/public-api/appeal.test.ts tests/unit/tracking/outbound.test.ts
```

Expected: the seven new deleted-user cases fail while existing cases pass. Then add these calls at the first line of each transaction callback, before Bot reads and existing advisory locks:

```ts
await lockActiveUser(tx, input.userId); // vote, bookmark, submission, appeal
```

For outbound tracking, use the transaction client name already present in that file:

```ts
if (context.userId) {
  await lockActiveUser(client, context.userId);
}
```

Keep the existing outbound rollback compensation so a User-lock failure releases a claimed dedup token. Update transaction mocks to distinguish the parameterized User-row SQL from advisory-lock SQL and to return an active User by default.

- [x] **Step 8: Run Task 4 gates and independent review**

Run the account, User-lock, and five modified service suites together, then focused coverage over `account.ts`, `user-lock.ts`, `vote.ts`, `bookmark.ts`, `submission.ts`, `appeal.ts`, and `outbound.ts`. Run `pnpm typecheck`, `pnpm lint`, and `pnpm check:compliance`. Inspect the actual diff and request an independent read-only review covering transaction atomicity, PII scrub completeness, lock ordering, anonymous tracking, and protected-file boundaries. Fix confirmed findings before completing Task 4; do not commit.

**Task 4 完成证据 / Completion evidence:**
- RED→GREEN：删除服务 12 个新增测试先失败；跨服务 7 个已删除用户写回归先失败，接入共享 User 行锁后转绿。
- 最终 focused suite：7 files / 159 tests passed；coverage 为 98.52% statements、93.84% branches、100% functions、100% lines。
- `pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`git diff --check` 均通过；受保护文件 diff 为空。
- 独立只读复审：APPROVE，无 Critical/Important；唯一 Minor（审计失败缺少状态化回滚断言）已补强并通过。
- 审计失败回归现使用 staged/committed 状态模型，证明此前 PII 擦除不会提交。
- 非阻断限制：尚无真实 PostgreSQL 测试验证 `FOR UPDATE` 竞争与删除/写入交错；当前证据为 Node-only Prisma mock 测试。

---

### Task 5: Add the `/me` and account-deletion Route Handlers

**Files:**
- Create: `src/app/api/v1/me/route.ts`
- Create: `src/app/api/v1/me/account/route.ts`
- Test: `tests/integration/public-api-me-routes.test.ts`

**Interfaces:**
- Consumes: `getMe`, `deleteAccount`, `MeQuerySchema`, `DeleteAccountSchema`, `requirePermission`, `assertSameOrigin`, `readJson`, `handlePublicApiRouteError`.
- Produces: `GET(request: NextRequest): Promise<NextResponse>` and `DELETE(request: NextRequest): Promise<NextResponse>` with `no-store` success and error responses.

- [x] **Step 1: Write failing route boundary tests**

Create `tests/integration/public-api-me-routes.test.ts` using the existing submission/appeal route-test mocking pattern:

```ts
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const boundary = vi.hoisted(() => ({
  auth: vi.fn(), capturePublicApiError: vi.fn(), getMe: vi.fn(), deleteAccount: vi.fn(),
}));
const database = vi.hoisted(() => ({ user: { findUnique: vi.fn() } }));

vi.mock('@/lib/auth', () => ({ auth: boundary.auth }));
vi.mock('@/lib/db', () => ({ prisma: database }));
vi.mock('@/lib/public-api/account', () => ({
  getMe: boundary.getMe, deleteAccount: boundary.deleteAccount,
}));
vi.mock('@/lib/public-api/http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/public-api/http')>(),
  capturePublicApiError: boundary.capturePublicApiError,
}));

import { GET } from '@/app/api/v1/me/route';
import { DELETE } from '@/app/api/v1/me/account/route';
import { PublicApiError } from '@/lib/public-api/errors';

const origin = 'https://bothot.test';
const sessionId = '3a3e4e96-72f4-4a35-b5f5-e4bd0b5799f2';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
  boundary.auth.mockResolvedValue({ user: { id: 'user-1', sessionId, role: 'user' } });
  database.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'user', deletedAt: null });
  boundary.getMe.mockResolvedValue({
    user: { id: 'user-1', role: 'user', locale: 'en', createdAt: '2026-01-01T00:00:00.000Z' },
    identities: [], upvotes: { items: [], total: 0, hasMore: false },
  });
  boundary.deleteAccount.mockResolvedValue({
    deletedAt: '2026-11-25T12:00:00.000Z', signedOut: true,
  });
});

afterEach(() => vi.unstubAllEnvs());

function deleteRequest(body: unknown = { confirmation: 'DELETE', sessionId }, requestOrigin: string | null = origin) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (requestOrigin !== null) headers.set('origin', requestOrigin);
  return new NextRequest(`${origin}/api/v1/me/account`, {
    method: 'DELETE', headers, body: JSON.stringify(body),
  });
}

describe('GET /api/v1/me', () => {
  it('scopes the response to the Session user and forwards only validated query fields', async () => {
    const response = await GET(new NextRequest(
      `${origin}/api/v1/me?locale=zh&page=2&pageSize=5&userId=user-2`,
    ));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(boundary.getMe).toHaveBeenCalledWith({
      userId: 'user-1', query: { locale: 'zh', page: 2, pageSize: 5 },
    });
  });

  it.each(['locale=fr', 'page=0', 'page=1.5', 'pageSize=51'])(
    'returns 400 before authorization for %s',
    async (query) => {
      const response = await GET(new NextRequest(`${origin}/api/v1/me?${query}`));
      expect(response.status).toBe(400);
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.getMe).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-site personal reads before authorization', async () => {
    const response = await GET(new NextRequest(`${origin}/api/v1/me`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    }));
    expect(response.status).toBe(403);
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it('returns 401 without a Session and 403 for a deleted account', async () => {
    boundary.auth.mockResolvedValueOnce(null);
    expect((await GET(new NextRequest(`${origin}/api/v1/me`))).status).toBe(401);

    database.user.findUnique.mockResolvedValueOnce({ id: 'user-1', role: 'user', deletedAt: new Date() });
    expect((await GET(new NextRequest(`${origin}/api/v1/me`))).status).toBe(403);
  });
});

describe('DELETE /api/v1/me/account', () => {
  it.each([null, 'https://other.test', 'https://bothot.test/'])(
    'rejects non-exact Origin %s before authentication',
    async (requestOrigin) => {
      const response = await DELETE(deleteRequest(undefined, requestOrigin));
      expect(response.status).toBe(403);
      expect(boundary.auth).not.toHaveBeenCalled();
      expect(boundary.deleteAccount).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-site metadata even with a matching Origin', async () => {
    const request = deleteRequest();
    request.headers.set('sec-fetch-site', 'cross-site');
    const response = await DELETE(request);
    expect(response.status).toBe(403);
    expect(boundary.auth).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { confirmation: 'DELETE' },
    { confirmation: 'delete', sessionId },
    { confirmation: true, sessionId },
    { confirmation: 'DELETE', sessionId: 'not-a-uuid' },
  ])(
    'returns 400 for malformed deletion input %j',
    async (body) => {
      const response = await DELETE(deleteRequest(body));
      expect(response.status).toBe(400);
      expect(boundary.deleteAccount).not.toHaveBeenCalled();
    },
  );

  it('returns the exact no-store deletion DTO after the service succeeds', async () => {
    const response = await DELETE(deleteRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      deletedAt: '2026-11-25T12:00:00.000Z', signedOut: true,
    });
    expect(boundary.deleteAccount).toHaveBeenCalledWith({ userId: 'user-1' });
    const cookies = response.headers.getSetCookie().join('; ');
    expect(cookies).toContain('authjs.session-token=;');
    expect(cookies).toContain('__Secure-authjs.session-token=;');
  });

  it('rejects a stale Session identifier without deleting or clearing cookies', async () => {
    const response = await DELETE(deleteRequest({
      confirmation: 'DELETE',
      sessionId: 'b52a1dc1-c6af-4be6-a6f5-a44f421f32e3',
    }));
    expect(response.status).toBe(409);
    expect(boundary.deleteAccount).not.toHaveBeenCalled();
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('maps the ordinary-user service guard to 403 without telemetry', async () => {
    boundary.deleteAccount.mockRejectedValue(new PublicApiError('forbidden', 403));
    const response = await DELETE(deleteRequest());
    expect(response.status).toBe(403);
    expect(boundary.capturePublicApiError).not.toHaveBeenCalled();
  });

  it('sanitizes unknown failures with only the fixed job label', async () => {
    boundary.deleteAccount.mockRejectedValue(new Error('private@example.test raw/bot-1/version-1'));
    const response = await DELETE(deleteRequest());
    expect(response.status).toBe(500);
    expect(boundary.capturePublicApiError).toHaveBeenCalledWith('public-account-delete');
    expect(JSON.stringify(boundary.capturePublicApiError.mock.calls)).not.toMatch(
      /private@example|raw\/|user-1/,
    );
  });
});
```

Add a malformed-JSON DELETE case using body `'{'` and a `403` case where the RBAC user lookup returns null. Assert every error response has `Cache-Control: no-store`.

- [x] **Step 2: Run the route suite and verify RED**

Run:

```bash
pnpm vitest run tests/integration/public-api-me-routes.test.ts
```

Expected: FAIL because both route modules do not exist.

- [x] **Step 3: Implement the thin GET route**

Create `src/app/api/v1/me/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { getMe } from '@/lib/public-api/account';
import { PublicApiError } from '@/lib/public-api/errors';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { MeQuerySchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PublicApiError('forbidden', 403);
    }

    const params = request.nextUrl.searchParams;
    const query = MeQuerySchema.safeParse({
      locale: params.get('locale') ?? undefined,
      page: params.get('page') ?? undefined,
      pageSize: params.get('pageSize') ?? undefined,
    });
    if (!query.success) throw new PublicApiError('invalid_request', 400);

    const { userId } = await requirePermission('vote');
    const result = await getMe({ userId, query: query.data });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return handlePublicApiRouteError('public-me', error);
  }
}
```

- [x] **Step 4: Implement the thin DELETE route**

Create `src/app/api/v1/me/account/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac';
import { deleteAccount } from '@/lib/public-api/account';
import { PublicApiError } from '@/lib/public-api/errors';
import { assertSameOrigin, readJson } from '@/lib/public-api/http';
import { handlePublicApiRouteError } from '@/lib/public-api/route-error';
import { DeleteAccountSchema } from '@/types/api-contract';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const AUTH_SESSION_COOKIES = [
  { name: 'authjs.session-token', secure: false },
  { name: '__Secure-authjs.session-token', secure: true },
] as const;

function clearAuthSessionCookies(response: NextResponse): void {
  for (const cookie of AUTH_SESSION_COOKIES) {
    response.cookies.set(cookie.name, '', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: cookie.secure,
      maxAge: 0,
      expires: new Date(0),
    });
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const { userId } = await requirePermission('account.delete');
    const payload = DeleteAccountSchema.safeParse(await readJson(request));
    if (!payload.success) throw new PublicApiError('invalid_request', 400);

    const session = await auth();
    if (!session?.user.id || session.user.sessionId !== payload.data.sessionId) {
      throw new PublicApiError('conflict', 409);
    }

    const result = await deleteAccount({ userId });
    const response = NextResponse.json(result, { headers: NO_STORE_HEADERS });
    clearAuthSessionCookies(response);
    return response;
  } catch (error) {
    return handlePublicApiRouteError('public-account-delete', error);
  }
}
```

Do not accept a role or user ID from the request. Do not call Auth.js `signOut` on the server. The successful no-store response clears both Auth.js Session Cookie names; the client probes `/api/auth/session` and then hard-navigates home.

- [x] **Step 5: Run the route suite and verify GREEN**

Run:

```bash
pnpm vitest run tests/integration/public-api-me-routes.test.ts
```

Expected: PASS for same-origin, Fetch Metadata, RBAC, typed confirmation, user scoping, no-store, staff 403, and sanitized errors.

**Task 5 完成证据 / Completion evidence:**
- RED：两个路由模块不存在；GREEN：1 file / 28 tests passed。
- 两个路由 focused coverage 均为 100% statements、branches、functions、lines。
- `pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`git diff --check` 均通过；受保护文件 diff 为空。
- 独立只读复审：APPROVE，无 Critical/Important/Minor。

---

### Task 6: Build the draft-preserving submission page on the shared login controller

**Files:**
- Create: `src/components/public/SubmissionForm.tsx`
- Create: `src/app/[locale]/submit/page.tsx`
- Modify: `messages/en.json`
- Modify: `messages/zh.json`

**Interfaces:**
- Consumes: Task 2 transport/draft helpers; T-08 `useLoginDialog(): { openLogin(callbackPath?: string): void }` and shared `SessionProvider`; existing `CreateSubmissionSchema`, `CreateSubmissionResponseDTO`, and Auth.js `useSession`.
- Produces:
  - `SubmissionForm({ locale }: { locale: Locale })`
  - default server page export for `/{locale}/submit`, with no page-level provider or nested main landmark.

- [x] **Step 1: Add the exact common, error, and submission messages**

Merge these keys under top-level `"t11"` in `messages/en.json`:

```json
{
  "common": {
    "cancel": "Cancel",
    "close": "Close",
    "retry": "Try again",
    "loading": "Loading…",
    "empty": "Nothing here yet.",
    "previous": "Previous",
    "next": "Next",
    "page": "Page {page}",
    "staleData": "The refresh failed. Showing the last successful data, which may be out of date.",
    "submitting": "Submitting…",
    "backToBot": "Back to Bot details"
  },
  "errors": {
    "invalid_request": "Check the form and try again.",
    "unauthenticated": "Sign in to continue.",
    "forbidden": "This account cannot perform this action.",
    "not_found": "The requested Bot was not found.",
    "conflict": "This action conflicts with the current appeal state.",
    "not_appealable": "This Bot cannot be appealed right now.",
    "invalid_rule": "One or more selected rules are no longer available. Refresh and try again.",
    "manual_verification_required": "A manual author check is required before this appeal can be submitted.",
    "rate_limited": "Too many attempts. Your input has been kept; try again later.",
    "network": "The network is unavailable. Your input has been kept.",
    "service_unavailable": "The service is unavailable. Your input has been kept.",
    "internal_error": "Something went wrong. Your input has been kept.",
    "snapshot_unavailable": "Ranking data is temporarily unavailable."
  },
  "submission": {
    "title": "Submit a Bot",
    "description": "Suggest a public x.ai Bot for review. Submission does not guarantee listing.",
    "urlLabel": "Official Bot URL",
    "urlPlaceholder": "https://x.ai/bot/example",
    "reasonLabel": "Reason (optional)",
    "reasonHint": "At most 200 characters.",
    "citationsLabel": "Citation URLs (optional)",
    "citationPlaceholder": "https://example.com/reference",
    "addCitation": "Add citation URL",
    "removeCitation": "Remove citation {index}",
    "clear": "Clear draft",
    "submit": "Submit for review",
    "invalid": "Enter a canonical HTTPS x.ai/bot URL, a reason of at most 200 characters, and no more than 5 valid citation URLs.",
    "accepted": "Submission received. Review is expected within 48 hours.",
    "submissionId": "Submission ID: {id}",
    "duplicate": "This Bot is already listed.",
    "rejected": "This submission was not accepted.",
    "viewExisting": "View listed Bot",
    "draftUnavailable": "This browser could not save the draft. Keep this tab open while submitting."
  }
}
```

Merge the corresponding values into `messages/zh.json`:

```json
{
  "common": {
    "cancel": "取消",
    "close": "关闭",
    "retry": "重试",
    "loading": "加载中…",
    "empty": "这里暂时没有内容。",
    "previous": "上一页",
    "next": "下一页",
    "page": "第 {page} 页",
    "staleData": "刷新失败，当前显示最后一次成功获取的数据，可能已过期。",
    "submitting": "提交中…",
    "backToBot": "返回 Bot 详情"
  },
  "errors": {
    "invalid_request": "请检查表单后重试。",
    "unauthenticated": "请先登录。",
    "forbidden": "当前账号不能执行此操作。",
    "not_found": "未找到该 Bot。",
    "conflict": "当前操作与申诉状态冲突。",
    "not_appealable": "该 Bot 目前不能申诉。",
    "invalid_rule": "部分规则已不可用，请刷新后重试。",
    "manual_verification_required": "提交前需要人工核验作者身份。",
    "rate_limited": "操作过于频繁。输入已保留，请稍后重试。",
    "network": "网络不可用，输入已保留。",
    "service_unavailable": "服务暂不可用，输入已保留。",
    "internal_error": "操作失败，输入已保留。",
    "snapshot_unavailable": "排名数据暂时不可用。"
  },
  "submission": {
    "title": "投稿 Bot",
    "description": "推荐一个公开的 x.ai Bot 供审核。投稿不保证一定收录。",
    "urlLabel": "官方 Bot 链接",
    "urlPlaceholder": "https://x.ai/bot/example",
    "reasonLabel": "理由（选填）",
    "reasonHint": "最多 200 个字符。",
    "citationsLabel": "引用链接（选填）",
    "citationPlaceholder": "https://example.com/reference",
    "addCitation": "添加引用链接",
    "removeCitation": "删除第 {index} 个引用链接",
    "clear": "清空草稿",
    "submit": "提交审核",
    "invalid": "请输入规范的 HTTPS x.ai/bot 链接；理由最多 200 个字符，引用链接最多 5 个且须有效。",
    "accepted": "投稿已收到，预计 48 小时内审核。",
    "submissionId": "投稿编号：{id}",
    "duplicate": "该 Bot 已收录。",
    "rejected": "本次投稿未被接受。",
    "viewExisting": "查看已收录 Bot",
    "draftUnavailable": "浏览器无法保存草稿，提交前请勿关闭此标签页。"
  }
}
```

- [x] **Step 2: Consume T-08's shared login controller**

In `SubmissionForm.tsx`, import `useLoginDialog` from `@/components/public/login-dialog-provider` and call `openLogin()` without a custom dialog or direct `signIn`/`getProviders` usage:

```tsx
'use client';

import { useSession } from 'next-auth/react';
import { useLoginDialog } from '@/components/public/login-dialog-provider';

const { data: session, status } = useSession();
const { openLogin } = useLoginDialog();

function requestLogin() {
  if (status === 'unauthenticated') openLogin();
}
```

T-08 defaults `openLogin()` to the current pathname/search/hash and sanitizes it with `sanitizeCallbackPath`; its provider dialog owns OAuth, focus restoration, Escape/backdrop behavior, and provider labels. The existing `tests/unit/callback-path.test.ts` is the hostile-return-path evidence. Do not add T-11 login messages, callback code, or a second provider.

- [x] **Step 3: Implement the submission form and draft lifecycle**

Create `src/components/public/SubmissionForm.tsx` with `'use client'`. Use controlled fields, restore once before enabling writes, validate on blur and submit with the real `CreateSubmissionSchema`, and retain all input on every error. The submit path must be:

```tsx
const parsed = CreateSubmissionSchema.safeParse({
  url: draft.url,
  ...(draft.reason ? { reason: draft.reason } : {}),
  ...(draft.citationUrls.length > 0 ? { citationUrls: draft.citationUrls } : {}),
});
if (!parsed.success) {
  setValidationMessage(t('invalid'));
  return;
}

if (status === 'unauthenticated') {
  setLoginOpen(true);
  return;
}

setSubmitting(true);
setError(null);
try {
  const result = await apiRequest<CreateSubmissionResponseDTO>('/api/v1/submissions', {
    method: 'POST',
    body: JSON.stringify(parsed.data),
  });
  clearSubmissionDraft(window.sessionStorage);
  setDraft({ url: '', reason: '', citationUrls: [] });
  setResult(result);
} catch (cause) {
  const error = cause instanceof PublicApiClientError ? cause : new PublicApiClientError('internal_error', 500);
  if (error.code === 'unauthenticated') setLoginOpen(true);
  setError(error);
} finally {
  setSubmitting(false);
}
```

Implement the storage effects exactly once:

```tsx
const emptyDraft: SubmissionDraft = { url: '', reason: '', citationUrls: [] };
const [draft, setDraft] = useState<SubmissionDraft>(emptyDraft);
const [restored, setRestored] = useState(false);

useEffect(() => {
  const saved = readSubmissionDraft(window.sessionStorage);
  if (saved) setDraft(saved);
  setRestored(true);
}, []);

useEffect(() => {
  if (!restored) return;
  const hasInput = draft.url.length + draft.reason.length + draft.citationUrls.join('').length > 0;
  if (!hasInput) {
    clearSubmissionDraft(window.sessionStorage);
    setDraftUnavailable(false);
    return;
  }
  const saved = writeSubmissionDraft(window.sessionStorage, draft);
  setDraftUnavailable(!saved);
}, [draft, restored]);
```

The clear button resets state and calls `clearSubmissionDraft(window.sessionStorage)`. Use `type='url'`, `maxLength=200`, and `noValidate` so the shared Zod schema supplies consistent immediate/submit feedback; disable submit while Session status is loading or a request is pending. Disable the add-citation button at 5 entries. Render reason count, per-citation remove buttons, `aria-describedby` hints, `aria-invalid` after validation failure, and localized result text. For `result='duplicate'`, render an internal detail link to `/${locale}/bots/${result.existingBotSlug}`. Do not auto-submit after login; restored fields remain ready for user confirmation.

- [x] **Step 4: Add the session-free submission page**

Create `src/app/[locale]/submit/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { SessionProvider } from 'next-auth/react';
import { routing } from '@/i18n/routing';
import { SubmissionForm } from '@/components/public/SubmissionForm';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function SubmitPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <SessionProvider>
        <SubmissionForm locale={locale} />
      </SessionProvider>
    </main>
  );
}
```

Pass `window.location.pathname` to `AccountLoginDialog` only inside the client submit handler. The fallback is `/${locale}`.

- [x] **Step 5: Run static checks for this slice**

Run:

```bash
pnpm typecheck && pnpm lint
```

Expected: PASS. If a shared T-08 `SessionProvider` is added later, remove only the redundant page-level provider; do not make the server layout call `auth()`.

**Task 6 完成证据 / Completion evidence:**
- RED：`/en/submit` 首次返回 404；GREEN：`tests/e2e/submission.spec.ts` 10/10 passed。
- 覆盖双语 noindex、唯一 main、草稿恢复/清空、blur/submit 校验、引用上限、匿名登录返回且不自动提交、精确 payload、pending、duplicate/rejected、429、401 与存储不可用。
- 执行采用共享 locale providers 与 `openLogin()`；草稿恢复使用可取消微任务，持久化改为事件驱动以满足 React lint。
- `pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`git diff --check` 均通过；受保护文件 diff 为空。
- 独立只读复审：APPROVE，无 Critical/Important；3 项 Minor 为非阻断后续建议。

---

### Task 7: Build the detail-driven appeal page and cooldown states

**Files:**
- Create: `src/components/public/AppealForm.tsx`
- Create: `src/app/[locale]/appeal/[slug]/page.tsx`
- Modify: `messages/en.json`
- Modify: `messages/zh.json`

**Interfaces:**
- Consumes: `BotDetailDTO`, `CreateAppealSchema`, `CreateAppealResponseDTO`, `apiRequest`, `PublicApiClientError`, `AccountLoginDialog`, `safeLoginReturnPath`, existing detail/appeal APIs.
- Produces: `AppealForm({ locale, slug }: { locale: Locale; slug: string })` and the `/{locale}/appeal/[slug]` page.

- [x] **Step 1: Add exact appeal messages**

Add `"appeal"` inside the existing `"t11"` object in `messages/en.json`:

```json
{
  "appeal": {
    "title": "Appeal an audit result",
    "description": "Only the Bot author linked through X can submit this form.",
    "signIn": "Sign in to check author eligibility",
    "notAuthor": "This account is not the linked Bot author, so the appeal form is unavailable.",
    "manualRequired": "Automatic author matching is unavailable. A manual author check is required before an appeal can be submitted.",
    "notAppealable": "The current audit result does not accept an appeal.",
    "openTitle": "An appeal is already open",
    "appealId": "Appeal ID",
    "openedAt": "Opened at",
    "dueAt": "Response due by",
    "cooldownTitle": "This rule is in cooldown",
    "cooldownUntil": "You can appeal again after {date}.",
    "rulesLabel": "Rules to appeal",
    "reasonLabel": "Reason",
    "reasonHint": "10–2000 characters. Do not include passwords, tokens, or private configuration.",
    "emailLabel": "Contact email (optional)",
    "attachmentsLabel": "Attachment URLs (optional)",
    "attachmentPlaceholder": "https://example.com/evidence",
    "addAttachment": "Add attachment URL",
    "removeAttachment": "Remove attachment {index}",
    "submit": "Submit appeal",
    "invalid": "Select at least one current rule, enter a reason of 10–2000 characters, and use no more than 5 valid attachment URLs.",
    "successTitle": "Appeal submitted",
    "successDescription": "The appeal is open. A response is due within 7 days.",
    "loadFailed": "Bot details could not be loaded.",
    "attachmentsPrivate": "Attachment URLs are sent only to the appeal service and are not shown in public data."
  }
}
```

Add the corresponding Chinese values:

```json
{
  "appeal": {
    "title": "申诉审计结果",
    "description": "仅通过 X 关联且与作者 Handle 一致的账号可提交。",
    "signIn": "登录后检查作者资格",
    "notAuthor": "当前账号不是已关联的 Bot 作者，无法显示申诉表单。",
    "manualRequired": "目前无法自动匹配作者，需要人工核验作者身份后才能提交申诉。",
    "notAppealable": "当前审计结果不接受申诉。",
    "openTitle": "已有进行中的申诉",
    "appealId": "申诉编号",
    "openedAt": "提交时间",
    "dueAt": "处理截止时间",
    "cooldownTitle": "该规则处于冷却期",
    "cooldownUntil": "{date} 之后可以再次申诉。",
    "rulesLabel": "申诉规则",
    "reasonLabel": "申诉理由",
    "reasonHint": "10–2000 个字符。请勿填写密码、令牌或私有配置。",
    "emailLabel": "联系邮箱（选填）",
    "attachmentsLabel": "附件链接（选填）",
    "attachmentPlaceholder": "https://example.com/evidence",
    "addAttachment": "添加附件链接",
    "removeAttachment": "删除第 {index} 个附件链接",
    "submit": "提交申诉",
    "invalid": "请至少选择一条当前规则，填写 10–2000 个字符的理由，并使用最多 5 个有效附件链接。",
    "successTitle": "申诉已提交",
    "successDescription": "申诉正在处理中，处理期限为 7 天。",
    "loadFailed": "无法加载 Bot 详情。",
    "attachmentsPrivate": "附件链接仅发送至申诉服务，不会出现在公开数据中。"
  }
}
```

- [x] **Step 2: Implement detail loading and eligibility states**

Create `src/components/public/AppealForm.tsx` with `'use client'`. Load the existing detail API whenever locale, slug, or Session identity changes:

```tsx
useEffect(() => {
  if (status === 'loading') return;
  const controller = new AbortController();
  setDetail(null);
  setLoadError(false);

  void apiRequest<BotDetailDTO>(
    `/api/v1/bots/${encodeURIComponent(slug)}?locale=${locale}`,
    { signal: controller.signal },
  ).then(setDetail).catch((cause: unknown) => {
    if (cause instanceof DOMException && cause.name === 'AbortError') return;
    setLoadError(true);
  });

  return () => controller.abort();
}, [locale, slug, status, session?.user.id]);
```

Render in this precedence order:

1. Loading skeleton or retryable load error.
2. `detail.appeals.activeAppeal`: show its ID, `openedAt`, and `dueAt`; no form.
3. `detail.appeals.cooldownUntil`: show the UTC-formatted cutoff; no form.
4. `authorVerification='unauthenticated'`: show sign-in action; clicking submit opens `AccountLoginDialog` with the current same-locale appeal path.
5. `authorVerification='not_author'` or `'manual_required'`: show the corresponding explanation; no form.
6. `safetyCard.safetyLevel='green'` or `canAppeal=false`: show not-appealable copy; no form.
7. `canAppeal=true`: render rule checkboxes from `detail.safetyCard.ruleHits`, reason, optional email, and attachment URL fields.

Format dates with `new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })`. Render each selected rule's DTO evidence as supplied; do not reconstruct evidence or mix per-rule translations.

Keep all private form state scoped to `session.user.id`. When the authenticated identity changes (including signed-out), reset selected rules, reason, email, attachments, field-validation flags, and form-level validation before React commits the replacement account's form. Preserve request-key guards and abort cleanup so delayed success/error responses cannot affect the replacement account. Ordinary same-account failures retain the user's input.

- [x] **Step 3: Implement validated appeal submission**

Use `CreateAppealSchema.safeParse` with `botId: detail.id`, selected `ruleIds`, trimmed reason, optional non-empty email, and non-empty attachment URLs. On valid unauthenticated submission, open login without clearing fields. On authenticated submission:

```tsx
const result = await apiRequest<CreateAppealResponseDTO>('/api/v1/appeals', {
  method: 'POST',
  body: JSON.stringify(parsed.data),
});
setResult(result);
```

On success replace the form with appeal ID, `openedAt`, `dueAt`, and the 7-day copy. On `PublicApiClientError` retain fields and display the localized code; for `unauthenticated`, also open `AccountLoginDialog` with the current same-locale path. For `409`, additionally display only `details.appealId` or UTC-formatted `details.cooldownUntil`; never display the server's message. For `422 invalid_rule`, offer a detail refresh. Set `minLength=10`, `maxLength=2000`, disable repeat submission while pending, and cap attachments at 5. Never log or render submitted email/reason/attachment values in errors.

- [x] **Step 4: Add the session-free appeal page**

Create `src/app/[locale]/appeal/[slug]/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { SessionProvider } from 'next-auth/react';
import { routing } from '@/i18n/routing';
import { AppealForm } from '@/components/public/AppealForm';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function AppealPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <SessionProvider>
        <AppealForm locale={locale} slug={slug} />
      </SessionProvider>
    </main>
  );
}
```

- [x] **Step 5: Run static checks for this slice**

Run:

```bash
pnpm typecheck && pnpm lint
```

Expected: PASS. Apply Task 6 Step 0 so exactly one `SessionProvider` wraps this page. All appeal eligibility decisions shown by the UI come from `BotDetailDTO`; the existing POST service remains the final authority.

**Task 7 完成证据 / Completion evidence:**
- 采用共享 locale providers、共享 `<main>` 与 `openLogin()`，页面保持 session-free、`noindex, nofollow`；计划中早期的页面级 provider/main/login 示例由当前 T08 架构替代。
- `tests/e2e/appeal.spec.ts` 19/19 passed；覆盖双语、D42 整块英文回退、状态优先级、精确 payload、409/422/401/429/503/network、空白附件行清理，以及账号切换后清空私有字段与校验、忽略过期 POST 成功与 401。
- 私有表单状态以 `session.user.id` 为界，在身份变化的渲染阶段重置，避免旧账号数据短暂提交给新账号；过期 POST 使用上下文 key、AbortController 与路由完成屏障；私有服务端消息不渲染、不记录。
- 上述跨账号隐私回归先确认 RED（3 failed），修复后 GREEN（3 passed）；独立只读复审 APPROVE。
- `pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`git diff --check` 均通过；受保护文件 diff 仅为此前 Task 1 批准的契约增量。
- 独立只读复审：APPROVE，无 Critical/Important/Medium；两项 Minor 为测试确定性与分支覆盖建议，完成屏障已补齐。

---

### Task 8: Build `/me` tabs and typed account deletion

**Files:**
- Create: `src/components/public/MeView.tsx`
- Create: `src/app/[locale]/me/page.tsx`
- Modify: `src/app/api/auth/[...nextauth]/route.ts`
- Modify: `messages/en.json`
- Modify: `messages/zh.json`
- Test: `tests/e2e/me.spec.ts`
- Test: `tests/integration/auth-route.test.ts`
- Modify: `tests/unit/auth-link.test.ts`

**Interfaces:**
- Consumes: `MeDTO`, bookmark/submission/appeal list DTOs, `apiRequest`, `PublicApiClientError`, current Auth.js `sessionId`, draft clear helper, and existing Auth.js OAuth/link routes.
- Produces: `MeView({ locale }: { locale: Locale })` with tab type `'upvotes' | 'bookmarks' | 'submissions' | 'appeals'`, the `/{locale}/me` page, and a non-renewing `/api/auth/session` endpoint that rejects deleted users.

- [ ] **Step 1: Add exact account messages**

Add `"me"` inside `"t11"` in `messages/en.json`:

```json
{
  "me": {
    "title": "Account center",
    "signIn": "Sign in to view your account",
    "profile": "Profile",
    "createdAt": "Joined {date}",
    "identities": "Linked accounts",
    "linkX": "Link X",
    "linkGithub": "Link GitHub",
    "upvotes": "Upvotes",
    "bookmarks": "Bookmarks",
    "submissions": "Submissions",
    "appeals": "Appeals",
    "votedAt": "Voted {date}",
    "bookmarkedAt": "Bookmarked {date}",
    "submittedAt": "Submitted {date}",
    "reviewedAt": "Reviewed {date}",
    "openedAt": "Opened {date}",
    "dueAt": "Due {date}",
    "resolvedAt": "Resolved {date}",
    "status": "Status: {status}",
    "statuses": {
      "pending": "Pending",
      "approved": "Approved",
      "rejected": "Rejected",
      "duplicate": "Duplicate",
      "open": "Open",
      "upheld": "Upheld",
      "revised": "Revised",
      "superseded": "Superseded"
    },
    "roles": {
      "user": "User",
      "ops": "Operations",
      "reviewer": "Reviewer",
      "admin": "Administrator"
    },
    "deleteTitle": "Delete account",
    "deleteDescription": "This soft-deletes your account and removes linked identities, votes, bookmarks, and stored personal details. De-identified review and statistics records are retained.",
    "confirmationLabel": "Type DELETE to confirm",
    "delete": "Delete my account",
    "staffDelete": "Staff accounts cannot be self-deleted. Contact an administrator.",
    "deleteSuccess": "Account deleted. Returning home…",
    "deleteConflict": "Your sign-in session changed. No account was deleted. Refresh the page before trying again.",
    "loadFailed": "Account data could not be loaded."
  }
}
```

Add the corresponding Chinese values:

```json
{
  "me": {
    "title": "个人中心",
    "signIn": "登录后查看个人账号",
    "profile": "账号资料",
    "createdAt": "加入时间：{date}",
    "identities": "已关联账号",
    "linkX": "关联 X",
    "linkGithub": "关联 GitHub",
    "upvotes": "投票",
    "bookmarks": "收藏",
    "submissions": "投稿",
    "appeals": "申诉",
    "votedAt": "投票时间：{date}",
    "bookmarkedAt": "收藏时间：{date}",
    "submittedAt": "投稿时间：{date}",
    "reviewedAt": "审核时间：{date}",
    "openedAt": "提交时间：{date}",
    "dueAt": "截止时间：{date}",
    "resolvedAt": "结案时间：{date}",
    "status": "状态：{status}",
    "statuses": {
      "pending": "待审核",
      "approved": "已通过",
      "rejected": "已拒绝",
      "duplicate": "重复投稿",
      "open": "处理中",
      "upheld": "维持原结果",
      "revised": "已修订",
      "superseded": "已被替代"
    },
    "roles": {
      "user": "普通用户",
      "ops": "运营",
      "reviewer": "审核员",
      "admin": "管理员"
    },
    "deleteTitle": "删除账号",
    "deleteDescription": "此操作会软删除账号，并移除关联身份、投票、收藏及已存储的个人详情。去标识化的审核和统计记录会保留。",
    "confirmationLabel": "输入 DELETE 以确认",
    "delete": "删除我的账号",
    "staffDelete": "员工账号不能自助删除，请联系管理员处理。",
    "deleteSuccess": "账号已删除，正在返回首页…",
    "deleteConflict": "登录会话已变化，未删除任何账号。请刷新页面后重试。",
    "loadFailed": "无法加载账号数据。"
  }
}
```

- [ ] **Step 2: Implement tab data loading through existing APIs**

Create `src/components/public/MeView.tsx` with `'use client'`. Keep one cached page per tab so a failed refresh can show the last successful page with `t11.common.staleData`. Use a request id and `AbortController`; only the latest active-tab response may update state. On locale or Session user-ID change, abort in-flight reads and clear `me`, all cached pages, errors, and `page`; on unauthenticated status render only the sign-in state. A server `401` opens `AccountLoginDialog` with the current safe `/me` path and never triggers sign-out or deletion.

Use these exact loaders with `pageSize=20`:

```tsx
const query = `locale=${locale}&page=${page}&pageSize=20`;

if (tab === 'upvotes') {
  const response = await apiRequest<MeDTO>(`/api/v1/me?${query}`);
  setMe(response);
  return response.upvotes;
}
if (tab === 'bookmarks') {
  return apiRequest<BookmarkListResponseDTO>(`/api/v1/bookmarks?${query}`);
}
if (tab === 'submissions') {
  return apiRequest<SubmissionListResponseDTO>(`/api/v1/submissions?page=${page}&pageSize=20`);
}
return apiRequest<AppealListResponseDTO>(`/api/v1/appeals?${query}`);
```

Reset `page` to 1 on tab change. Show a skeleton on first load, retain cached rows during refresh, show retry on first-load failure, and disable Previous/Next according to `page > 1`/`hasMore`. Never issue all four list requests on mount.

Render profile initials in a neutral circle instead of a remote avatar image, the localized role, UTC join date, and linked X/GitHub handles with UTC link dates. For each missing provider, render a native same-origin POST form to `/api/auth/link/twitter` or `/api/auth/link/github`; do not invent a new binding endpoint or pass a caller-controlled user ID.

Render only DTO fields. Use the existing top-level `badges` messages for every risk badge so icon and text are both present; do not invent a new shared badge API.

- Upvotes: name/detail link, summary with independent machine-translation label, icon-plus-text risk badge, nullable rank, and vote date.
- Bookmarks: name/detail link, summary/MT label, risk badge, nullable rank, and bookmark date.
- Submissions: ID, submitted URL as text or official link, `t11.me.statuses.*` label, creation/review dates, and linked Bot slug when present.
- Appeals: ID, Bot detail link, rule IDs, `t11.me.statuses.*` label, open/due/resolved dates, and public localized resolution.

Do not render appeal email, reason, attachments, submitter IDs, reviewer IDs, raw keys, or private configuration.

- [ ] **Step 3: Implement ordinary-user-only deletion**

The delete button is enabled only when `me.user.role === 'user'` and `confirmation === 'DELETE'`. For staff roles render `t11.me.staffDelete` and no active delete control. On ordinary-user confirmation:

```tsx
await apiRequest<DeleteAccountResponseDTO>('/api/v1/me/account', {
  method: 'DELETE',
  body: JSON.stringify({ confirmation, sessionId }),
});
setDeletionState({ deleted: true, deleting: false });
let clearDraft = false;
try {
  const response = await fetch('/api/auth/session', {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(5_000),
  });
  if (response.ok) {
    const currentSession = await response.json() as Session | null;
    clearDraft = currentSession === null || currentSession?.user?.id === userId;
  }
} catch {
  clearDraft = false;
}
if (clearDraft) {
  const storage = getSubmissionDraftStorage();
  if (storage) clearSubmissionDraft(storage);
}
const redirectLocale: Locale = window.location.pathname.startsWith('/zh') ? 'zh' : 'en';
window.location.assign(`${window.location.origin}/${redirectLocale}`);
```

Catch `PublicApiClientError`, show `t11.me.deleteConflict` for 409 and the localized code otherwise, keep the account page and typed value intact, and re-enable retry. A `401` opens the login dialog with the current safe `/me` path. Do not clear the draft before DELETE succeeds, and never call client `signOut`: its CSRF wait can target a replacement account. A failed/unknown/other-user Session probe preserves the draft. Every successful DELETE branch hard-navigates home exactly once to discard the old `SessionProvider` snapshot. The button remains disabled during the request. Display the soft-delete/de-identified-retention description before confirmation.

- [ ] **Step 4: Stop Session GET renewal and reject deleted users**

Modify `src/app/api/auth/[...nextauth]/route.ts` so `/api/auth/session` does not delegate to `handlers.GET`. Auth.js renews JWT cookies inside that handler; a response already in flight when DELETE commits could otherwise restore the deleted account's Cookie. Use `auth()` only to decode the Session, then check `users.deletedAt`:

```ts
const session = await auth();
if (!session?.user.id) {
  return NextResponse.json(null, { headers: NO_STORE_HEADERS });
}
const user = await prisma.user.findUnique({
  where: { id: session.user.id },
  select: { deletedAt: true },
});
if (!user || user.deletedAt) {
  const invalidated = NextResponse.json(null, { headers: NO_STORE_HEADERS });
  clearAuthSessionCookies(invalidated);
  return invalidated;
}
return NextResponse.json(session, { headers: NO_STORE_HEADERS });
```

`clearAuthSessionCookies` clears both `authjs.session-token` and `__Secure-authjs.session-token` with `Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=0`, and an epoch expiry; only the `__Secure-` name sets `Secure`. Keep OAuth signin/callback and link-ticket behavior on the existing handlers. Active Session responses intentionally emit no `Set-Cookie`, so browser Session GETs use the configured fixed seven-day JWT lifetime rather than rolling renewal. Add integration cases for anonymous, active, deleted, and a real signed JWT proving no renewal Cookie is forwarded; update `tests/unit/auth-link.test.ts` to use a non-session endpoint for ticket preservation.

- [ ] **Step 5: Add the session-free account page**

Create `src/app/[locale]/me/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { MeView } from '@/components/public/MeView';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function MePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return <MeView locale={locale} />;
}
```

When Session status is `unauthenticated`, show sign-in copy and a button opening `AccountLoginDialog`; pass `safeLoginReturnPath(locale, window.location.pathname)` from the client handler, with fallback `/${locale}`. Do not fetch personal APIs until a Session user ID exists.

- [ ] **Step 6: Run static checks for this slice**

Run:

```bash
pnpm typecheck && pnpm lint
```

Expected: PASS. Apply Task 6 Step 0 so exactly one `SessionProvider` wraps this page. Tabs use existing APIs, and staff see the same account page without self-deletion controls.

---

### Task 9: Add mocked-write Chromium E2E coverage

**Files:**
- Modify: `package.json:9-23`
- Create: `playwright.config.ts`
- Create: `tests/e2e/t11-fixtures.ts`
- Create: `tests/e2e/t11-submission.spec.ts`
- Create: `tests/e2e/t11-appeal.spec.ts`
- Create: `tests/e2e/t11-me.spec.ts`

**Interfaces:**
- Consumes: completed Tasks 1–8, installed Chromium, existing `pnpm dev`.
- Produces: `pnpm test:e2e`, `mockSession(page, userOrResolver)`, and `blockExternalRequests(page)`.
- All OAuth, account, list, detail, and write requests are intercepted; no test calls a real provider or mutates a real account.

- [ ] **Step 1: Add the local E2E script and configuration**

Add only this script to `package.json`:

```json
"test:e2e": "playwright test"
```

Create `playwright.config.ts`:

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'pnpm dev -- --port 3000',
    url: 'http://127.0.0.1:3000/en/submit',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      AUTH_SECRET: 'e2e-only-secret-not-a-real-credential-0000000000',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused_e2e',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
      NEXT_TELEMETRY_DISABLED: '1',
      SENTRY_DSN: '',
    },
  },
});
```

Do not add Firefox/WebKit projects or invoke a browser installation command.

- [ ] **Step 2: Add local-only Session fixtures**

Create `tests/e2e/t11-fixtures.ts`:

```ts
import type { Page } from '@playwright/test';

export interface MockSessionUser {
  id: string;
  role: 'user' | 'ops' | 'reviewer' | 'admin';
  authProvider: 'github' | 'x';
  name?: string;
}

export async function blockExternalRequests(page: Page): Promise<void> {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      await route.abort();
      return;
    }
    await route.continue();
  });
}

type SessionFixture = MockSessionUser | null | (() => MockSessionUser | null);

export async function mockSession(page: Page, userOrResolver: SessionFixture): Promise<void> {
  await page.route('**/api/auth/session', async (route) => {
    const user = typeof userOrResolver === 'function' ? userOrResolver() : userOrResolver;
    await route.fulfill({
      json: user ? {
        expires: '2026-12-31T00:00:00.000Z',
        user: {
          ...user,
          sessionId: '9d800b43-214f-4b91-9f51-c727f4a49a71',
          github2fa: user.authProvider === 'github',
          github2faCheckedAt: user.authProvider === 'github' ? Date.parse('2026-11-25T00:00:00.000Z') : null,
        },
      } : null,
    });
  });
}

export const ordinaryUser: MockSessionUser = {
  id: 'user-1', role: 'user', authProvider: 'github', name: 'Test User',
};
```

Register `blockExternalRequests` before more specific route mocks in each test file's `beforeEach`.

- [ ] **Step 3: Write submission E2E tests**

Create `tests/e2e/t11-submission.spec.ts` with the draft/login test:

```ts
import { expect, test } from '@playwright/test';
import { blockExternalRequests, mockSession } from './t11-fixtures';

test('submission draft survives mocked login and remains scoped to its tab', async ({ page, context }) => {
  await blockExternalRequests(page);
  let signedIn = false;
  await mockSession(page, () => signedIn ? { id: 'user-1', role: 'user', authProvider: 'github' } : null);

  await page.route('**/api/auth/providers', (route) => route.fulfill({
    json: { github: { id: 'github', name: 'GitHub', type: 'oauth', signinUrl: '/api/auth/signin/github', callbackUrl: '/api/auth/callback/github' } },
  }));
  await page.route('**/api/auth/csrf', (route) => route.fulfill({ json: { csrfToken: 'e2e-csrf' } }));
  await page.route('**/api/auth/signin/github*', async (route) => {
    signedIn = true;
    await route.fulfill({ json: { url: 'http://127.0.0.1:3000/en/submit' } });
  });

  await page.goto('/en/submit');
  await page.getByLabel('Official Bot URL').fill('https://x.ai/bot/draft-example');
  await page.getByLabel('Reason (optional)').fill('Keep this draft after login');
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await Promise.all([
    page.waitForURL('**/en/submit'),
    page.getByRole('button', { name: 'GitHub', exact: true }).click(),
  ]);

  await expect(page.getByLabel('Official Bot URL')).toHaveValue('https://x.ai/bot/draft-example');
  await expect(page.getByLabel('Reason (optional)')).toHaveValue('Keep this draft after login');
  expect(await page.evaluate(() => sessionStorage.getItem('bothot:submission-draft:v1'))).not.toBeNull();

  const otherTab = await context.newPage();
  await blockExternalRequests(otherTab);
  await mockSession(otherTab, { id: 'user-1', role: 'user', authProvider: 'github' });
  await otherTab.goto('/en/submit');
  await expect(otherTab.getByLabel('Official Bot URL')).toHaveValue('');
  expect(await otherTab.evaluate(() => sessionStorage.getItem('bothot:submission-draft:v1'))).toBeNull();
  await otherTab.close();
});
```

The dynamic Session resolver makes the mocked OAuth return visible to the newly loaded page. Add an authenticated submission test that:

1. Fills an invalid nested `x.ai` URL and asserts localized validation without a POST.
2. Asserts the reason input has `maxLength=200`, adds five citation inputs, and asserts the add button is disabled at five.
3. Intercepts `POST /api/v1/submissions`, asserts the exact JSON body, returns `{ result: 'accepted', submissionId: 'submission-1', message: 'accepted' }`, and asserts the success text plus removed draft key.
4. Repeats with a duplicate DTO and asserts the internal `/en/bots/existing-bot` link.
5. Returns 429 once and asserts all field values remain and retry is available.

- [ ] **Step 4: Write appeal E2E tests**

Create `tests/e2e/t11-appeal.spec.ts`. Mock `GET /api/v1/bots/example-bot?locale=en` from a complete `BotDetailDTO` fixture whose `appeals.authorVerification='verified'`, `canAppeal=true`, `activeAppeal=null`, `cooldownUntil=null`, and `safetyCard.ruleHits=[{ ruleId: 'R-01', evidence: 'English evidence' }]`.

Add these cases:

- `not_author` and `manual_required` each show the correct explanation and no submit button.
- An open appeal shows ID, opened time, and due time with no form.
- A cooldown shows the UTC cutoff and no form.
- Unauthenticated submit opens the dialog and passes `/en/appeal/example-bot` as the callback path.
- Authenticated valid submission intercepts `POST /api/v1/appeals`, asserts `botId`, selected rule, 10–2000-character reason, optional email, and at most 5 attachment URLs; returns a fixed open appeal 7 days later and asserts ID/due copy.
- A 409 `{ details: { cooldownUntil: '2026-12-20T00:00:00.000Z' } }` keeps all fields and displays only the safe date.
- A 422 `invalid_rule` displays the localized refresh guidance without raw server text.

- [ ] **Step 5: Write `/me` E2E tests**

Create `tests/e2e/me.spec.ts`. Mock `/api/v1/me`, `/api/v1/bookmarks`, `/api/v1/submissions`, and `/api/v1/appeals` with one item each and request counters.

Add these cases:

- Initial load requests only `/api/v1/me`; clicking each tab requests its existing endpoint, renders its DTO fields, and does not expose email, attachments, reasons, raw keys, submitter IDs, or reviewer IDs.
- Pagination forwards `page=2&pageSize=20` to the active endpoint and preserves the prior page if the next request fails, with stale-data text.
- Typed deletion remains disabled for empty/`delete` input, enables only for exact `DELETE`, sends `{ confirmation: 'DELETE', sessionId }`, and never calls `/api/auth/csrf` or `/api/auth/signout`. The mocked DELETE response clears both Session Cookie names; the client then probes `/api/auth/session` once and hard-navigates to `http://127.0.0.1:3000/en`.
- Cover post-delete Session probe results separately: JSON `null` and the same `userId` clear `bothot:submission-draft:v1`; aborted transport, non-2xx, malformed JSON, another user, and a stalled probe preserve it. Every case asserts exactly one DELETE and one home navigation.
- A stale `sessionId` receives 409, shows `t11.me.deleteConflict`, and preserves account state, confirmation, URL, and the replacement account draft.
- A staff `/me` fixture with role `ops` renders the administrator-contact copy and no enabled self-delete button.
- At a 390px viewport, tab controls and the login dialog remain keyboard reachable; Escape closes the dialog and focus returns to its trigger.

Mock the server-side cookie invalidation and direct Session probe at the browser boundary:

```ts
await page.route(DELETE_ENDPOINT, (route) => route.fulfill({
  json: { deletedAt: '2026-11-26T12:00:00.000Z', signedOut: true },
  headers: { 'set-cookie': 'authjs.session-token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' },
}));
await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
await page.route('http://127.0.0.1:3000/en', (route) => route.fulfill({
  contentType: 'text/html', body: '<!doctype html><html lang="en"><body>Signed out</body></html>',
}));
```

- [ ] **Step 6: Run the T-11 Chromium suite and verify GREEN**

Run:

```bash
pnpm test:e2e
```

Expected: PASS in Chromium only. The local dev server starts and stops through Playwright; every write/OAuth/Session/personal request is mocked, and non-local browser requests are aborted. Investigate failures without installing browsers, opening external network access, or using real credentials.

---

### Task 10: Run focused/full gates, review the diff, and verify acceptance

**Files:**
- No new files. Review every file listed in File Structure and the complete working-tree diff.

**Interfaces:**
- Consumes: all completed tasks and existing project scripts.
- Produces: recorded command results and US-11/US-13/T-11 acceptance evidence; no commit, push, PR, or deployment.

- [x] **Step 1: Run the focused Vitest suites**

Run:

```bash
pnpm vitest run tests/unit/public-api/contracts.test.ts tests/unit/rbac.test.ts tests/unit/public-api/client.test.ts tests/unit/public-api/auth-return.test.ts tests/unit/public-api/submission-draft.test.ts tests/unit/public-api/account.test.ts tests/integration/public-api-me-routes.test.ts tests/unit/public-api/submission.test.ts tests/unit/public-api/appeal.test.ts tests/unit/public-api/bookmark.test.ts tests/integration/public-api-submission-appeal-routes.test.ts
```

Expected: PASS. Existing submission limits, duplicate handling, appeal cooldown/open conflict, bookmark ordering, and route behavior remain unchanged.

- [x] **Step 2: Run focused coverage for the new Core/API surface**

Run:

```bash
pnpm vitest run tests/unit/public-api/client.test.ts tests/unit/public-api/account.test.ts tests/integration/public-api-me-routes.test.ts --coverage --coverage.include=src/lib/public-api/client.ts --coverage.include=src/lib/public-api/account.ts --coverage.include=src/app/api/v1/me/route.ts --coverage.include=src/app/api/v1/me/account/route.ts
```

Expected: PASS with at least 90% lines, functions, statements, and branches. Add tests for uncovered literal branches rather than lowering thresholds.

- [x] **Step 3: Run the full static and unit/coverage gates**

Run:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:coverage
pnpm check:compliance
```

Expected: typecheck/lint PASS, all Vitest tests PASS, every configured coverage threshold at least 90%, and compliance PASS with no banned guarantee wording.

- [x] **Step 4: Run Chromium E2E and the production build**

Run:

```bash
pnpm test:e2e
env AUTH_SECRET='build-only-secret-not-a-real-credential-0000000000' DATABASE_URL='postgresql://unused:unused@127.0.0.1:1/unused_build' NEXT_PUBLIC_SITE_URL='http://127.0.0.1:3000' NEXT_TELEMETRY_DISABLED=1 SENTRY_DSN='' pnpm build
```

Expected: all T-11 Chromium tests PASS and Next.js production build PASS. The explicit process environment overrides use only local/test-only values; do not print environment values, open the dummy database address, or use real credentials.

- [x] **Step 5: Check whitespace, scope, and protected files**

Run:

```bash
git diff --check
git status --short
git diff --stat
git diff --name-only
git diff -- prisma/schema.prisma src/lib/auth.ts src/lib/auth/config.ts AGENTS.md ARCHITECTURE.md STATE_MACHINES.md
```

Expected: `git diff --check` emits no output; status contains only the approved cumulative T08–T12 source/test/config changes and plans; the protected-file diff is empty. Review the complete diff for accidental secrets, raw configuration, attachment/email logging, unrelated ranking/audit changes, and generated artifacts. Remove no unrelated user work.

- [x] **Step 6: Record the acceptance matrix**

Mark each item only after its cited test or command has passed:

| Requirement | Evidence |
| --- | --- |
| US-11 AC1: only official `x.ai/bot/` URLs with immediate client feedback and server authority | Submission schema tests, form invalid-URL E2E, existing POST route tests |
| US-11 AC2: normalized duplicate gives detail link | Duplicate submission E2E and existing `createSubmission` tests |
| US-11 AC3: accepted submission shows ID/result and expected 48-hour review copy | Accepted submission E2E |
| US-11 AC4: same user limited per UTC day | Existing `tests/unit/public-api/submission.test.ts` daily-limit/concurrency cases and 429 retention E2E |
| US-11 AC5: login returns to same-language submit page with draft intact | Return-path unit test and mocked-login/tab-isolation E2E |
| US-13 AC1: only matching linked X author sees the form; other states explain why | Detail/appeal service tests and author-state E2E |
| US-13 AC2: open appeal exposes ID and deadline | Open-state and successful-submission appeal E2E |
| US-13 AC3: public result remains in existing detail/appeal DTOs | Existing detail/appeal tests; `/me` renders only public resolution fields |
| US-13 AC4: 30-day same-version/intersecting-rule cooldown and restoration after version change | Existing `evaluateAppealCooldown`/`createAppeal` tests and cooldown E2E |
| Cross-account appeal privacy: replacement identity never receives previous rules, reason, email, attachments, or validation state | Three RED→GREEN account-switch regressions plus same-user failure-retention cases in `tests/e2e/appeal.spec.ts` |
| `/me` profile, identities, upvotes, bookmarks, submissions, appeals | Account service tests and tab E2E using existing APIs |
| Ordinary-user soft delete with exact scrub and one audit transaction | Account transaction tests and DELETE route tests |
| Staff self-delete refusal and no active staff UI | Service/route 403 tests and staff `/me` E2E |
| Exact typed confirmation, same-origin, Session binding, no-store, server cookie invalidation, then bounded Session probe/draft clear | DELETE route tests, real Auth.js JWT route tests, and deletion E2E |
| No schema/auth-session/dependency/system/network changes | Package diff, protected-file diff, local-only Playwright config |
| Full quality gates | Typecheck, lint, full Vitest, full coverage, compliance, E2E, build, and diff-check output |

**Task 10 完成证据 / Completion evidence（2026-11-26）：**

- T11 专项 Chromium：`submission.spec.ts`、`appeal.spec.ts`、`me.spec.ts` 合计 54/54 passed。
- 全量 Chromium：109 passed，28 skipped；跳过项均为未配置测试 `DATABASE_URL` 的既有 T10 数据库详情用例。
- 全量 Vitest：79 files / 1371 tests passed；全量覆盖率 statements 97.55%、branches 94.32%、functions 99.74%、lines 99.1%。
- `pnpm typecheck`、`pnpm lint`、`pnpm check:compliance`、`git diff --check` 全部通过。
- 使用显式本地/test-only 环境覆盖运行 `pnpm build`：编译、TypeScript 与 12/12 静态页面生成全部通过。
- `prisma/schema.prisma`、`src/lib/auth.ts`、`src/lib/auth/config.ts`、`AGENTS.md`、`ARCHITECTURE.md`、`STATE_MACHINES.md` 的 tracked diff 为空；状态中没有真实 `.env`、凭据或构建产物。
- 账号删除安全复审：APPROVE；跨账号申诉隐私修复复审：APPROVE，无 Critical/Important 遗留项。
- US-11、US-13、`/me` 与普通用户删除验收矩阵全部满足；未提交、推送、创建 PR 或部署。

No Git commit or push is part of this plan or its completion criteria.
