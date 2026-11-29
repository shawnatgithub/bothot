'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLoginDialog } from '@/components/public/login-dialog-provider';
import {
  apiRequest,
  isAbortError,
  PublicApiClientError,
} from '@/lib/public-api/client';
import {
  clearSubmissionDraft,
  getSubmissionDraftStorage,
  readSubmissionDraft,
  writeSubmissionDraft,
  type SubmissionDraft,
} from '@/components/public/submission-draft';
import {
  CreateSubmissionSchema,
  type CreateSubmissionResponseDTO,
  type Locale,
} from '@/types/api-contract';

interface SubmissionFormProps {
  locale: Locale;
}

type DraftField = 'url' | 'reason' | 'citationUrls';

const EMPTY_DRAFT: SubmissionDraft = { url: '', reason: '', citationUrls: [] };
const INPUT_CLASS = 'mt-2 min-h-11 w-full rounded-lg border border-neutral-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2';
const BUTTON_CLASS = 'min-h-11 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

export function SubmissionForm({ locale }: SubmissionFormProps) {
  const t = useTranslations();
  const { status } = useSession();
  const { openLogin } = useLoginDialog();
  const [draft, setDraft] = useState<SubmissionDraft>(EMPTY_DRAFT);
  const [restored, setRestored] = useState(false);
  const [draftUnavailable, setDraftUnavailable] = useState(false);
  const [invalidFields, setInvalidFields] = useState<Record<DraftField, boolean>>({
    url: false,
    reason: false,
    citationUrls: false,
  });
  const [validationFailed, setValidationFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<PublicApiClientError | null>(null);
  const [result, setResult] = useState<CreateSubmissionResponseDTO | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const storage = getSubmissionDraftStorage();
      const saved = storage ? readSubmissionDraft(storage) : null;
      setDraft(saved ?? EMPTY_DRAFT);
      setDraftUnavailable(storage === null);
      setRestored(true);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => () => requestRef.current?.abort(), []);

  function persistDraft(value: SubmissionDraft) {
    const storage = getSubmissionDraftStorage();
    if (!storage) {
      setDraftUnavailable(true);
      return;
    }

    const hasInput = value.url.length + value.reason.length
      + value.citationUrls.join('').length > 0;
    if (!hasInput) {
      clearSubmissionDraft(storage);
      setDraftUnavailable(false);
      return;
    }
    setDraftUnavailable(!writeSubmissionDraft(storage, value));
  }

  function payloadFromDraft(value: SubmissionDraft) {
    return {
      url: value.url,
      ...(value.reason ? { reason: value.reason } : {}),
      ...(value.citationUrls.length > 0 ? { citationUrls: value.citationUrls } : {}),
    };
  }

  function validateField(field: DraftField, value = draft) {
    const parsed = CreateSubmissionSchema.safeParse(payloadFromDraft(value));
    const invalid = !parsed.success
      && parsed.error.issues.some((issue) => issue.path[0] === field);
    setInvalidFields((current) => ({ ...current, [field]: invalid }));
    return !invalid;
  }

  function updateDraft(patch: Partial<SubmissionDraft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    persistDraft(next);
    setResult(null);
    if (patch.url !== undefined) validateField('url', next);
    if (patch.reason !== undefined) validateField('reason', next);
    if (patch.citationUrls !== undefined) validateField('citationUrls', next);
  }

  function clearDraft() {
    persistDraft(EMPTY_DRAFT);
    setDraft(EMPTY_DRAFT);
    setInvalidFields({ url: false, reason: false, citationUrls: false });
    setValidationFailed(false);
    setError(null);
    setResult(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restored || submitting || status === 'loading') return;

    const parsed = CreateSubmissionSchema.safeParse(payloadFromDraft(draft));
    if (!parsed.success) {
      setInvalidFields({
        url: parsed.error.issues.some((issue) => issue.path[0] === 'url'),
        reason: parsed.error.issues.some((issue) => issue.path[0] === 'reason'),
        citationUrls: parsed.error.issues.some((issue) => issue.path[0] === 'citationUrls'),
      });
      setValidationFailed(true);
      setError(null);
      return;
    }

    setValidationFailed(false);
    setInvalidFields({ url: false, reason: false, citationUrls: false });
    setError(null);
    if (status === 'unauthenticated') {
      openLogin();
      return;
    }

    const controller = new AbortController();
    requestRef.current = controller;
    setSubmitting(true);
    try {
      const response = await apiRequest<CreateSubmissionResponseDTO>('/api/v1/submissions', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        signal: controller.signal,
      });
      persistDraft(EMPTY_DRAFT);
      setDraft(EMPTY_DRAFT);
      setResult(response);
    } catch (cause) {
      if (isAbortError(cause)) return;
      const clientError = cause instanceof PublicApiClientError
        ? cause
        : new PublicApiClientError('internal_error', 500);
      setError(clientError);
      if (clientError.code === 'unauthenticated' || clientError.status === 401) openLogin();
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setSubmitting(false);
      }
    }
  }

  const submitDisabled = !restored || submitting || status === 'loading';

  return (
    <section className="mx-auto max-w-2xl px-4 py-8" aria-labelledby="submission-title">
      <h1 id="submission-title" className="text-3xl font-bold tracking-tight">
        {t('t11.submission.title')}
      </h1>
      <p className="mt-3 text-neutral-600">{t('t11.submission.description')}</p>

      {draftUnavailable ? (
        <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('t11.submission.draftUnavailable')}
        </p>
      ) : null}

      <form className="mt-6 space-y-6" noValidate onSubmit={(event) => void submit(event)}>
        <div>
          <label htmlFor="submission-url" className="font-medium">
            {t('t11.submission.urlLabel')}
          </label>
          <input
            id="submission-url"
            name="url"
            type="url"
            autoComplete="url"
            required
            value={draft.url}
            placeholder={t('t11.submission.urlPlaceholder')}
            aria-invalid={invalidFields.url ? true : undefined}
            aria-describedby={validationFailed ? 'submission-form-error' : undefined}
            disabled={submitting}
            onChange={(event) => updateDraft({ url: event.target.value })}
            onBlur={() => validateField('url')}
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label htmlFor="submission-reason" className="font-medium">
            {t('t11.submission.reasonLabel')}
          </label>
          <textarea
            id="submission-reason"
            name="reason"
            rows={4}
            maxLength={200}
            value={draft.reason}
            aria-invalid={invalidFields.reason ? true : undefined}
            aria-describedby={`submission-reason-hint${validationFailed ? ' submission-form-error' : ''}`}
            disabled={submitting}
            onChange={(event) => updateDraft({ reason: event.target.value })}
            onBlur={() => validateField('reason')}
            className={INPUT_CLASS}
          />
          <div id="submission-reason-hint" className="mt-1 flex justify-between gap-3 text-sm text-neutral-600">
            <span>{t('t11.submission.reasonHint')}</span>
            <span>{draft.reason.length}/200</span>
          </div>
        </div>

        <fieldset disabled={submitting}>
          <legend className="font-medium">{t('t11.submission.citationsLabel')}</legend>
          <div className="mt-2 space-y-3">
            {draft.citationUrls.map((citation, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`submission-citation-${index}`} className="sr-only">
                    {t('t11.submission.citationsLabel')} {index + 1}
                  </label>
                  <input
                    id={`submission-citation-${index}`}
                    type="url"
                    inputMode="url"
                    value={citation}
                    placeholder={t('t11.submission.citationPlaceholder')}
                    aria-invalid={invalidFields.citationUrls ? true : undefined}
                    aria-describedby={validationFailed ? 'submission-form-error' : undefined}
                    onChange={(event) => {
                      const citationUrls = [...draft.citationUrls];
                      citationUrls[index] = event.target.value;
                      updateDraft({ citationUrls });
                    }}
                    onBlur={() => validateField('citationUrls')}
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => updateDraft({
                    citationUrls: draft.citationUrls.filter((_, citationIndex) => citationIndex !== index),
                  })}
                  className={`${BUTTON_CLASS} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`}
                >
                  {t('t11.submission.removeCitation', { index: index + 1 })}
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={submitting || draft.citationUrls.length >= 5}
            onClick={() => updateDraft({ citationUrls: [...draft.citationUrls, ''] })}
            className={`${BUTTON_CLASS} mt-3 border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`}
          >
            {t('t11.submission.addCitation')}
          </button>
        </fieldset>

        {validationFailed ? (
          <p id="submission-form-error" role="alert" className="text-sm text-red-700">
            {t('t11.submission.invalid')}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {t(`t11.errors.${error.code}`)}
          </p>
        ) : null}
        {result ? (
          <div role="status" className="rounded-lg bg-neutral-50 p-4 text-sm">
            <p>
              {t(`t11.submission.${result.result}`)}
            </p>
            {result.submissionId ? (
              <p className="mt-1">{t('t11.submission.submissionId', { id: result.submissionId })}</p>
            ) : null}
            {result.result === 'duplicate' && result.existingBotSlug ? (
              <Link
                href={`/${locale}/bots/${encodeURIComponent(result.existingBotSlug)}`}
                className="mt-2 inline-flex min-h-11 items-center text-brand-700 underline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {t('t11.submission.viewExisting')}
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={submitDisabled} className={BUTTON_CLASS}>
            {submitting ? t('t11.common.submitting') : t('t11.submission.submit')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={clearDraft}
            className={`${BUTTON_CLASS} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`}
          >
            {t('t11.submission.clear')}
          </button>
        </div>
      </form>
    </section>
  );
}
