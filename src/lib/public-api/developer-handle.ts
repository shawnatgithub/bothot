export type DeveloperProvider = 'x' | 'github';

const X_HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;
const GITHUB_HANDLE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

export function normalizeDeveloperHandle(
  provider: DeveloperProvider,
  handle: string,
): string | null {
  const trimmed = handle.trim();
  const withoutPrefix = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  const normalized = withoutPrefix.toLowerCase();

  if (provider === 'x') {
    return X_HANDLE_PATTERN.test(normalized) ? normalized : null;
  }
  if (
    !GITHUB_HANDLE_PATTERN.test(normalized)
    || normalized.includes('--')
  ) {
    return null;
  }
  return normalized;
}
