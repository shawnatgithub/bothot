'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { getProviders, signIn } from 'next-auth/react';
import { sanitizeCallbackPath } from './callback-path';

type ProviderDirectory = Record<string, unknown>;
type SignInProvider = 'github' | 'twitter';

interface LoginDialogProps {
  callbackPath: string;
  onClose: () => void;
}

export function LoginDialog({ callbackPath, onClose }: LoginDialogProps) {
  const locale = useLocale();
  const t = useTranslations('login');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [providers, setProviders] = useState<ProviderDirectory | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<SignInProvider | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    dialog?.showModal();
    dialog?.querySelector<HTMLButtonElement>('[data-dialog-close]')?.focus();

    return () => {
      dialog?.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    let active = true;

    void getProviders()
      .then((result) => {
        if (active) setProviders(result ?? {});
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const providerOptions = [
    { id: 'github' as const, label: t('github') },
    { id: 'twitter' as const, label: t('x') },
  ].filter((option) => providers?.[option.id] !== undefined);

  const isLoading = providers === null && !loadFailed;
  const hasNoProviders = providers !== null && providerOptions.length === 0;
  const showXFallback = Boolean(providers?.github && !providers.twitter);

  async function startSignIn(provider: SignInProvider) {
    if (pendingProvider) return;

    setPendingProvider(provider);
    setSignInFailed(false);
    try {
      await signIn(provider, {
        redirectTo: sanitizeCallbackPath(callbackPath, locale),
      });
    } catch {
      setPendingProvider(null);
      setSignInFailed(true);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="login-dialog-title"
      aria-describedby="login-dialog-description"
      aria-busy={isLoading || pendingProvider !== null}
      onCancel={(event) => {
        event.preventDefault();
        if (pendingProvider === null) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pendingProvider === null) onClose();
      }}
      className="w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-neutral-200 bg-white p-0 text-neutral-950 shadow-2xl"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="login-dialog-title" className="text-xl font-bold">
            {t('title')}
          </h2>
          <button
            type="button"
            data-dialog-close
            disabled={pendingProvider !== null}
            onClick={onClose}
            className="rounded-full border border-neutral-300 px-3 py-1 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
          >
            {t('close')}
          </button>
        </div>
        <p id="login-dialog-description" className="mt-2 text-sm leading-6 text-neutral-600">
          {t('description')}
        </p>

        <div className="mt-6 space-y-3" aria-live="polite">
          {isLoading ? <p className="text-sm text-neutral-600">{t('loading')}</p> : null}
          {loadFailed ? (
            <p role="alert" className="text-sm text-red-700">
              {t('loadError')}
            </p>
          ) : null}
          {hasNoProviders ? (
            <p className="text-sm text-neutral-600">{t('unavailable')}</p>
          ) : null}
          {showXFallback ? (
            <p className="text-sm text-neutral-600">{t('xUnavailable')}</p>
          ) : null}
          {signInFailed ? (
            <p role="alert" className="text-sm text-red-700">
              {t('signInError')}
            </p>
          ) : null}
          {pendingProvider ? (
            <p className="text-sm text-neutral-600">{t('pending')}</p>
          ) : null}

          {providerOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={pendingProvider !== null}
              onClick={() => void startSignIn(option.id)}
              className="flex w-full items-center justify-center rounded-lg border border-neutral-300 px-4 py-3 text-sm font-semibold hover:bg-neutral-100 disabled:cursor-wait disabled:opacity-60"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
