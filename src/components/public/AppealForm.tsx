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
  CreateAppealSchema,
  type BotDetailDTO,
  type CreateAppealResponseDTO,
  type Locale,
} from '@/types/api-contract';

interface AppealFormProps {
  locale: Locale;
  slug: string;
}

interface AppealFields {
  ruleIds: string[];
  reason: string;
  contactEmail: string;
  attachments: string[];
}

type AppealField = keyof AppealFields;

interface DetailState {
  key: string;
  detail: BotDetailDTO | null;
  failed: boolean;
}

const EMPTY_FIELDS: AppealFields = {
  ruleIds: [],
  reason: '',
  contactEmail: '',
  attachments: [],
};
const EMPTY_INVALID_FIELDS: Record<AppealField, boolean> = {
  ruleIds: false,
  reason: false,
  contactEmail: false,
  attachments: false,
};
const INPUT_CLASS = 'mt-2 min-h-11 w-full rounded-lg border border-neutral-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2';
const BUTTON_CLASS = 'min-h-11 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

function formatAppealDate(iso: string, locale: Locale): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(timestamp));
}

function AppealDetails({
  appeal,
  locale,
}: {
  appeal: { id: string; openedAt: string; dueAt: string };
  locale: Locale;
}) {
  const t = useTranslations();
  return (
    <dl className="mt-4 grid gap-3 sm:grid-cols-3">
      <div>
        <dt className="text-sm text-neutral-500">{t('t11.appeal.appealId')}</dt>
        <dd className="mt-1 break-all font-medium">{appeal.id}</dd>
      </div>
      <div>
        <dt className="text-sm text-neutral-500">{t('t11.appeal.openedAt')}</dt>
        <dd className="mt-1">
          <time dateTime={appeal.openedAt}>{formatAppealDate(appeal.openedAt, locale)}</time>
        </dd>
      </div>
      <div>
        <dt className="text-sm text-neutral-500">{t('t11.appeal.dueAt')}</dt>
        <dd className="mt-1">
          <time dateTime={appeal.dueAt}>{formatAppealDate(appeal.dueAt, locale)}</time>
        </dd>
      </div>
    </dl>
  );
}

