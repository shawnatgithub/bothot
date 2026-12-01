'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS } from './site-header';

const LEGAL_LINKS = [
  { href: '/privacy', key: 'privacy' },
  { href: '/terms', key: 'terms' },
  { href: '/disclaimer', key: 'disclaimerPage' },
  { href: '/contact', key: 'contact' },
] as const;

const FOOTER_LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-app px-2 py-1 text-sm transition-colors hover:text-brand-700';
const FOOTER_HEADING_CLASS =
  'font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-app-muted';

export function SiteFooter() {
  const t = useTranslations('footer');
  const tNav = useTranslations('nav');

  return (
    <footer className="border-t border-app-border bg-app-surface">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <nav
          aria-label={t('discover')}
          data-columns="3"
          className="grid gap-8 border-b border-app-border pb-8 md:grid-cols-3"
        >
          <ul className="min-w-0 space-y-1">
            <li className={FOOTER_HEADING_CLASS}>{t('discover')}</li>
            {SECONDARY_NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={FOOTER_LINK_CLASS}>
                  {tNav(item.key)}
                </Link>
              </li>
            ))}
          </ul>
          <ul className="min-w-0 space-y-1">
            <li className={FOOTER_HEADING_CLASS}>{t('product')}</li>
            {PRIMARY_NAV_ITEMS.filter((item) => item.href !== '/').map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={FOOTER_LINK_CLASS}>
                  {tNav(item.key)}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/submit" className={FOOTER_LINK_CLASS}>
                {tNav('submit')}
              </Link>
            </li>
          </ul>
          <ul className="min-w-0 space-y-1">
            <li className={FOOTER_HEADING_CLASS}>{t('legalNav')}</li>
            <li>
              <Link href="/methodology" className={FOOTER_LINK_CLASS}>
                {t('methodology')}
              </Link>
            </li>
            {LEGAL_LINKS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={FOOTER_LINK_CLASS}>
                  {t(item.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <p className="mt-8 max-w-4xl text-sm leading-7 text-app-muted">{t('disclaimer')}</p>
        <p className="mt-6 max-w-4xl break-words text-xs leading-6 text-app-muted">
          {t.rich('imageCredits', {
            network: (chunks) => (
              <a href="https://commons.wikimedia.org/wiki/File:Digital_Abstraction_Neural_Network_Glow_(55258890373).jpg" target="_blank" rel="noopener" className="underline decoration-app-border underline-offset-2 hover:text-brand-700">{chunks}</a>
            ),
            networkLicense: (chunks) => (
              <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener" className="underline decoration-app-border underline-offset-2 hover:text-brand-700">{chunks}</a>
            ),
            robot: (chunks) => (
              <a href="https://www.flickr.com/photos/24662369@N07/24544051132" target="_blank" rel="noopener" className="underline decoration-app-border underline-offset-2 hover:text-brand-700">{chunks}</a>
            ),
            robotLicense: (chunks) => (
              <a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener" className="underline decoration-app-border underline-offset-2 hover:text-brand-700">{chunks}</a>
            ),
          })}
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-medium">
          <span className="font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-app-muted">
            {t('independent')}
          </span>
        </div>
      </div>
    </footer>
  );
}
