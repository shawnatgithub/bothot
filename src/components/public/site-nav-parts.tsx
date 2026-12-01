'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { Link, usePathname } from '@/i18n/navigation';
import {
  PRIMARY_NAV_ITEMS,
  SECONDARY_NAV_ITEMS,
  isActivePath,
  loginCallbackPath,
  needsLoginPrompt,
  normalizePathname,
  type NavItem,
} from './site-header';
import { LanguageSwitch } from './language-switch';
import { useLoginDialog } from './login-dialog-provider';

const NAV_LINK_CLASS =
  'flex min-h-11 items-center rounded-app px-3 py-2.5 text-sm transition-colors';
const NAV_INLINE_CLASS =
  'flex min-h-11 items-center rounded-app px-2 py-2.5 text-sm transition-colors xl:px-3';

const NAV_ACTIVE_CLASS = 'bg-app-accent-soft font-semibold text-brand-700';
const NAV_IDLE_CLASS =
  'font-medium text-app-muted hover:bg-app-surface-subtle hover:text-app-ink';

function useCurrentPath() {
  return normalizePathname(usePathname());
}

export function Wordmark({
  label,
  className,
  onClick,
}: {
  label: string;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href="/"
      aria-label={label}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center rounded-app text-[1.35rem] font-bold tracking-[-0.045em] text-app-ink ${className ?? ''}`}
    >
      Bot<span className="text-brand-600">Hot</span>
    </Link>
  );
}

function AccountIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-[1.125rem] shrink-0 fill-none stroke-current"
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5.5 20c.7-4 3-6 6.5-6s5.8 2 6.5 6" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-[1.125rem] fill-none stroke-current"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-5 fill-none stroke-current"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-5 fill-none stroke-current"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="size-4 fill-none stroke-current"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function AccountControl({ showLabel }: { showLabel: boolean }) {
  const t = useTranslations('nav');
  const currentPath = useCurrentPath();
  const { data: session, status } = useSession();
  const { openLogin } = useLoginDialog();
  const labelClass = showLabel ? undefined : 'hidden sm:inline';
  const profileActive = isActivePath(currentPath, '/profile');

  if (status === 'authenticated' && session?.user) {
    return (
      <Link
        href="/profile"
        aria-label={t('account')}
        aria-current={profileActive ? 'page' : undefined}
        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-app border border-app-border bg-app-surface px-3 text-sm font-semibold text-app-ink transition-colors hover:bg-app-surface-subtle"
      >
        <AccountIcon />
        <span className={labelClass}>{t('account')}</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openLogin()}
      disabled={status === 'loading'}
      aria-busy={status === 'loading'}
      aria-label={t('login')}
      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-app bg-app-ink px-3 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60"
    >
      <AccountIcon />
      <span className={labelClass}>{t('login')}</span>
    </button>
  );
}

function GlobalSearchForm({ compact }: { compact?: boolean }) {
  const locale = useLocale();
  const t = useTranslations('nav');

  return (
    <form
      action={`/${locale}/leaderboard`}
      method="get"
      role="search"
      aria-label={t('searchLabel')}
      className={
        compact
          ? 'hidden w-56 shrink-0 md:block xl:w-64'
          : 'order-last min-w-0 flex-1 basis-full lg:order-1 lg:max-w-xl'
      }
    >
      <div className="flex min-w-0 rounded-app border border-app-border bg-app-surface focus-within:border-app-accent">
        <label htmlFor={compact ? 'canvas-search' : 'global-search'} className="sr-only">
          {t('searchLabel')}
        </label>
        <input
          id={compact ? 'canvas-search' : 'global-search'}
          name="q"
          type="search"
          maxLength={100}
          placeholder={t('searchPlaceholder')}
          className="h-11 min-w-0 flex-1 rounded-l-app bg-transparent px-3 text-sm text-app-ink placeholder:text-app-muted"
        />
        <button
          type="submit"
          aria-label={t('searchSubmit')}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-r-app bg-app-ink px-3 text-sm font-semibold text-app-surface transition-colors hover:bg-brand-700"
        >
          <SearchIcon />
          {compact ? null : <span className="hidden sm:inline">{t('searchSubmit')}</span>}
        </button>
      </div>
    </form>
  );
}

function NavEntry({
  item,
  currentPath,
  onNavigate,
  inline,
}: {
  item: NavItem;
  currentPath: string;
  onNavigate?: () => void;
  inline?: boolean;
}) {
  const t = useTranslations('nav');
  const locale = useLocale();
  const { status } = useSession();
  const { openLogin } = useLoginDialog();
  const active = isActivePath(currentPath, item.href);
  const classes = `${inline ? NAV_INLINE_CLASS : NAV_LINK_CLASS} ${
    active ? NAV_ACTIVE_CLASS : NAV_IDLE_CLASS
  }`;

  if (needsLoginPrompt(item, status)) {
    return (
      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          openLogin(loginCallbackPath(locale, item.href));
        }}
        title={t('loginHint')}
        className={`${classes} text-left`}
      >
        {t(item.key)}
      </button>
    );
  }

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={classes}
    >
      {t(item.key)}
    </Link>
  );
}

function NavList({
  items,
  currentPath,
  onNavigate,
}: {
  items: readonly NavItem[];
  currentPath: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map((item) => (
        <li key={item.href}>
          <NavEntry item={item} currentPath={currentPath} onNavigate={onNavigate} />
        </li>
      ))}
    </>
  );
}

/** 画布模式下 DISCOVER 收进顶栏下拉；原生 details 保证无 JS 也可展开。 */
function DiscoverMenu() {
  const t = useTranslations('nav');
  const currentPath = useCurrentPath();
  const discoverActive = SECONDARY_NAV_ITEMS.some((item) =>
    isActivePath(currentPath, item.href),
  );

  return (
    <details className="group relative hidden lg:block">
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-app px-2 py-2.5 text-sm transition-colors [&::-webkit-details-marker]:hidden xl:px-3 ${
          discoverActive ? `${NAV_ACTIVE_CLASS} font-semibold` : `${NAV_IDLE_CLASS} font-medium`
        }`}
      >
        {t('discover')}
        <ChevronIcon />
      </summary>
      <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-app border border-app-border bg-app-surface p-2 shadow-lg">
        <nav aria-label={t('discover')}>
          <ul className="space-y-1">
            <NavList items={SECONDARY_NAV_ITEMS} currentPath={currentPath} />
          </ul>
        </nav>
      </div>
    </details>
  );
}

