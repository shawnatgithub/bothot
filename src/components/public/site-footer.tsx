'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export function SiteFooter() {
  const t = useTranslations('footer');

  return (
    <footer className="border-t border-app-border bg-app-surface">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <p className="max-w-4xl text-sm leading-7 text-app-muted">{t('disclaimer')}</p>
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
          <nav aria-label={t('linksLabel')}>
            <ul className="flex flex-wrap gap-x-5 gap-y-3">
              <li>
                <Link href="/methodology" className="inline-flex min-h-11 min-w-11 items-center rounded-app px-2 py-1 transition-colors hover:text-brand-700">
                  {t('methodology')}
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="inline-flex min-h-11 min-w-11 items-center rounded-app px-2 py-1 transition-colors hover:text-brand-700">
                  {t('privacy')}
                </Link>
              </li>
              <li>
                <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center rounded-app px-2 py-1 transition-colors hover:text-brand-700">
                  {t('terms')}
                </Link>
              </li>
              <li>
                <Link href="/disclaimer" className="inline-flex min-h-11 min-w-11 items-center rounded-app px-2 py-1 transition-colors hover:text-brand-700">
                  {t('disclaimerPage')}
                </Link>
              </li>
              <li>
                <Link href="/contact" className="inline-flex min-h-11 min-w-11 items-center rounded-app px-2 py-1 transition-colors hover:text-brand-700">
                  {t('contact')}
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
