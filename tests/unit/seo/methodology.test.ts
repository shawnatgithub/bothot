import { describe, expect, it } from 'vitest';
import { PUBLIC_RULE_ORDER, publicRuleEntries } from '@/components/public/methodology';

describe('public methodology rules', () => {
  it('orders exactly the 15 public rule IDs', () => {
    expect(PUBLIC_RULE_ORDER).toEqual([
      'R-01', 'R-02', 'R-03', 'R-04', 'R-05',
      'G-01', 'G-02', 'G-03', 'G-04',
      'Y-01', 'Y-02', 'Y-03', 'Y-04', 'Y-05', 'Y-06',
    ]);
  });

  it('keeps only public names and descriptions and ignores private fields', () => {
    const entries = publicRuleEntries({
      'Y-02': { name: 'Repository write', description: 'Requests repository write access.', keywords: ['private'] },
      'R-01': { name: 'External data destination', description: 'Requests data sent to an external destination.' },
    });

    expect(entries).toEqual([
      { id: 'R-01', name: 'External data destination', description: 'Requests data sent to an external destination.' },
      { id: 'Y-02', name: 'Repository write', description: 'Requests repository write access.' },
    ]);
    expect(JSON.stringify(entries)).not.toContain('private');
  });

  it('ignores malformed entries rather than inventing rule meaning', () => {
    expect(publicRuleEntries({ 'R-01': { name: 42, description: 'x' }, bad: null })).toEqual([]);
  });
});