export function AppealForm({ locale, slug }: AppealFormProps) {
  const t = useTranslations();
  const { status, data } = useSession();
  const { openLogin } = useLoginDialog();
  const sessionUserId = data?.user.id ?? null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [detailState, setDetailState] = useState<DetailState>({
    key: '',
    detail: null,
    failed: false,
  });
  const [fields, setFields] = useState<AppealFields>(EMPTY_FIELDS);
  const [invalidFields, setInvalidFields] = useState<Record<AppealField, boolean>>(EMPTY_INVALID_FIELDS);
  const [validationFailed, setValidationFailed] = useState(false);
  const [fieldsUserId, setFieldsUserId] = useState(sessionUserId);
  if (fieldsUserId !== sessionUserId) {
    setFieldsUserId(sessionUserId);
    setFields(EMPTY_FIELDS);
    setInvalidFields(EMPTY_INVALID_FIELDS);
    setValidationFailed(false);
  }
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{
    key: string;
    error: PublicApiClientError;
  } | null>(null);
  const [resultState, setResultState] = useState<{
    key: string;
    result: CreateAppealResponseDTO;
  } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const requestKey = JSON.stringify([locale, slug, status, sessionUserId, refreshVersion]);
  const submitting = submittingKey === requestKey;
  const isLoading = status === 'loading' || detailState.key !== requestKey;
  const loadFailed = !isLoading && detailState.failed;
  const detail = !isLoading && !loadFailed ? detailState.detail : null;
  const error = errorState?.key === requestKey ? errorState.error : null;
  const cooldownError = error?.status === 409 ? error.details?.cooldownUntil : null;
  const result = resultState?.key === requestKey ? resultState.result : null;

  useEffect(() => {
    if (status === 'loading') return;
    const controller = new AbortController();

    void apiRequest<BotDetailDTO>(
      `/api/v1/bots/${encodeURIComponent(slug)}?locale=${locale}`,
      { signal: controller.signal },
    ).then((value) => {
      if (controller.signal.aborted) return;
      setDetailState({ key: requestKey, detail: value, failed: false });
    }).catch((cause: unknown) => {
      if (isAbortError(cause) || controller.signal.aborted) return;
      if (
        cause instanceof PublicApiClientError
        && (cause.code === 'unauthenticated' || cause.status === 401)
      ) {
        openLogin();
      }
      setDetailState({ key: requestKey, detail: null, failed: true });
    });

    return () => controller.abort();
  }, [locale, openLogin, requestKey, sessionUserId, slug, status]);

  useEffect(() => () => requestRef.current?.abort(), [requestKey]);

  const currentRuleIds = detail
    ? [...new Set(detail.safetyCard.ruleHits.map((hit) => hit.ruleId))]
    : [];
  const selectedRuleIds = fields.ruleIds.filter((ruleId) => currentRuleIds.includes(ruleId));
  const cooldownUntil = detail?.appeals.cooldownUntil ?? null;

  function payloadFromFields(value: AppealFields, ruleIds = selectedRuleIds) {
    const attachments = value.attachments
      .map((attachment) => attachment.trim())
      .filter(Boolean);
    return {
      botId: detail?.id ?? '',
      ruleIds,
      reason: value.reason.trim(),
      ...(value.contactEmail.trim() ? { contactEmail: value.contactEmail.trim() } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    };
  }

  function updateFields(patch: Partial<AppealFields>) {
    const next = { ...fields, ...patch };
    const nextRuleIds = patch.ruleIds ?? selectedRuleIds;
    setFields(next);
    setErrorState(null);
    setResultState(null);
    if (CreateAppealSchema.safeParse(payloadFromFields(next, nextRuleIds)).success) {
      setValidationFailed(false);
      setInvalidFields({ ruleIds: false, reason: false, contactEmail: false, attachments: false });
    }
  }

  function validateField(field: AppealField) {
    const parsed = CreateAppealSchema.safeParse(payloadFromFields(fields));
    const invalid = !parsed.success
      && parsed.error.issues.some((issue) => issue.path[0] === field);
    setInvalidFields((current) => ({ ...current, [field]: invalid }));
  }

  function refreshDetail() {
    setErrorState(null);
    setResultState(null);
    setRefreshVersion((current) => current + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || isLoading || submitting) return;

    const parsed = CreateAppealSchema.safeParse(payloadFromFields(fields));
    if (!parsed.success) {
      setInvalidFields({
        ruleIds: parsed.error.issues.some((issue) => issue.path[0] === 'ruleIds'),
        reason: parsed.error.issues.some((issue) => issue.path[0] === 'reason'),
        contactEmail: parsed.error.issues.some((issue) => issue.path[0] === 'contactEmail'),
        attachments: parsed.error.issues.some((issue) => issue.path[0] === 'attachments'),
      });
      setValidationFailed(true);
      setErrorState(null);
      return;
    }

    setValidationFailed(false);
    setInvalidFields({ ruleIds: false, reason: false, contactEmail: false, attachments: false });
    setErrorState(null);
    if (status !== 'authenticated') {
      openLogin();
      return;
    }

    const controller = new AbortController();
    requestRef.current = controller;
    setSubmittingKey(requestKey);
    try {
      const response = await apiRequest<CreateAppealResponseDTO>('/api/v1/appeals', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setResultState({ key: requestKey, result: response });
      setFields(EMPTY_FIELDS);
    } catch (cause) {
      if (isAbortError(cause) || controller.signal.aborted) return;
      const clientError = cause instanceof PublicApiClientError
        ? cause
        : new PublicApiClientError('internal_error', 500);
      setErrorState({ key: requestKey, error: clientError });
      if (clientError.code === 'unauthenticated' || clientError.status === 401) openLogin();
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setSubmittingKey(null);
      }
    }
  }

  return (
    <section className="mx-auto max-w-2xl px-4 py-8" aria-labelledby="appeal-form-title">
      <Link
        href={`/${locale}/bots/${encodeURIComponent(slug)}`}
        className="inline-flex min-h-11 items-center text-sm text-brand-700 underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {t('t11.common.backToBot')}
      </Link>
      <h1 id="appeal-form-title" className="mt-3 text-3xl font-bold tracking-tight">
        {t('t11.appeal.title')}
      </h1>
      <p className="mt-3 text-neutral-600">{t('t11.appeal.description')}</p>

      {isLoading ? (
        <p role="status" className="mt-6 rounded-lg bg-neutral-50 p-4 text-sm text-neutral-600">
          {t('t11.common.loading')}
        </p>
      ) : loadFailed ? (
        <div role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-sm text-red-900">
          <p>{t('t11.appeal.loadFailed')}</p>
          <button
            type="button"
            onClick={refreshDetail}
            className={`${BUTTON_CLASS} mt-3 border border-red-300 bg-white text-red-900 hover:bg-red-100`}
          >
            {t('t11.common.retry')}
          </button>
        </div>
      ) : detail?.appeals.activeAppeal ? (
        <div className="mt-6 rounded-lg border border-neutral-200 p-4">
          <h2 className="font-semibold">{t('t11.appeal.openTitle')}</h2>
          <AppealDetails appeal={detail.appeals.activeAppeal} locale={locale} />
        </div>
      ) : cooldownUntil ? (
        <div className="mt-6 rounded-lg border border-neutral-200 p-4">
          <h2 className="font-semibold">{t('t11.appeal.cooldownTitle')}</h2>
          <p className="mt-2 text-sm">
            {t.rich('t11.appeal.cooldownUntil', {
              date: () => (
                <time dateTime={cooldownUntil}>
                  {formatAppealDate(cooldownUntil, locale)}
                </time>
              ),
            })}
          </p>
        </div>
      ) : detail?.appeals.authorVerification === 'unauthenticated' ? (
        <button
          type="button"
          onClick={() => openLogin()}
          className={`${BUTTON_CLASS} mt-6`}
        >
          {t('t11.appeal.signIn')}
        </button>
      ) : detail?.appeals.authorVerification === 'not_author' ? (
        <p className="mt-6 rounded-lg bg-neutral-50 p-4 text-sm">{t('t11.appeal.notAuthor')}</p>
      ) : detail?.appeals.authorVerification === 'manual_required' ? (
        <p className="mt-6 rounded-lg bg-neutral-50 p-4 text-sm">{t('t11.appeal.manualRequired')}</p>
      ) : !detail ? null : detail.safetyCard.safetyLevel === 'green' || !detail.appeals.canAppeal ? (
        <p className="mt-6 rounded-lg bg-neutral-50 p-4 text-sm">{t('t11.appeal.notAppealable')}</p>
      ) : result ? (
        <div role="status" className="mt-6 rounded-lg bg-neutral-50 p-4">
          <h2 className="font-semibold">{t('t11.appeal.successTitle')}</h2>
          <p className="mt-2 text-sm text-neutral-600">{t('t11.appeal.successDescription')}</p>
          <AppealDetails appeal={result} locale={locale} />
        </div>
      ) : (
        <form className="mt-6 space-y-6" noValidate onSubmit={(event) => void submit(event)} aria-busy={submitting}>
          {locale === 'zh' && detail.safetyCard.fallbackToEnglish ? (
            <p role="note" className="rounded-lg bg-yellow-50 p-3 text-sm text-yellow-900">
              {t('detail.safety.fallbackNotice')}
            </p>
          ) : null}
          <fieldset disabled={submitting}>
            <legend className="font-medium">{t('t11.appeal.rulesLabel')}</legend>
            <div className="mt-3 space-y-3">
              {detail.safetyCard.ruleHits.map((hit, index) => {
                const metadataKey = `auditRules.${hit.ruleId}`;
                const known = t.has(`${metadataKey}.name`);
                return (
                  <div key={`${hit.ruleId}-${index}`} className="rounded-lg border border-neutral-200 p-3">
                    <label htmlFor={`appeal-rule-${index}`} className="flex min-h-11 cursor-pointer items-start gap-3">
                      <input
                        id={`appeal-rule-${index}`}
                        type="checkbox"
                        className="mt-1 h-4 w-4"
                        checked={selectedRuleIds.includes(hit.ruleId)}
                        aria-invalid={invalidFields.ruleIds ? true : undefined}
                        aria-describedby={validationFailed ? 'appeal-form-error' : undefined}
                        onChange={(event) => updateFields({
                          ruleIds: event.target.checked
                            ? [...selectedRuleIds, hit.ruleId]
                            : selectedRuleIds.filter((ruleId) => ruleId !== hit.ruleId),
                        })}
                      />
                      <span className="min-w-0 break-all font-medium">
                        {hit.ruleId} — {known ? t(`${metadataKey}.name`) : t('detail.safety.unknownRule')}
                      </span>
                    </label>
                    <p id={`appeal-rule-evidence-${index}`} className="mt-1 whitespace-pre-wrap break-all pl-7 text-sm text-neutral-600">
                      {hit.evidence}
                    </p>
                  </div>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="appeal-reason" className="font-medium">{t('t11.appeal.reasonLabel')}</label>
            <textarea
              id="appeal-reason"
              rows={6}
              minLength={10}
              maxLength={2000}
              value={fields.reason}
              disabled={submitting}
              aria-invalid={invalidFields.reason ? true : undefined}
              aria-describedby={`appeal-reason-hint${validationFailed ? ' appeal-form-error' : ''}`}
              onChange={(event) => updateFields({ reason: event.target.value })}
              onBlur={() => validateField('reason')}
              className={INPUT_CLASS}
            />
            <div id="appeal-reason-hint" className="mt-1 flex justify-between gap-3 text-sm text-neutral-600">
              <span>{t('t11.appeal.reasonHint')}</span>
              <span>{fields.reason.length}/2000</span>
            </div>
          </div>

          <div>
            <label htmlFor="appeal-email" className="font-medium">{t('t11.appeal.emailLabel')}</label>
            <input
              id="appeal-email"
              type="email"
              autoComplete="email"
              value={fields.contactEmail}
              disabled={submitting}
              aria-invalid={invalidFields.contactEmail ? true : undefined}
              aria-describedby={validationFailed ? 'appeal-form-error' : undefined}
              onChange={(event) => updateFields({ contactEmail: event.target.value })}
              onBlur={() => validateField('contactEmail')}
              className={INPUT_CLASS}
            />
          </div>

          <fieldset disabled={submitting}>
            <legend className="font-medium">{t('t11.appeal.attachmentsLabel')}</legend>
            <div className="mt-2 space-y-3">
              {fields.attachments.map((attachment, index) => (
                <div key={index} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`appeal-attachment-${index}`} className="sr-only">
                      {t('t11.appeal.attachmentsLabel')} {index + 1}
                    </label>
                    <input
                      id={`appeal-attachment-${index}`}
                      type="url"
                      inputMode="url"
                      value={attachment}
                      placeholder={t('t11.appeal.attachmentPlaceholder')}
                      aria-invalid={invalidFields.attachments ? true : undefined}
                      aria-describedby={validationFailed ? 'appeal-form-error' : undefined}
                      onChange={(event) => {
                        const attachments = [...fields.attachments];
                        attachments[index] = event.target.value;
                        updateFields({ attachments });
                      }}
                      onBlur={() => validateField('attachments')}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => updateFields({
                      attachments: fields.attachments.filter((_, attachmentIndex) => attachmentIndex !== index),
                    })}
                    className={`${BUTTON_CLASS} border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`}
                  >
                    {t('t11.appeal.removeAttachment', { index: index + 1 })}
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={submitting || fields.attachments.length >= 5}
              onClick={() => updateFields({ attachments: [...fields.attachments, ''] })}
              className={`${BUTTON_CLASS} mt-3 border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50`}
            >
              {t('t11.appeal.addAttachment')}
            </button>
            <p className="mt-2 text-sm text-neutral-600">{t('t11.appeal.attachmentsPrivate')}</p>
          </fieldset>

          {validationFailed ? (
            <p id="appeal-form-error" role="alert" className="text-sm text-red-700">
              {t('t11.appeal.invalid')}
            </p>
          ) : null}
          {error ? (
            <div role="alert" className="space-y-3 text-sm text-red-700">
              <p>{t(`t11.errors.${error.code}`)}</p>
              {error.status === 409 && error.details?.appealId ? (
                <p className="break-all">{t('t11.appeal.appealId')}: {error.details.appealId}</p>
              ) : null}
              {cooldownError ? (
                <div>
                  <p className="font-medium">{t('t11.appeal.cooldownTitle')}</p>
                  <p>
                    {t.rich('t11.appeal.cooldownUntil', {
                      date: () => (
                        <time dateTime={cooldownError}>
                          {formatAppealDate(cooldownError, locale)}
                        </time>
                      ),
                    })}
                  </p>
                </div>
              ) : null}
              {error.code === 'invalid_rule' ? (
                <button
                  type="button"
                  onClick={refreshDetail}
                  className={`${BUTTON_CLASS} border border-red-300 bg-white text-red-900 hover:bg-red-100`}
                >
                  {t('t11.appeal.refreshDetails')}
                </button>
              ) : null}
            </div>
          ) : null}

          <button type="submit" disabled={submitting} className={BUTTON_CLASS}>
            {submitting ? t('t11.common.submitting') : t('t11.appeal.submit')}
          </button>
        </form>
      )}
    </section>
  );
}
