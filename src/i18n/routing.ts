import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'zh'],
  defaultLocale: 'en',
});

export function resolveLocale(
  explicitLocale: string | undefined,
  requestLocale: string | undefined,
): string {
  const candidate = explicitLocale ?? requestLocale;
  return candidate && routing.locales.some((locale) => locale === candidate)
    ? candidate
    : routing.defaultLocale;
}
