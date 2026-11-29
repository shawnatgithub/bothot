export const PUBLIC_RULE_ORDER = [
  'R-01', 'R-02', 'R-03', 'R-04', 'R-05',
  'G-01', 'G-02', 'G-03', 'G-04',
  'Y-01', 'Y-02', 'Y-03', 'Y-04', 'Y-05', 'Y-06',
] as const;

export interface PublicRuleEntry {
  id: string;
  name: string;
  description: string;
}

export function publicRuleEntries(value: unknown): PublicRuleEntry[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;

  return PUBLIC_RULE_ORDER.flatMap((id) => {
    const entry = record[id];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return [];
    const copy = entry as Record<string, unknown>;
    if (typeof copy.name !== 'string' || typeof copy.description !== 'string') return [];
    return [{ id, name: copy.name, description: copy.description }];
  });
}
