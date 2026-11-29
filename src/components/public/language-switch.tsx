'use client';

import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

export function LanguageSwitch() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('nav');

  function switchLocale(nextLocale: (typeof routing.locales)[number]) {
    if (nextLocale === locale) return;

    const searchParams = new URLSearchParams(window.location.search);
    searchParams.delete('callbackUrl');
    searchParams.delete('redirectTo');
    const query = searchParams.toString();
    const target = query ? `${pathname}?${query}` : pathname;

    router.replace(target, { locale: nextLocale });
  }

  return (
    <div
      role="group"
      aria-label={t('language')}
      className="flex items-center gap-0.5 rounded-app border border-app-border bg-app-surface p-0.5"
    >
      <button
        type="button"
        lang="en"
        aria-pressed={locale === 'en'}
        onClick={() => switchLocale('en')}
        className="min-h-9 rounded-app px-2 font-mono text-xs font-medium text-app-muted transition-colors hover:bg-app-surface-subtle hover:text-app-ink aria-pressed:bg-app-ink aria-pressed:text-app-surface sm:px-2.5 sm:text-sm"
      >
        EN
      </button>
      <button
        type="button"
        lang="zh"
        aria-pressed={locale === 'zh'}
        onClick={() => switchLocale('zh')}
        className="min-h-9 rounded-app px-2 font-mono text-xs font-medium text-app-muted transition-colors hover:bg-app-surface-subtle hover:text-app-ink aria-pressed:bg-app-ink aria-pressed:text-app-surface sm:px-2.5 sm:text-sm"
      >
        中文
      </button>
    </div>
  );
}
