'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Locale } from '@/types/api-contract';
import { shareUrl } from './format';

function legacyCopy(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  try {
    document.body.appendChild(textarea);
    textarea.select();
    return document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

export interface ShareButtonProps {
  name: string;
  summary: string;
  locale: Locale;
  slug: string;
}

export function ShareButton({ name, summary, locale, slug }: ShareButtonProps) {
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<'shared' | 'copied' | 'cancelled' | 'failed' | null>(null);

  async function share() {
    setPending(true);
    setResult(null);
    try {
      setResult(await shareUrl({
        origin: window.location.origin,
        locale,
        slug,
        title: name,
        text: summary,
        share: typeof navigator.share === 'function' ? navigator.share.bind(navigator) : undefined,
        writeText: typeof navigator.clipboard?.writeText === 'function'
          ? navigator.clipboard.writeText.bind(navigator.clipboard)
          : undefined,
        copyFallback: legacyCopy,
      }));
    } catch {
      setResult('failed');
    } finally {
      setPending(false);
    }
  }

  const statusKey = result === 'cancelled'
    ? 'detail.actions.shareCancelled'
    : result === 'failed'
      ? 'detail.actions.shareFailed'
      : result === 'shared'
        ? 'detail.actions.shared'
        : 'detail.actions.copied';

  return (
    <div>
      <button
        data-testid="share-button"
        type="button"
        onClick={() => void share()}
        disabled={pending}
        aria-busy={pending}
        className="min-h-11 rounded border border-neutral-300 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {t(pending ? 'detail.actions.sharing' : 'detail.actions.share')}
      </button>
      <p data-testid="share-status" aria-live="polite" className="mt-1 text-sm text-neutral-600">
        {result ? t(statusKey) : ''}
      </p>
    </div>
  );
}
