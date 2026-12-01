'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CommandPalette, detectPlatform, paletteKeyAction, shortcutsFor } from './command-palette';
import type { Locale } from '@/types/api-contract';

const subscribeNothing = () => () => undefined;

/** 服务端渲染统一用非 Apple 键名，挂载后按真实平台显示，避免 hydration 差异。 */
function useToggleShortcut(): string {
  return useSyncExternalStore(
    subscribeNothing,
    () => shortcutsFor(detectPlatform(navigator.userAgent)).toggle,
    () => shortcutsFor('other').toggle,
  );
}

export function SearchEntry({ variant = 'navbar' }: { variant?: 'navbar' | 'sidebar' }) {
  const t = useTranslations('search');
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const toggleShortcut = useToggleShortcut();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = paletteKeyAction({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        editable: isEditableTarget(event.target as HTMLElement | null),
      });
      if (!action) return;
      event.preventDefault();
      setOpen((value) => (action === 'toggle' ? !value : true));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Meta+K Control+K"
        aria-label={t('open')}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${
          variant === 'navbar' ? 'w-56 xl:w-64' : 'w-full'
        } flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-app border border-app-border bg-app-surface px-3 text-sm text-app-muted transition-colors hover:border-app-accent hover:bg-app-surface-subtle`}
      >
        <span className="truncate">{t('placeholder')}</span>
        <span className="hidden shrink-0 items-center gap-1 sm:flex">
          <kbd className="rounded border border-app-border px-1.5 py-0.5 font-mono text-[0.6875rem]">
            {toggleShortcut}
          </kbd>
          <span aria-hidden="true">/</span>
        </span>
      </button>
      {open ? <CommandPalette onClose={() => setOpen(false)} locale={locale} /> : null}
    </>
  );
}

function isEditableTarget(target: HTMLElement | null): boolean {
  if (target === null) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
