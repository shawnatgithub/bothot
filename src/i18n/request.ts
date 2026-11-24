import { getRequestConfig } from 'next-intl/server';
import { resolveLocale } from './routing';

export default getRequestConfig(async ({ locale, requestLocale }) => {
  // Static rendering provides the route segment through requestLocale.
  const resolved = resolveLocale(locale, await requestLocale);

  return {
    locale: resolved,
    messages: (await import(`../../messages/${resolved}.json`)).default,
  };
});
