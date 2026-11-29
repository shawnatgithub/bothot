import { describe, expect, it } from 'vitest';
import { validateConnectionString } from '../e2e/fixtures/bot-detail.seed';

const unsafeQueryParameters = [
  ['host', 'remote.example'],
  ['hostaddr', '203.0.113.10'],
  ['service', 'remote-service'],
  ['servicefile', '/tmp/pg_service.conf'],
  ['passfile', '/tmp/pgpass'],
  ['sslcert', '/tmp/client.crt'],
  ['sslkey', '/tmp/client.key'],
  ['sslrootcert', '/tmp/root.crt'],
] as const;

function expectRejectedConnection(connectionString: string): void {
  let error: unknown;
  try {
    validateConnectionString(connectionString);
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toMatch(/^T-10 E2E /);
  expect((error as Error).message).not.toContain(connectionString);
}

describe('validateConnectionString', () => {
  it.each([
    'postgres://localhost/e2e',
    'postgresql://127.0.0.1/bothot_test',
    'postgresql://[::1]/E2E_test',
  ])('accepts loopback test/e2e database URL %s', (connectionString) => {
    expect(() => validateConnectionString(connectionString)).not.toThrow();
  });

  it.each([
    'postgresql://localhost/e2e?sslmode=disable',
    'postgresql://127.0.0.1/bothot_test?sslmode=disable&connect_timeout=5',
  ])('accepts safe local connection options in %s', (connectionString) => {
    expect(() => validateConnectionString(connectionString)).not.toThrow();
  });

  it.each([
    'http://localhost/e2e',
    'mysql://localhost/e2e',
  ])('rejects non-PostgreSQL protocol in %s', (connectionString) => {
    expectRejectedConnection(connectionString);
  });

  it.each([
    'postgresql://remote.example/e2e',
    'postgresql://127.0.0.1.example.test/e2e',
  ])('rejects non-loopback host in %s', (connectionString) => {
    expectRejectedConnection(connectionString);
  });

  it.each([
    'postgresql://localhost/bothot',
    'postgresql://localhost/',
  ])('rejects database name without e2e/test in %s', (connectionString) => {
    expectRejectedConnection(connectionString);
  });

  it('rejects a host query parameter that bypasses loopback validation', () => {
    expectRejectedConnection('postgresql://localhost/e2e?host=remote.example');
  });

  it.each(unsafeQueryParameters)(
    'rejects unsafe %s query parameter',
    (key, value) => {
      expectRejectedConnection(
        `postgresql://localhost/e2e?${key}=${encodeURIComponent(value)}`,
      );
    },
  );

  it.each(unsafeQueryParameters)(
    'rejects unsafe %s query parameter case-insensitively',
    (key, value) => {
      expectRejectedConnection(
        `postgresql://localhost/e2e?${key.toUpperCase()}=${encodeURIComponent(value)}`,
      );
    },
  );
});
