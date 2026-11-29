const CALLBACK_BASE_ORIGIN = 'https://bothot.invalid';

export function sanitizeCallbackPath(
  input: string | null | undefined,
  locale: string,
): string {
  const safeLocale = locale === 'zh' ? 'zh' : 'en';
  const fallback = `/${safeLocale}/`;

  if (
    !input ||
    !input.startsWith(`/${safeLocale}/`) ||
    /[\u0000-\u001F\u007F]/.test(input)
  ) {
    return fallback;
  }

  let decoded = input;
  for (let depth = 0; depth < 3; depth += 1) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return fallback;
    }
    if (/[\u0000-\u001F\u007F]/.test(next)) return fallback;
    if (next === decoded) break;
    decoded = next;
    if (depth === 2 && decodeURIComponent(decoded) !== decoded) return fallback;
  }

  const decodedPath = decoded.split(/[?#]/, 1)[0] ?? '';
  const hasUnsafeSeparator =
    decoded.includes('\\') ||
    decodedPath.startsWith('//') ||
    decodedPath.includes('//');
  const hasTraversalSegment = decodedPath
    .split('/')
    .some((segment) => segment === '.' || segment === '..');

  if (hasUnsafeSeparator || hasTraversalSegment) {
    return fallback;
  }

  try {
    const url = new URL(input, CALLBACK_BASE_ORIGIN);
    const isSameOrigin = url.origin === CALLBACK_BASE_ORIGIN;
    const hasNoCredentials = !url.username && !url.password;
    const hasLocalePrefix = url.pathname.startsWith(`/${safeLocale}/`);

    if (!isSameOrigin || !hasNoCredentials || !hasLocalePrefix) {
      return fallback;
    }

    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}