function MobileNav() {
  const t = useTranslations('nav');
  const currentPath = useCurrentPath();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const dialog = menuDialogRef.current;
    const trigger = menuButtonRef.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>('[data-menu-close]')?.focus();

    return () => {
      if (dialog?.open) dialog.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <>
      <button
        ref={menuButtonRef}
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label={t('openMenu')}
        aria-haspopup="dialog"
        aria-controls="mobile-navigation"
        aria-expanded={menuOpen}
        className="inline-flex min-h-11 w-11 items-center justify-center rounded-app border border-app-border bg-app-surface text-app-ink transition-colors hover:bg-app-surface-subtle lg:hidden"
      >
        <MenuIcon />
      </button>

      {menuOpen ? (
        <dialog
          ref={menuDialogRef}
          id="mobile-navigation"
          aria-labelledby="mobile-navigation-title"
          aria-modal="true"
          onCancel={(event) => {
            event.preventDefault();
            closeMenu();
          }}
          onClose={closeMenu}
          className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-app-surface p-0 text-app-ink"
        >
          <div className="flex min-h-full flex-col">
            <div className="flex items-center justify-between border-b border-app-border px-4 py-3">
              <Wordmark label={t('brand')} onClick={closeMenu} />
              <button
                type="button"
                data-menu-close
                onClick={closeMenu}
                aria-label={t('closeMenu')}
                className="inline-flex min-h-11 w-11 items-center justify-center rounded-app border border-app-border bg-app-surface text-app-ink transition-colors hover:bg-app-surface-subtle"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-6">
              <h2
                id="mobile-navigation-title"
                className="mb-4 font-mono text-xs font-medium uppercase tracking-[0.16em] text-app-muted"
              >
                {t('menuTitle')}
              </h2>
              <nav aria-label={t('primary')}>
                <ul className="space-y-2">
                  <NavList items={PRIMARY_NAV_ITEMS} currentPath={currentPath} onNavigate={closeMenu} />
                </ul>
              </nav>
              <nav aria-label={t('discover')} className="mt-8 border-t border-app-border pt-6">
                <p className="mb-2 px-3 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
                  {t('discover')}
                </p>
                <ul className="space-y-1">
                  <NavList items={SECONDARY_NAV_ITEMS} currentPath={currentPath} onNavigate={closeMenu} />
                </ul>
              </nav>
            </div>
            <div className="flex items-center gap-3 border-t border-app-border px-4 py-4">
              <LanguageSwitch />
              <div className="ml-auto">
                <AccountControl showLabel />
              </div>
            </div>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

/** 顶栏：`canvas` 为首页满宽模式（单行、含内联导航），否则为侧栏模式的两行工具栏。 */
export function SiteBar({ canvas = false, nav }: { canvas?: boolean; nav?: ReactNode }) {
  const t = useTranslations('nav');

  return (
    <div className="relative z-30 border-b border-app-border bg-app-surface/95 backdrop-blur">
      <div
        className={
          canvas
            ? 'mx-auto flex min-h-16 w-full max-w-[var(--app-content-width)] items-center gap-x-3 px-4 py-3 sm:px-6 lg:gap-4'
            : 'mx-auto flex min-h-[var(--app-header-height)] max-w-6xl flex-wrap items-center gap-x-3 gap-y-3 px-3 py-3 sm:px-6 lg:flex-nowrap lg:gap-6 lg:px-8'
        }
      >
        <Wordmark label={t('brand')} className={canvas ? undefined : 'lg:hidden'} />
        {nav ? (
          <nav aria-label={t('primary')} className="hidden items-center gap-0.5 lg:flex">
            {nav}
          </nav>
        ) : null}
        {canvas ? <DiscoverMenu /> : null}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {canvas ? <GlobalSearchForm compact /> : null}
          <LanguageSwitch />
          <AccountControl showLabel={false} />
          <MobileNav />
        </div>

        {canvas ? null : <GlobalSearchForm />}
      </div>
    </div>
  );
}

export function InlinePrimaryNav() {
  const currentPath = useCurrentPath();

  return (
    <>
      {PRIMARY_NAV_ITEMS.map((item) => (
        <NavEntry key={item.href} item={item} currentPath={currentPath} inline />
      ))}
    </>
  );
}

export function SidebarNavList({ items }: { items: readonly NavItem[] }) {
  const currentPath = useCurrentPath();

  return <NavList items={items} currentPath={currentPath} />;
}
