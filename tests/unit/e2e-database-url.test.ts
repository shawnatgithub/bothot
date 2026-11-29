import { describe, expect, it } from 'vitest';
import {
  clearPostgresEnvironment,
  resolveE2EDatabaseUrl,
  validateConnectionString,
} from '../e2e/database-url';

const TEST_DATABASE_URL = 'postgresql://postgres:test@127.0.0.1:5432/bothot_e2e';

describe('E2E database connection boundary', () => {
  it('returns the same trimmed URL for config and fixture validation', () => {
    expect(validateConnectionString(`  ${TEST_DATABASE_URL}  `)).toBe(TEST_DATABASE_URL);
    expect(resolveE2EDatabaseUrl(`  ${TEST_DATABASE_URL}  `)).toBe(TEST_DATABASE_URL);
  });

  it.each([undefined, '', '   '])('treats %s as no explicitly supplied database', (value) => {
    expect(resolveE2EDatabaseUrl(value)).toBeNull();
  });

  it('rejects an external database through the shared resolver', () => {
    expect(() => resolveE2EDatabaseUrl('postgresql://db.example/bothot_e2e'))
      .toThrow('T-10 E2E refuses non-loopback database hosts.');
  });

  it('clears pg environment overrides without changing DATABASE_URL', () => {
    const env = {
      DATABASE_URL: TEST_DATABASE_URL,
      PGHOST: 'db.example',
      PGPORT: '6543',
      PGUSER: 'inherited-user',
      PGPASSWORD: 'inherited-password',
      PGSSLMODE: 'require',
      pgoptions: '-c statement_timeout=1',
      NODE_PG_FORCE_NATIVE: '1',
      PATH: 'C:\\project-tools',
    };

    clearPostgresEnvironment(env);

    expect(env).toEqual({
      DATABASE_URL: TEST_DATABASE_URL,
      PATH: 'C:\\project-tools',
    });
  });
});
