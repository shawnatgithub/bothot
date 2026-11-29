'use client';

import { useSyncExternalStore, useState } from 'react';
import { useTranslations } from 'next-intl';
import { isInAppBrowser } from './browser';

type CopyState = 'idle' | 'copied' | 'failed';

function subscribe() {
  return () => undefined;
}

function getClientSnapshot() {
  return isInAppBrowser(navigator.userAgent);
}

function getServerSnapshot() {
  return false;
}

export function InAppBrowserNotice() {
  const visible = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const t = useTranslations('browserNotice');
  const [copyState, setCopyState] = useState<CopyState>('idle');

  if (!visible) return null;

  async function copyCurrentUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <aside
      aria-labelledby="in-app-browser-title"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-950"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="in-app-browser-title" className="text-sm font-bold">
            {t('title')}
          </h2>
          <p className="mt-1 text-sm leading-5">{t('description')}</p>
          {copyState === 'copied' ? (
            <p role="status" className="mt-1 text-sm font-medium">
              {t('copied')}
            </p>
          ) : null}
          {copyState === 'failed' ? (
            <p role="alert" className="mt-1 text-sm font-medium">
              {t('copyFailed')}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void copyCurrentUrl()}
          className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-amber-100"
        >
          {t('copy')}
        </button>
      </div>
    </aside>
  );
}
