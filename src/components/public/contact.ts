export function normalizeContactEmail(value: string | undefined): string | null {
  const email = value?.trim() ?? '';
  const parts = email.split('@');
  if (email.length > 254 || parts.length !== 2) return null;

  const [local, domain] = parts;
  const labels = domain.split('.');
  const validLocal = local.length <= 64
    && /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local);
  const validDomain = domain.length <= 253
    && labels.length >= 2
    && labels.every((label) => label.length <= 63
      && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));

  return validLocal && validDomain ? email : null;
}

export function buildContactMailto(email: string): string {
  const [local, domain] = email.split('@');
  const encodedLocal = encodeURIComponent(local).replace(/%2B/g, '+');
  return `mailto:${encodedLocal}@${domain}`;
}
