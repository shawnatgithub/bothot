'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { Link, usePathname } from '@/i18n/navigation';
import { LanguageSwitch } from './language-switch';
import { useLoginDialog } from './login-dialog-provider';

const PRIMARY_ITEMS = [
  { key: 'home', href: '/' },
  { key: 'leaderboard', href: '/leaderboard' },
  { key: 'myBots', href: '/my-bots' },
  { key: 'botSquare', href: '/square' },
  { key: 'profile', href: '/profile' },
] as const;

const SECONDARY_ITEMS = [
  { key: 'new', href: '/new' },
  { key: 'trending', href: '/trending' },
  { key: 'news', href: '/news' },
] as const;

const NAV_LINK_CLASS =
  'flex min-h-11 items-center rounded-app px-3 py-2.5 text-sm transition-colors';

function normalizePathname(pathname: string) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

function isActivePath(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  if (href === '/profile') return pathname === '/profile' || pathname === '/me';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Wordmark({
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

export function SiteHeader() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('nav');
  const methodologyT = useTranslations('footer');
  const { data: session, status } = useSession();
  const { openLogin } = useLoginDialog();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuDialogRef = useRef<HTMLDialogElement>(null);
  const currentPath = normalizePathname(pathname);
  const profileActive = isActivePath(currentPath, '/profile');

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

  function renderAccountControl(showLabel: boolean) {
    const labelClass = showLabel ? undefined : 'hidden sm:inline';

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

  function renderPrimaryLinks(onNavigate?: () => void) {
    return PRIMARY_ITEMS.map((item) => {
      const active = isActivePath(currentPath, item.href);
      return (
        <li key={item.href}>
          <Link
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`${NAV_LINK_CLASS} ${
              active
                ? 'bg-app-accent-soft font-semibold text-brand-700'
                : 'font-medium text-app-muted hover:bg-app-surface-subtle hover:text-app-ink'
            }`}
          >
            {t(item.key)}
          </Link>
        </li>
      );
    });
  }

  function renderSecondaryLinks(onNavigate?: () => void) {
    return (
      <>
        {SECONDARY_ITEMS.map((item) => {
          const active = isActivePath(currentPath, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={`${NAV_LINK_CLASS} ${
                  active
                    ? 'bg-app-accent-soft font-semibold text-brand-700'
                    : 'font-medium text-app-muted hover:bg-app-surface-subtle hover:text-app-ink'
                }`}
              >
                {t(item.key)}
              </Link>
            </li>
          );
        })}
        <li>
          <Link
            href="/methodology"
            onClick={onNavigate}
            aria-current={isActivePath(currentPath, '/methodology') ? 'page' : undefined}
            className={`${NAV_LINK_CLASS} font-medium text-app-muted hover:bg-app-surface-subtle hover:text-app-ink`}
          >
            {methodologyT('methodology')}
          </Link>
        </li>
      </>
    );
  }

  return (
    <header className="sticky top-0 z-40">
      <div className="fixed inset-y-0 left-0 z-40 hidden w-[var(--app-sidebar-width)] flex-col border-r border-app-border bg-app-surface lg:flex">
        <div className="px-6 py-7">
          <Wordmark label={t('brand')} />
        </div>
        <nav aria-label={t('primary')} className="flex-1 px-3 py-2">
          <ul className="space-y-1">{renderPrimaryLinks()}</ul>
        </nav>
        <nav aria-label={t('discover')} className="border-t border-app-border px-3 py-5">
          <p className="mb-2 px-3 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
            {t('discover')}
          </p>
          <ul className="space-y-1">{renderSecondaryLinks()}</ul>
        </nav>
      </div>

      <div className="relative z-30 border-b border-app-border bg-app-surface/95 backdrop-blur">
        <div className="mx-auto flex min-h-[var(--app-header-height)] max-w-6xl flex-wrap items-center gap-x-3 gap-y-3 px-3 py-3 sm:px-6 lg:flex-nowrap lg:gap-6 lg:px-8">
          <Wordmark label={t('brand')} className="lg:hidden" />

          <div className="ml-auto flex shrink-0 items-center gap-2 lg:order-2">
            <LanguageSwitch />
            {renderAccountControl(false)}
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
          </div>

          <form
            action={`/${locale}/leaderboard`}
            method="get"
            role="search"
            aria-label={t('searchLabel')}
            className="order-last min-w-0 flex-1 basis-full lg:order-1 lg:max-w-xl"
          >
            <div className="flex min-w-0 rounded-app border border-app-border bg-app-surface focus-within:border-app-accent">
              <label htmlFor="global-search" className="sr-only">
                {t('searchLabel')}
              </label>
              <input
                id="global-search"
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
                <span className="hidden sm:inline">{t('searchSubmit')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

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
                <ul className="space-y-2">{renderPrimaryLinks(closeMenu)}</ul>
              </nav>
              <nav aria-label={t('discover')} className="mt-8 border-t border-app-border pt-6">
                <p className="mb-2 px-3 font-mono text-[0.6875rem] font-medium uppercase tracking-[0.16em] text-app-muted">
                  {t('discover')}
                </p>
                <ul className="space-y-1">{renderSecondaryLinks(closeMenu)}</ul>
              </nav>
            </div>
            <div className="flex items-center gap-3 border-t border-app-border px-4 py-4">
              <LanguageSwitch />
              <div className="ml-auto">{renderAccountControl(true)}</div>
            </div>
          </div>
        </dialog>
      ) : null}
    </header>
  );
}
