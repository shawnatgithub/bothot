'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/types/api-contract';

export interface Suggestion {
  kind: 'bot' | 'page';
  label: string;
  href: string;
}

const PAGE_LINKS = [
  { key: 'leaderboard', href: '/leaderboard' },
  { key: 'botSquare', href: '/square' },
  { key: 'new', href: '/new' },
  { key: 'trending', href: '/trending' },
  { key: 'news', href: '/news' },
  { key: 'methodology', href: '/methodology' },
  { key: 'submit', href: '/submit' },
] as const;

const SUGGESTION_LIMIT = 5;
const DEBOUNCE_MS = 200;
const MIN_QUERY = 2;

export function filterSuggestions(
  query: string,
  items: ReadonlyArray<Suggestion>,
): Suggestion[] {
  const term = query.trim().toLowerCase();
  if (!term) return [...items];
  return items.filter((item) => item.label.toLowerCase().includes(term));
}

export function shortcutsFor(platform: 'mac' | 'other'): { toggle: string; inline: string } {
  return platform === 'mac' ? { toggle: '⌘K', inline: '/' } : { toggle: 'Ctrl K', inline: '/' };
}

export function detectPlatform(userAgent: string): 'mac' | 'other' {
  return /Mac|iPhone|iPad/.test(userAgent) ? 'mac' : 'other';
}

export function paletteKeyAction(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  editable?: boolean;
}): 'toggle' | 'open' | null {
  const { key, metaKey = false, ctrlKey = false, altKey = false, editable = false } = event;
  if ((metaKey || ctrlKey) && !altKey && key.toLowerCase() === 'k') return 'toggle';
  if (key === '/' && !metaKey && !ctrlKey && !altKey && !editable) return 'open';
  return null;
}

export function nextActiveIndex(key: string, current: number, total: number): number {
  if (total <= 0) return 0;
  if (key === 'ArrowDown') return (current + 1) % total;
  if (key === 'ArrowUp') return (current - 1 + total) % total;
  return current;
}

/** 无候选项时，Enter 仍要落到总榜的 q 检索页，避免输入后死路。 */
export function searchFallbackHref(query: string): string | null {
  const term = query.trim();
  return term.length === 0 ? null : `/leaderboard?q=${encodeURIComponent(term)}`;
}

/** 仅在需要时挂载；卸载即重置，避免在 effect 里同步 setState。 */
export function CommandPalette({
  onClose,
  locale,
}: {
  onClose: () => void;
  locale: Locale;
}) {
  const t = useTranslations('search');
  const tNav = useTranslations('nav');
  const router = useRouter();
  const listId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [pending, setPending] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const quickLinks = useMemo<Suggestion[]>(
    () => PAGE_LINKS.map((link) => ({ kind: 'page', label: tNav(link.key), href: link.href })),
    [tNav],
  );

  useEffect(() => {
    dialogRef.current?.showModal();
    inputRef.current?.focus();
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < MIN_QUERY) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setPending(true);
      void fetch(
        `/api/v1/leaderboard?q=${encodeURIComponent(term)}&pageSize=${SUGGESTION_LIMIT}&locale=${locale}&board=all_time`,
        { signal: controller.signal },
      )
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((payload: { items?: Array<{ slug: string; name: string }> }) => {
          setResults(
            (payload.items ?? []).map((item) => ({
              kind: 'bot',
              label: item.name,
              href: `/bots/${encodeURIComponent(item.slug)}`,
            })),
          );
        })
        .catch(() => setResults([]))
        .finally(() => setPending(false));
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [locale, query]);

  const searching = pending && query.trim().length >= MIN_QUERY;
  const options = useMemo(() => {
    if (query.trim().length < MIN_QUERY) return quickLinks;
    return [...results, ...filterSuggestions(query, quickLinks)].slice(0, SUGGESTION_LIMIT);
  }, [query, quickLinks, results]);

  const commit = useCallback(() => {
    const target = options[activeIndex]?.href ?? searchFallbackHref(query);
    if (!target) return;
    onClose();
    router.push(target);
  }, [activeIndex, onClose, options, query, router]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('label')}
      aria-modal="true"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-app-ink backdrop:bg-app-ink/40"
    >
      <div className="mx-auto mt-[12vh] w-full max-w-xl overflow-hidden rounded-app border border-app-border bg-app-surface shadow-xl">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={t('label')}
          value={query}
          maxLength={100}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => nextActiveIndex(event.key, index, options.length));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
          placeholder={t('placeholder')}
          className="h-12 w-full border-b border-app-border bg-app-surface px-4 text-base text-app-ink outline-none placeholder:text-app-muted"
        />
        <ul id={listId} role="listbox" aria-label={t('results')} className="max-h-80 overflow-y-auto py-2">
          {searching ? (
            <li className="px-4 py-2 text-sm text-app-muted">{t('searching')}</li>
          ) : null}
          {options.map((option, index) => (
            <li
              key={`${option.kind}:${option.href}`}
              role="option"
              aria-selected={index === activeIndex}
            >
              <Link
                href={option.href}
                onClick={onClose}
                className={`flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm ${
                  index === activeIndex
                    ? 'bg-app-accent-soft text-brand-800'
                    : 'text-app-ink hover:bg-app-surface-subtle'
                }`}
              >
                <span className="truncate">{option.label}</span>
                <span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-app-muted">
                  {t(option.kind)}
                </span>
              </Link>
            </li>
          ))}
          {!searching && options.length === 0 ? (
            <li className="px-4 py-6 text-sm text-app-muted">{t('noResults')}</li>
          ) : null}
        </ul>
        <p className="border-t border-app-border px-4 py-2 text-xs text-app-muted">{t('hint')}</p>
      </div>
    </dialog>
  );
}
