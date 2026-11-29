import { describe, expect, it } from 'vitest';
import { normalizeDeveloperHandle } from '@/lib/public-api/developer-handle';

describe('normalizeDeveloperHandle', () => {
  it.each([
    ['x', '  Alice_1  ', 'alice_1'],
    ['x', '@Alice', 'alice'],
    ['x', 'a', 'a'],
    ['x', `@${'a'.repeat(15)}`, 'a'.repeat(15)],
    ['github', '  Octo-Cat  ', 'octo-cat'],
    ['github', '@Octocat', 'octocat'],
    ['github', '1', '1'],
    ['github', `@${'a'.repeat(39)}`, 'a'.repeat(39)],
  ] as const)('normalizes a valid %s handle %j', (provider, handle, expected) => {
    expect(normalizeDeveloperHandle(provider, handle)).toBe(expected);
  });

  it.each([
    ['x', ''],
    ['x', '   '],
    ['x', '@'],
    ['x', '@@alice'],
    ['x', 'ali-ce'],
    ['x', 'alice.smith'],
    ['x', 'alice smith'],
    ['x', 'alice/bob'],
    ['x', 'a'.repeat(16)],
    ['x', 'İALICE'],
    ['github', ''],
    ['github', '@@octocat'],
    ['github', '-octocat'],
    ['github', 'octocat-'],
    ['github', 'octo--cat'],
    ['github', 'octo_cat'],
    ['github', 'octo.cat'],
    ['github', 'octo cat'],
    ['github', 'a'.repeat(40)],
    ['github', 'OCTOÉCAT'],
  ] as const)('returns null for an invalid %s handle %j', (provider, handle) => {
    expect(normalizeDeveloperHandle(provider, handle)).toBeNull();
  });
});
