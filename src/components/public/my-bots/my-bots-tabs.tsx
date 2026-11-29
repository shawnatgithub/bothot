'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { MyBotsView } from '@/types/api-contract';
import { MY_BOTS_VIEWS } from './my-bots-query';

export function MyBotsTabs({
  view,
  onChange,
  children,
}: {
  view: MyBotsView;
  onChange: (query: { view: MyBotsView; page: 1 }) => void;
  children?: ReactNode;
}) {
  const t = useTranslations('myBots');
  const tablistRef = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = Number(tablistRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.dataset.index ?? 0);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? MY_BOTS_VIEWS.length - 1
        : event.key === 'ArrowRight' ? (current + 1) % MY_BOTS_VIEWS.length
          : (current - 1 + MY_BOTS_VIEWS.length) % MY_BOTS_VIEWS.length;
    event.preventDefault();
    const nextView = MY_BOTS_VIEWS[next];
    onChange({ view: nextView, page: 1 });
    tablistRef.current?.querySelector<HTMLButtonElement>(`[data-view="${nextView}"]`)?.focus();
  }

  return (
    <>
      <div
        ref={tablistRef}
        role="tablist"
        aria-label={t('tabsLabel')}
        onKeyDown={handleKeyDown}
        className="flex min-w-0 flex-wrap gap-2 rounded-app border border-app-border bg-app-surface p-2"
      >
        {MY_BOTS_VIEWS.map((item, index) => (
          <button
            key={item}
            type="button"
            role="tab"
            id={`my-bots-tab-${item}`}
            data-view={item}
            data-index={index}
            aria-selected={view === item}
            aria-controls="my-bots-panel"
            tabIndex={view === item ? 0 : -1}
            onClick={() => onChange({ view: item, page: 1 })}
            className={`inline-flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-app px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:flex-none ${
              view === item ? 'bg-app-accent-soft text-brand-700' : 'text-app-muted hover:bg-app-surface-subtle hover:text-app-ink'
            }`}
          >
            {t(`views.${item}`)}
          </button>
        ))}
      </div>
      <div
        id="my-bots-panel"
        role="tabpanel"
        aria-labelledby={`my-bots-tab-${view}`}
        tabIndex={0}
        className="mt-5 min-w-0 max-w-full rounded-app focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700"
      >
        {children}
      </div>
    </>
  );
}
